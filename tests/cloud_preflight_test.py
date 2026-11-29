"""Production guards and cloud HTTP contract on the dedicated PostgreSQL fixture."""

from http.cookies import SimpleCookie
import http.client
import json
from pathlib import Path
import select
import socket
import socketserver
import struct
import subprocess
import tempfile
import threading
import time
import unittest
from urllib.parse import urlsplit, urlunsplit
import uuid

from storage_contract_test import (
    PASSWORD, ROOT, Server, fixture_sql, local_port, node_environment,
    postgres_environment, run_migration,
)


ORIGIN = 'https://kroshka.test'
ROTATED_PASSWORD = 'test-only-rotated-password'
COOKIE = '__Host-kroshka_session'


def request(server, method, path, *, body=None, origin=None, cookie=None, host=None):
    headers = {'Content-Type': 'application/json'}
    if origin is not None:
        headers['Origin'] = origin
    if cookie is not None:
        headers['Cookie'] = cookie
    if host is not None:
        headers['Host'] = host
    connection = http.client.HTTPConnection('127.0.0.1', server.port, timeout=8)
    try:
        connection.request(method, path, json.dumps(body) if body is not None else None, headers)
        response = connection.getresponse()
        return response.status, json.loads(response.read()), response.headers
    finally:
        connection.close()


class ProductionGuard(unittest.TestCase):
    @staticmethod
    def configuration(scratch, port):
        return {
            **node_environment(),
            'HOST': '127.0.0.1',
            'PORT': str(local_port()),
            'DATA_DIR': str(Path(scratch) / 'must-not-create'),
            'NODE_ENV': 'production',
            'APP_MODE': 'cloud',
            'PHOTO_STORAGE': 'supabase',
            'PUBLIC_URL': ORIGIN,
            'DATABASE_URL': f'postgresql://guard:fixture-password@127.0.0.1:{port}/must_not_connect',
            'BOOK_ID': str(uuid.uuid4()),
            'PG_CA_FILE': str(Path(scratch) / 'missing.pem'),
        }

    def test_incomplete_or_unsafe_configuration_never_opens_a_database(self):
        with tempfile.TemporaryDirectory(prefix='kroshka-production-guard-') as scratch, socket.socket() as trap:
            trap.bind(('127.0.0.1', 0))
            trap.listen()
            with_env = self.configuration(scratch, trap.getsockname()[1])
            cases = (
                ('local mode', {'APP_MODE': 'local', 'PHOTO_STORAGE': 'inline'}, 'Production requires'),
                ('inline photos', {'PHOTO_STORAGE': 'inline'}, 'Production requires'),
                ('no public origin', {'PUBLIC_URL': ''}, 'Production requires'),
                ('HTTP origin', {'PUBLIC_URL': 'http://kroshka.test'}, 'canonical HTTPS origin'),
                ('origin includes path', {'PUBLIC_URL': ORIGIN + '/path'}, 'canonical HTTPS origin'),
                ('TLS disabled', {'PG_TLS': 'disable'}, 'Production requires'),
                ('CA omitted', {'PG_CA_FILE': ''}, 'Production requires'),
                ('CA unreadable', {}, 'PG_CA_FILE could not be read'),
                ('loopback storage enabled', {'SUPABASE_STORAGE_ALLOW_HTTP_LOOPBACK': '1'}, 'Production requires'),
                ('migration DSN leaked to web process', {'MIGRATION_DATABASE_URL': 'fixture-only'}, 'Production requires'),
                ('family password passed to web process', {'FAMILY_PASSWORD': 'fixture-only'}, 'Production requires'),
            )
            for label, changes, diagnostic in cases:
                with self.subTest(label=label):
                    result = subprocess.run(['node', 'server.js'], cwd=ROOT, timeout=10,
                                            env={**with_env, **changes}, capture_output=True, text=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn(diagnostic, result.stderr)
                    self.assertNotIn('fixture-password', result.stderr)
                    self.assertNotIn('fixture-only', result.stderr)
                    self.assertFalse(Path(with_env['DATA_DIR']).exists())
            trap.setblocking(False)
            with self.assertRaises(BlockingIOError):
                trap.accept()

    def test_postgres_server_rejecting_tls_does_not_get_plaintext_credentials(self):
        with tempfile.TemporaryDirectory(prefix='kroshka-production-tls-') as scratch, socket.socket() as trap:
            trap.bind(('127.0.0.1', 0))
            trap.listen()
            trap.settimeout(5)
            configuration = self.configuration(scratch, trap.getsockname()[1])
            Path(configuration['PG_CA_FILE']).write_text('Unused because the fixture rejects TLS.', encoding='utf-8')
            process = subprocess.Popen(['node','server.js'], cwd=ROOT, env=configuration,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                connection, _ = trap.accept()
                with connection:
                    connection.settimeout(3)
                    with connection.makefile('rb') as stream:
                        self.assertEqual(stream.read(8), struct.pack('!II', 8, 80877103))
                        connection.sendall(b'N')
                        self.assertEqual(stream.read(1), b'')
                _, stderr = process.communicate(timeout=5)
                self.assertNotEqual(process.returncode, 0)
                self.assertIn('PostgreSQL startup failed', stderr)
                self.assertNotIn('fixture-password', stderr)
                self.assertFalse(Path(configuration['DATA_DIR']).exists())
            finally:
                if process.poll() is None:
                    process.kill()
                process.communicate(timeout=5)


class PgRelay(socketserver.ThreadingTCPServer):
    """Break only this test process's PostgreSQL sockets without stopping Compose."""

    daemon_threads = True

    def __init__(self, target_port):
        self.target_port = target_port
        self.online = threading.Event()
        self.authentication_forwarded = threading.Event()
        self.online.set()
        super().__init__(('127.0.0.1', 0), PgRelayHandler)

    def start(self):
        self.thread = threading.Thread(target=self.serve_forever, daemon=True)
        self.thread.start()

    def stop(self):
        self.online.clear()
        self.shutdown()
        self.server_close()
        self.thread.join(timeout=3)


class PgRelayHandler(socketserver.BaseRequestHandler):
    def handle(self):
        if not self.server.online.is_set():
            return
        try:
            with socket.create_connection(('127.0.0.1', self.server.target_port), timeout=2) as upstream:
                downstream = self.request
                authentication_pending = False
                while self.server.online.is_set():
                    readable, _, _ = select.select([downstream, upstream], [], [], .05)
                    for source in readable:
                        data = source.recv(65536)
                        if not data:
                            return
                        destination = upstream if source is downstream else downstream
                        destination.sendall(data)
                        if source is downstream and b'SELECT 1 FROM kroshka.sessions' in data:
                            authentication_pending = True
                        # The route receives this ReadyForQuery after a successful
                        # authentication read, before receiving the rest of the PUT body.
                        if source is upstream and authentication_pending and data.endswith(b'Z\0\0\0\x05I'):
                            self.server.authentication_forwarded.set()
                            authentication_pending = False
        except OSError:
            # Expected when one endpoint closes immediately or releases a test connection.
            return


class CloudHttpPreflight(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = postgres_environment()
        run_migration(cls.fixture)

    def setUp(self):
        scratch = tempfile.TemporaryDirectory(prefix='kroshka-cloud-preflight-')
        self.addCleanup(scratch.cleanup)
        self.no_sqlite = Path(scratch.name) / 'must-not-create'
        self.book_id = str(uuid.uuid4())
        self.book_environment = {**self.fixture, 'BOOK_ID': self.book_id, 'FAMILY_PASSWORD': PASSWORD}
        run_migration(self.book_environment, 'init-book')
        self.addCleanup(fixture_sql, f"DELETE FROM kroshka.books WHERE id='{self.book_id}';")
        self.web = {k: v for k, v in self.book_environment.items()
                    if k not in {'FAMILY_PASSWORD', 'MIGRATION_DATABASE_URL'}}
        self.web.update(PUBLIC_URL=ORIGIN, DATA_DIR=str(self.no_sqlite))

    def start(self, changes=None):
        server = Server(self.web if changes is None else {**self.web, **changes})
        self.addCleanup(server.stop)
        server.start()
        return server

    def login(self, server, password=PASSWORD):
        return request(server, 'POST', '/api/login', body={'password': password}, origin=ORIGIN)

    def assert_ready(self, server, value):
        status, data, headers = request(server, 'GET', '/readyz')
        self.assertEqual((status, data), (200 if value else 503, {'ready': value}))
        self.assertEqual(headers.get('Cache-Control'), 'no-store')
        self.assertEqual(request(server, 'GET', '/healthz')[0], 200)

    def wait_ready(self, server, value):
        deadline = time.monotonic() + 6
        expected = 200 if value else 503
        while request(server, 'GET', '/readyz')[0] != expected:
            self.assertLess(time.monotonic(), deadline, f'readiness did not reach HTTP {expected}')
            time.sleep(.05)
        self.assert_ready(server, value)

    def test_exact_origin_secure_host_cookie_bootstrap_and_logout(self):
        server = self.start()
        self.assert_ready(server, True)
        for origin in (None, 'null', 'http://kroshka.test', 'https://different.test',
                       ORIGIN + '.different.test', ORIGIN + ':443', ORIGIN + '/'):
            with self.subTest(origin=origin):
                response = request(server, 'POST', '/api/login', body={'password': PASSWORD},
                                   origin=origin, host='different.test')
                self.assertEqual(response[0], 403)
                self.assertIsNone(response[2].get('Set-Cookie'))
        self.assertEqual(fixture_sql(f"SELECT attempt_count FROM kroshka.login_limits WHERE book_id='{self.book_id}'"), '')
        bootstrap = request(server, 'POST', '/api/setup', body={'password': PASSWORD}, origin=ORIGIN)
        self.assertEqual(bootstrap[0], 403)

        status, _, headers = self.login(server)
        self.assertEqual(status, 200)
        cookie_header = headers['Set-Cookie']
        cookie, _ = cookie_header.split(';', 1)
        parsed = SimpleCookie(cookie_header)
        self.assertEqual(list(parsed), [COOKIE])
        self.assertRegex(parsed[COOKIE].value, '^[0-9a-f]{64}$')
        self.assertEqual(parsed[COOKIE]['path'], '/')
        self.assertEqual(parsed[COOKIE]['domain'], '')
        self.assertEqual(parsed[COOKIE]['samesite'], 'Strict')
        self.assertTrue(parsed[COOKIE]['httponly'])
        self.assertTrue(parsed[COOKIE]['secure'])
        status, data, _ = request(server, 'GET', '/api/session', cookie=cookie)
        self.assertEqual(status, 200)
        self.assertTrue(data['authenticated'])
        self.assertFalse(data['canSetup'])

        legacy_cookie = cookie.replace(COOKIE, 'kroshka_session', 1)
        self.assertEqual(request(server, 'GET', '/api/library', cookie=legacy_cookie)[0], 401)
        current = request(server, 'GET', '/api/library', cookie=cookie)[1]
        self.assertEqual(request(server, 'PUT', '/api/library', body=current, cookie=cookie)[0], 403)
        self.assertEqual(request(server, 'GET', '/api/library', cookie=cookie)[1], current)
        status, _, headers = request(server, 'POST', '/api/logout', body={}, origin=ORIGIN, cookie=cookie)
        self.assertEqual(status, 200)
        cleared = SimpleCookie(headers['Set-Cookie'])[COOKIE]
        self.assertEqual(cleared['max-age'], '0')
        self.assertEqual(cleared['domain'], '')
        self.assertTrue(cleared['secure'])
        self.assertEqual(request(server, 'GET', '/api/library', cookie=cookie)[0], 401)
        self.assertFalse(self.no_sqlite.exists())

    def test_attempt_budget_survives_node_restart_and_password_rotation_revokes_all_sessions(self):
        server = self.start()
        old_cookies = []
        for _ in range(2):
            status, _, headers = self.login(server)
            self.assertEqual(status, 200)
            old_cookies.append(headers['Set-Cookie'].split(';', 1)[0])
        for _ in range(38):
            self.assertEqual(self.login(server, 'incorrect-fixture-password')[0], 401)
        status, _, headers = self.login(server)
        self.assertEqual(status, 429)
        self.assertEqual(headers.get('Retry-After'), '900')
        server.stop()
        server.start()
        self.assertEqual(self.login(server)[0], 429)
        for cookie in old_cookies:
            self.assertEqual(request(server,'GET','/api/library',cookie=cookie)[0], 200)

        run_migration({**self.book_environment,'FAMILY_PASSWORD':ROTATED_PASSWORD}, 'rotate-password')
        self.assertEqual(fixture_sql(f"SELECT attempt_count FROM kroshka.login_limits WHERE book_id='{self.book_id}'"), '')
        for cookie in old_cookies:
            self.assertEqual(request(server,'GET','/api/library',cookie=cookie)[0], 401)
        self.assertEqual(self.login(server)[0], 401)
        status, _, headers = self.login(server, ROTATED_PASSWORD)
        self.assertEqual(status, 200)
        fresh = headers['Set-Cookie'].split(';', 1)[0]
        self.assertNotIn(fresh, old_cookies)
        self.assertEqual(request(server,'GET','/api/library',cookie=fresh)[0], 200)

    def test_readiness_fails_and_recovers_while_liveness_remains_healthy(self):
        relay, server = self.start_through_relay()
        self.assert_ready(server, True)
        relay.online.clear()
        self.wait_ready(server, False)
        self.assertFalse(self.no_sqlite.exists())
        relay.online.set()
        self.wait_ready(server, True)

    def start_through_relay(self):
        original_url = urlsplit(self.web['DATABASE_URL'])
        relay = PgRelay(original_url.port)
        relay.start()
        self.addCleanup(relay.stop)
        proxy_url = urlunsplit(original_url._replace(
            netloc=f'{original_url.username}:{original_url.password}@127.0.0.1:{relay.server_address[1]}'))
        return relay, self.start({'DATABASE_URL': proxy_url})

    def test_revocation_during_authenticated_put_cannot_change_the_book(self):
        relay, server = self.start_through_relay()
        status, _, headers = self.login(server)
        self.assertEqual(status, 200)
        cookie = headers['Set-Cookie'].split(';', 1)[0]
        status, previous, _ = request(server, 'GET', '/api/library', cookie=cookie)
        self.assertEqual(status, 200)
        changed = {**previous, 'recipes': [dict(recipe) for recipe in previous['recipes']]}
        changed['recipes'][0]['title'] = 'Fixture edit that must be rejected'
        body = json.dumps(changed).encode()
        relay.authentication_forwarded.clear()
        connection = http.client.HTTPConnection('127.0.0.1', server.port, timeout=8)
        try:
            connection.putrequest('PUT', '/api/library')
            connection.putheader('Content-Type', 'application/json')
            connection.putheader('Content-Length', str(len(body)))
            connection.putheader('Origin', ORIGIN)
            connection.putheader('Cookie', cookie)
            connection.endheaders(body[:1])
            self.assertTrue(relay.authentication_forwarded.wait(timeout=5), 'initial session check did not complete')
            run_migration({**self.book_environment,'FAMILY_PASSWORD':ROTATED_PASSWORD}, 'rotate-password')
            connection.send(body[1:])
            response = connection.getresponse()
            response.read()
            self.assertEqual(response.status, 401)
        finally:
            connection.close()
        status, _, headers = self.login(server, ROTATED_PASSWORD)
        self.assertEqual(status, 200)
        fresh = headers['Set-Cookie'].split(';', 1)[0]
        self.assertEqual(request(server, 'GET', '/api/library', cookie=fresh)[:2], (200, previous))

    def test_forward_schema_drift_closes_readiness_without_process_exit(self):
        server = self.start()
        self.assert_ready(server, True)
        # The ledger is global in this dedicated Compose fixture. Run this suite
        # sequentially, without other tests holding sessions on this fixture.
        fixture_sql('INSERT INTO kroshka.schema_migrations(version) VALUES (90005);')
        try:
            self.wait_ready(server, False)
        finally:
            fixture_sql('DELETE FROM kroshka.schema_migrations WHERE version=90005;')
        self.wait_ready(server, True)


if __name__ == '__main__':
    unittest.main()
