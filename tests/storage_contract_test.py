"""HTTP storage contract on temporary SQLite and the dedicated PostgreSQL fixture."""
import argparse
import concurrent.futures
import copy
import hashlib
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import uuid


ROOT = Path(__file__).resolve().parents[1]
SEEDS = json.loads((ROOT / 'recipes.seed.json').read_text())
CATALOG = json.loads((ROOT / 'catalog/recipes.json').read_text())
PASSWORD = 'kr-cloud-003-synthetic-password'
PHOTO = ('data:image/png;base64,'
         'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lE'
         'QVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=')
COMPOSE = ['docker', 'compose', '--env-file', '/dev/null', '-p', 'kroshka-kr-cloud-003',
           '-f', 'tests/postgres/compose.yaml']
DATABASE = 'kroshka_test'
APP_ROLE = 'kroshka_app'
MIGRATION_ROLE = 'kroshka_migrator'
APP_PASSWORD = 'kroshka-test-app'
MIGRATION_PASSWORD = 'kroshka-test-migrator'


def local_port():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]


def node_environment():
    # Explicit allowlist prevents inherited app, pg, or Node settings from targeting real data.
    return {name: os.environ[name] for name in ('PATH', 'TMPDIR', 'TMP', 'TEMP', 'SYSTEMROOT')
            if name in os.environ}


def compose(*args, **options):
    return subprocess.run([*COMPOSE, *args], cwd=ROOT, text=True, capture_output=True,
                          check=True, timeout=60, **options).stdout.strip()


def fixture_sql(statement, role=MIGRATION_ROLE, password=MIGRATION_PASSWORD):
    return compose('exec', '-T', '-e', f'PGPASSWORD={password}', 'postgres',
                   'psql', '-h', '127.0.0.1', '-U', role, '-d', DATABASE,
                   '-XAt', '-v', 'ON_ERROR_STOP=1', input=statement)


def postgres_environment():
    endpoint = subprocess.check_output(
        ['docker', 'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
        cwd=ROOT, text=True, timeout=10).strip()
    if not endpoint.startswith('unix://') or not os.environ.get('DOCKER_HOST', 'unix://').startswith('unix://'):
        raise RuntimeError('The PostgreSQL fixture requires a local Docker socket.')
    published = compose('port', 'postgres', '5432')
    host, separator, port = published.rpartition(':')
    if separator != ':' or host != '127.0.0.1' or not port.isdecimal():
        raise RuntimeError('Start the dedicated loopback PostgreSQL Compose fixture.')
    identity = fixture_sql('SELECT current_database(), current_user;')
    if identity != f'{DATABASE}|{MIGRATION_ROLE}':
        raise RuntimeError('Unexpected PostgreSQL fixture database or migration role.')
    return {
        'PG_TLS': 'disable',
        'APP_MODE': 'cloud',
        'DATABASE_URL': f'postgresql://{APP_ROLE}:{APP_PASSWORD}@127.0.0.1:{port}/{DATABASE}',
        'MIGRATION_DATABASE_URL':
            f'postgresql://{MIGRATION_ROLE}:{MIGRATION_PASSWORD}@127.0.0.1:{port}/{DATABASE}',
    }


def run_migration(environment, *args):
    result = subprocess.run(['node', 'db/migrate.js', *args], cwd=ROOT,
                            env={**node_environment(), **environment},
                            capture_output=True, text=True, timeout=20)
    if result.returncode:
        raise AssertionError(f'Synthetic migration failed: {result.stderr.strip()}')


class Server:
    def __init__(self, environment):
        self.environment = {**node_environment(), **environment}
        self.port = local_port()
        self.environment.update(HOST='127.0.0.1', PORT=str(self.port))
        self.process = None

    def start(self):
        self.process = subprocess.Popen(['node', 'server.js'], cwd=ROOT, env=self.environment,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        for _ in range(120):
            if self.process.poll() is not None:
                raise AssertionError(self.process.stderr.read())
            try:
                if self.request('GET', '/healthz')[0] == 200:
                    return
            except OSError:
                time.sleep(.05)
        raise AssertionError('Test server did not start.')

    def stop(self):
        if self.process is None:
            return
        try:
            if self.process.poll() is None:
                self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
                raise
        finally:
            self.process.stderr.close()
            self.process = None

    def request(self, method, path, body=None, cookie=None):
        headers = {'Content-Type': 'application/json'}
        if cookie:
            headers['Cookie'] = cookie
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=12)
        try:
            payload = None if body is None else json.dumps(body, ensure_ascii=False).encode()
            connection.request(method, path, body=payload, headers=headers)
            response = connection.getresponse()
            return response.status, json.loads(response.read()), response.headers
        finally:
            connection.close()

    def login(self, setup=False):
        path = '/api/setup' if setup else '/api/login'
        status, data, headers = self.request('POST', path, {'password': PASSWORD})
        if status != 200:
            raise AssertionError((path, status, data))
        return headers['Set-Cookie'].split(';', 1)[0]


def parallel(*actions):
    gate = threading.Barrier(len(actions))

    def run(action):
        gate.wait(timeout=5)
        return action()

    with concurrent.futures.ThreadPoolExecutor(max_workers=len(actions)) as pool:
        replies = [pool.submit(run, action) for action in actions]
        return [reply.result(timeout=20) for reply in replies]


class StorageContract:
    def setUp(self):
        self.data_directory = tempfile.TemporaryDirectory(prefix='kroshka-storage-contract-')
        self.addCleanup(self.data_directory.cleanup)
        self.database_path = Path(self.data_directory.name) / 'sqlite'
        environment = {'DATA_DIR': str(self.database_path)}
        if self.backend == 'postgres':
            self.book_id = str(uuid.uuid4())
            self.fixture = {**self.postgres, 'BOOK_ID': self.book_id, 'FAMILY_PASSWORD': PASSWORD}
            run_migration(self.fixture, 'init-book')
            self.addCleanup(fixture_sql, f"DELETE FROM kroshka.books WHERE id='{self.book_id}';")
            environment.update(self.fixture)
            environment.pop('FAMILY_PASSWORD')
            environment.pop('MIGRATION_DATABASE_URL')
        self.server = Server(environment)
        self.addCleanup(self.server.stop)
        self.server.start()

    def authenticated(self):
        return self.server.login(setup=self.backend == 'sqlite')

    def library(self, cookie):
        status, library, headers = self.server.request('GET', '/api/library', cookie=cookie)
        self.assertEqual(status, 200, library)
        self.assertEqual(headers['Cache-Control'], 'no-store')
        return library

    def replace(self, cookie, revision, recipes):
        return self.server.request('PUT', '/api/library', {'revision': revision, 'recipes': recipes},
                                   cookie=cookie)

    def test_initial_book_and_session_lifecycle(self):
        status, data, _ = self.server.request('GET', '/api/session')
        self.assertEqual(status, 200)
        local = self.backend == 'sqlite'
        self.assertEqual(data, {'authenticated': False, 'needsSetup': local, 'canSetup': local})
        if not local:
            status, _, _ = self.server.request('POST', '/api/setup', {'password': PASSWORD})
            self.assertEqual(status, 403)
        self.assertEqual(self.server.request('GET', '/api/library')[0], 401)
        cookie = self.authenticated()
        status, data, _ = self.server.request('GET', '/api/session', cookie=cookie)
        self.assertEqual((status, data['authenticated']), (200, True))
        self.assertEqual(self.library(cookie), {'revision': 1, 'recipes': SEEDS})
        status, data, _ = self.server.request('GET', '/api/library?revision=1', cookie=cookie)
        self.assertEqual((status, data), (200, {'unchanged': True, 'revision': 1}))
        status, data, headers = self.server.request('POST', '/api/logout', {}, cookie=cookie)
        self.assertEqual((status, data), (200, {'ok': True}))
        self.assertIn('Max-Age=0', headers['Set-Cookie'])
        self.assertEqual(self.server.request('GET', '/api/library', cookie=cookie)[0], 401)

    def test_create_change_export_import_delete_and_node_restart(self):
        cookie = self.authenticated()
        initial = self.library(cookie)
        recipe = {**copy.deepcopy(SEEDS[0]), 'id': 'storage-test-recipe', 'title': 'Синтетический рецепт',
                  'image': PHOTO, 'sourceTitle': 'Синтетический источник',
                  'sourceUrl': 'https://example.com/storage', 'cookingMethods': ['Сковородка']}
        recipes = [*initial['recipes'], recipe]
        status, data, _ = self.replace(cookie, initial['revision'], recipes)
        self.assertEqual((status, data), (200, {'revision': initial['revision'] + 1}))
        recipe['favorite'] = True
        recipe['title'] = 'Обновлённый синтетический рецепт'
        status, _, _ = self.replace(cookie, data['revision'], recipes)
        self.assertEqual(status, 200)
        exported = json.loads(json.dumps(self.library(cookie), ensure_ascii=False))
        self.assertEqual(exported['recipes'][-1], recipe)
        self.assertEqual(list(exported['recipes'][-1]), list(recipe))
        self.assertNotIn('steps', exported['recipes'][-1])
        self.assertNotIn('shelf', exported['recipes'][-1])

        status, _, _ = self.replace(cookie, exported['revision'], [])
        self.assertEqual(status, 200)
        empty = self.library(cookie)
        self.assertEqual(empty['recipes'], [])
        self.server.stop()
        self.server.start()
        self.assertEqual(self.library(cookie), empty)
        status, _, _ = self.replace(cookie, empty['revision'], exported['recipes'])
        self.assertEqual(status, 200)
        imported = self.library(cookie)
        self.assertEqual(imported['recipes'], recipes)

    def test_parallel_revision_and_catalog_save(self):
        first = self.authenticated()
        second = self.server.login()
        before = self.library(first)
        versions = [copy.deepcopy(before['recipes']) for _ in range(2)]
        for index, recipes in enumerate(versions):
            recipes[0]['title'] = f'Concurrent title {index}'
        replies = parallel(lambda: self.replace(first, before['revision'], versions[0]),
                           lambda: self.replace(second, before['revision'], versions[1]))
        self.assertEqual(sorted(reply[0] for reply in replies), [200, 409])
        winner = next(index for index, reply in enumerate(replies) if reply[0] == 200)
        snapshot = self.library(first)
        self.assertEqual(snapshot, {'revision': before['revision'] + 1, 'recipes': versions[winner]})

        route = f"/api/catalog/{CATALOG[0]['id']}/save"
        replies = parallel(lambda: self.server.request('POST', route, {'destination': 'trial'}, first),
                           lambda: self.server.request('POST', route, {'destination': 'trial'}, second))
        self.assertEqual(sorted(reply[0] for reply in replies), [200, 201])
        self.assertEqual({reply[1]['revision'] for reply in replies}, {snapshot['revision'] + 1})
        recipe_id = replies[0][1]['recipe']['id']
        after = self.library(first)
        self.assertEqual(sum(recipe['id'] == recipe_id for recipe in after['recipes']), 1)
        self.assertEqual(after['revision'], snapshot['revision'] + 1)
        # Imported copies may intentionally retain the same catalogId.
        duplicate = {**replies[0][1]['recipe'], 'id': 'imported-catalog-copy'}
        status, _, _ = self.replace(first, after['revision'], [*after['recipes'], duplicate])
        self.assertEqual(status, 200)
        self.assertEqual(self.library(first)['recipes'][-1], duplicate)

    def test_parallel_trial_promotion_and_deletion(self):
        first = self.authenticated()
        second = self.server.login()
        route = f"/api/catalog/{CATALOG[1]['id']}/save"
        status, created, _ = self.server.request('POST', route, {'destination': 'trial'}, first)
        self.assertEqual(status, 201)
        recipe_id = created['recipe']['id']
        trial_route = f'/api/trials/{recipe_id}'
        promotion, deletion = parallel(
            lambda: self.server.request('POST', f'{trial_route}/promote', {}, first),
            lambda: self.server.request('DELETE', trial_route, {}, second),
        )
        self.assertIn((promotion[0], deletion[0]), [(200, 409), (404, 200)])
        library = self.library(first)
        self.assertEqual(library['revision'], created['revision'] + 1)
        remaining = [recipe for recipe in library['recipes'] if recipe['id'] == recipe_id]
        if promotion[0] == 200:
            self.assertEqual(len(remaining), 1)
            self.assertEqual(remaining[0]['shelf'], 'main')
            status, result, _ = self.server.request('POST', f'{trial_route}/promote', {}, first)
            self.assertEqual((status, result['moved'], result['revision']),
                             (200, False, library['revision']))
        else:
            self.assertEqual(remaining, [])
        # Always exercise a successful removal as well, regardless of which request won.
        status, created, _ = self.server.request(
            'POST', f"/api/catalog/{CATALOG[2]['id']}/save", {'destination': 'trial'}, first)
        self.assertEqual(status, 201)
        status, _, _ = self.server.request('DELETE', f"/api/trials/{created['recipe']['id']}", {}, first)
        self.assertEqual(status, 200)


class SQLiteContract(StorageContract, unittest.TestCase):
    backend = 'sqlite'


class PostgresContract(StorageContract, unittest.TestCase):
    backend = 'postgres'

    @classmethod
    def setUpClass(cls):
        cls.postgres = postgres_environment()
        parallel(lambda: run_migration(cls.postgres), lambda: run_migration(cls.postgres))

    def test_migrations_roles_and_seed_are_repeatable(self):
        cookie = self.authenticated()
        initial = self.library(cookie)
        self.assertEqual(self.replace(cookie, initial['revision'], [])[0], 200)
        saved = self.library(cookie)
        before = fixture_sql('SELECT version, applied_at FROM kroshka.schema_migrations ORDER BY version;')
        self.assertTrue(before)
        run_migration(self.fixture)
        run_migration(self.fixture, 'init-book')
        self.assertEqual(fixture_sql('SELECT version, applied_at FROM kroshka.schema_migrations ORDER BY version;'),
                         before)
        self.assertEqual(self.library(cookie), saved)
        rights = fixture_sql(
            "SELECT has_schema_privilege(current_user, 'kroshka', 'CREATE'), "
            "has_table_privilege(current_user, 'kroshka.schema_migrations', 'INSERT'), "
            "has_column_privilege(current_user, 'kroshka.recipes', 'id', 'INSERT'), "
            "has_column_privilege(current_user, 'kroshka.recipes', 'photo_id', 'INSERT');",
            role=APP_ROLE, password=APP_PASSWORD)
        self.assertEqual(rights, 'f|f|t|f')

    def test_session_and_recipe_scope_is_bound_to_book(self):
        cookie = self.authenticated()
        token = cookie.split('=', 1)[1]
        stored = fixture_sql(f"SELECT token_hash FROM kroshka.sessions WHERE book_id='{self.book_id}';")
        self.assertEqual(stored, hashlib.sha256(token.encode()).hexdigest())
        initial = self.library(cookie)
        private_recipe = {**SEEDS[0], 'id': 'first-book-test-recipe'}
        self.assertEqual(self.replace(cookie, initial['revision'], [private_recipe])[0], 200)

        other_id = str(uuid.uuid4())
        run_migration({**self.fixture, 'BOOK_ID': other_id}, 'init-book')
        self.addCleanup(fixture_sql, f"DELETE FROM kroshka.books WHERE id='{other_id}';")
        other = Server({**self.server.environment, 'BOOK_ID': other_id})
        self.addCleanup(other.stop)
        other.start()
        self.assertEqual(other.request('GET', '/api/library', cookie=cookie)[0], 401)
        other_cookie = other.login()
        status, data, _ = other.request('GET', '/api/library', cookie=other_cookie)
        self.assertEqual((status, data), (200, {'revision': 1, 'recipes': SEEDS}))
        self.assertEqual(self.server.request('GET', '/api/library', cookie=other_cookie)[0], 401)

    def test_snapshot_matches_revision_and_catalog_conflicts_with_replace(self):
        writer = self.authenticated()
        reader = self.server.login()
        initial = self.library(writer)
        recipe = {**SEEDS[0], 'title': str(initial['revision'] + 1)}
        self.assertEqual(self.replace(writer, initial['revision'], [recipe])[0], 200)
        first_revision = initial['revision'] + 1

        def write_updates():
            for next_revision in range(first_revision + 1, first_revision + 13):
                body = [{**recipe, 'title': str(next_revision)}]
                status, result, _ = self.replace(writer, next_revision - 1, body)
                self.assertEqual((status, result), (200, {'revision': next_revision}))

        def read_snapshots():
            previous = first_revision
            for _ in range(24):
                snapshot = self.library(reader)
                revision = snapshot['revision']
                self.assertGreaterEqual(revision, previous)
                self.assertEqual([entry['title'] for entry in snapshot['recipes']], [str(revision)])
                previous = revision

        parallel(write_updates, read_snapshots)
        before = self.library(writer)
        edit = [{**before['recipes'][0], 'title': 'Concurrent edit'}]
        route = f"/api/catalog/{CATALOG[3]['id']}/save"
        replacement, addition = parallel(
            lambda: self.replace(writer, before['revision'], edit),
            lambda: self.server.request('POST', route, {'destination': 'main'}, reader),
        )
        self.assertIn(replacement[0], (200, 409))
        self.assertEqual(addition[0], 201)
        snapshot = self.library(writer)
        self.assertEqual(snapshot['recipes'][-1]['id'], addition[1]['recipe']['id'])
        self.assertEqual(snapshot['recipes'][0]['title'],
                         edit[0]['title'] if replacement[0] == 200 else before['recipes'][0]['title'])
        self.assertEqual(snapshot['revision'], before['revision'] + 1 + (replacement[0] == 200))

    def test_transaction_failure_rolls_back_and_allows_retry(self):
        cookie = self.authenticated()
        snapshot = self.library(cookie)
        # A trigger scoped to this synthetic UUID forces a real failure after the
        # replacement started. It never acts on another book or an external DB.
        trigger = f'test_rollback_{uuid.UUID(self.book_id).hex}'
        fixture_sql(f"""
            CREATE FUNCTION kroshka.{trigger}() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                RAISE EXCEPTION 'Synthetic test insertion failure';
            END
            $$;
            CREATE TRIGGER {trigger} BEFORE INSERT ON kroshka.recipes
            FOR EACH ROW WHEN (NEW.book_id = '{self.book_id}' AND NEW.id = 'pg-rollback-probe')
            EXECUTE FUNCTION kroshka.{trigger}();
        """)
        attempted = [{**SEEDS[0], 'id': 'pg-rollback-probe'}]
        try:
            status, data, _ = self.replace(cookie, snapshot['revision'], attempted)
            self.assertEqual(status, 500, data)
            self.assertNotIn('Synthetic test insertion failure', data['error'])
            self.assertEqual(self.library(cookie), snapshot)
        finally:
            fixture_sql(f"""
                DROP TRIGGER {trigger} ON kroshka.recipes;
                DROP FUNCTION kroshka.{trigger}();
            """)
        self.assertEqual(self.replace(cookie, snapshot['revision'], attempted)[0], 200)
        self.assertEqual(self.library(cookie), {'revision': snapshot['revision'] + 1, 'recipes': attempted})

    def test_postgres_restart_recovers_without_sqlite_fallback(self):
        cookie = self.authenticated()
        initial = self.library(cookie)
        recipes = [{**SEEDS[0], 'image': PHOTO}]
        self.assertEqual(self.replace(cookie, initial['revision'], recipes)[0], 200)
        before = self.library(cookie)
        try:
            compose('stop', '-t', '8', 'postgres')
            status, data, _ = self.server.request('GET', '/api/library', cookie=cookie)
            self.assertEqual(status, 503, data)
            self.assertEqual(set(data), {'error'})
            self.assertNotIn(APP_PASSWORD, data['error'])
            self.assertEqual(self.server.request('GET', '/healthz')[0], 200)
            self.assertFalse(self.database_path.exists())
        finally:
            compose('start', '--wait', 'postgres')
        self.assertEqual(self.library(cookie), before)
        self.assertFalse(self.database_path.exists())

    def test_cloud_startup_fails_closed(self):
        for condition in ('missing DSN', 'missing book', 'migration role', 'unreachable PostgreSQL'):
            with self.subTest(condition=condition):
                environment = dict(self.server.environment)
                if condition == 'missing DSN':
                    environment.pop('DATABASE_URL')
                elif condition == 'missing book':
                    environment['BOOK_ID'] = str(uuid.uuid4())
                elif condition == 'migration role':
                    environment['DATABASE_URL'] = self.postgres['MIGRATION_DATABASE_URL']
                else:
                    # The chosen listener is local and reserved by this test.
                    with socket.socket() as listener:
                        listener.bind(('127.0.0.1', 0))
                        environment['DATABASE_URL'] = (
                            f'postgresql://{APP_ROLE}:{APP_PASSWORD}@127.0.0.1:'
                            f'{listener.getsockname()[1]}/{DATABASE}')
                        self.assert_startup_rejected(environment)
                    continue
                self.assert_startup_rejected(environment)

    def test_startup_rejects_incompatible_schema_version(self):
        # Only this sequential suite uses the Compose fixture.
        current_version = fixture_sql('SELECT max(version) FROM kroshka.schema_migrations;')
        self.assertTrue(current_version.isdecimal())
        fixture_sql(f'UPDATE kroshka.schema_migrations SET version=1000000 WHERE version={current_version};')
        try:
            self.assert_startup_rejected(dict(self.server.environment))
        finally:
            fixture_sql(f'UPDATE kroshka.schema_migrations SET version={current_version} WHERE version=1000000;')

    def assert_startup_rejected(self, environment):
        environment['PORT'] = str(local_port())
        result = subprocess.run(['node', 'server.js'], cwd=ROOT, env=environment,
                                capture_output=True, text=True, timeout=12)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(APP_PASSWORD, result.stderr)
        self.assertFalse(self.database_path.exists())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument('--postgres', action='store_true')
    options, unittest_args = parser.parse_known_args()
    suites = ['SQLiteContract', 'PostgresContract'] if options.postgres else ['SQLiteContract']
    unittest.main(argv=[sys.argv[0], *unittest_args], defaultTest=suites)
