"""Private photo integration checks with synthetic PostgreSQL and a loopback Storage double."""

import argparse
import base64
import copy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import http.client
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import unittest
from urllib.parse import unquote, urlsplit
import uuid
import zlib

from storage_contract_test import (
    PASSWORD, ROOT, Server, fixture_sql, parallel, postgres_environment, run_migration,
)


BUCKET = 'kroshka-test-photos'
STORAGE_KEY = 'test-fixture-secret'
PNG_TYPE = 'image/png'


def png_pixel(rgb, animated=False):
    """A valid single-pixel RGB PNG with a caller-chosen synthetic color."""
    def chunk(kind, data):
        return struct.pack('!I', len(data)) + kind + data + struct.pack('!I', zlib.crc32(kind + data))

    frame = struct.pack('!5I2H2B', 0, 1, 1, 0, 0, 1, 10, 0, 0)
    animation_control = (chunk(b'acTL', struct.pack('!2I', 2, 0)) + chunk(b'fcTL', frame)) if animated else b''
    second_frame = (chunk(b'fcTL', struct.pack('!I', 1) + frame[4:])
                    + chunk(b'fdAT', struct.pack('!I', 2) + zlib.compress(b'\0\0\0\0'))) if animated else b''
    return (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('!2I5B', 1, 1, 8, 2, 0, 0, 0))
            + animation_control
            + chunk(b'IDAT', zlib.compress(b'\0' + bytes(rgb)))
            + second_frame
            + chunk(b'IEND', b''))


GREEN_PHOTO = png_pixel((16, 148, 27))
ORANGE_PHOTO = png_pixel((249, 143, 15))
LEGACY_IMAGE = 'data:image/png;base64,' + base64.b64encode(GREEN_PHOTO).decode()


class StorageDouble(ThreadingHTTPServer):
    def __init__(self):
        super().__init__(('127.0.0.1', 0), StorageRequest)
        self.objects = {}
        self.requests = []
        self.fault = None
        self.public = False
        self.lock = threading.Lock()

    @property
    def url(self):
        return f'http://127.0.0.1:{self.server_port}'

    def fail_next(self, fault):
        with self.lock:
            self.fault = fault

    def snapshot(self):
        with self.lock:
            return dict(self.objects)

    def start(self):
        self.thread = threading.Thread(target=self.serve_forever, daemon=True)
        self.thread.start()

    def stop(self):
        self.shutdown()
        self.server_close()
        self.thread.join(timeout=5)


class StorageRequest(BaseHTTPRequestHandler):
    def log_message(self, _format, *args):
        pass

    def answer(self, status, body=b'', content_type='application/json'):
        self.send_response(status)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Content-Type', content_type)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def authorized(self):
        if self.headers.get('apikey') == STORAGE_KEY:
            return True
        self.answer(403, b'{"message":"fixture key rejected"}')
        return False

    def path_bits(self):
        return [unquote(part) for part in urlsplit(self.path).path.strip('/').split('/')]

    def do_POST(self):
        if not self.authorized():
            return
        parts = self.path_bits()
        if parts[:4] != ['storage', 'v1', 'object', BUCKET] or len(parts) != 6:
            return self.answer(404, b'{"message":"fixture unexpected path"}')
        key = '/'.join(parts[4:])
        if self.headers.get('x-upsert') != 'false':
            return self.answer(400, b'{"message":"immutable fixture storage"}')
        body = self.rfile.read(int(self.headers.get('Content-Length', '0')))
        with self.server.lock:
            self.server.requests.append(('upload', key))
            if self.server.fault == 'upload':
                self.server.fault = None
                return self.answer(503, b'{"message":"fixture provider upload error"}')
            if key in self.server.objects:
                return self.answer(409, b'{"message":"The resource already exists"}')
            self.server.objects[key] = (self.headers['Content-Type'], body)
            if self.server.fault == 'upload_after_write':
                self.server.fault = None
                return self.answer(503, b'{"message":"fixture acknowledgement lost"}')
        self.answer(200, b'{}')

    def do_GET(self):
        if not self.authorized():
            return
        parts = self.path_bits()
        if parts == ['storage', 'v1', 'bucket', BUCKET]:
            return self.answer(200, json.dumps({'public': self.server.public}).encode())
        if parts[:5] != ['storage', 'v1', 'object', 'authenticated', BUCKET] or len(parts) != 7:
            return self.answer(404, b'{"message":"fixture unexpected path"}')
        key = '/'.join(parts[5:])
        with self.server.lock:
            self.server.requests.append(('read', key))
            if self.server.fault == 'read':
                self.server.fault = None
                return self.answer(503, b'{"message":"fixture provider read error"}')
            stored = self.server.objects.get(key)
            if self.server.fault == 'corrupt_read' and stored:
                self.server.fault = None
                stored = (stored[0], bytes(len(stored[1])))
        if stored is None:
            return self.answer(404, b'{"message":"fixture missing object"}')
        self.answer(200, stored[1], stored[0])

    def do_DELETE(self):
        if not self.authorized():
            return
        if self.path_bits() != ['storage', 'v1', 'object', BUCKET]:
            return self.answer(404, b'{"message":"fixture unexpected path"}')
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', '0'))))
        with self.server.lock:
            self.server.requests.extend(('delete', key) for key in body['prefixes'])
            if self.server.fault == 'delete':
                self.server.fault = None
                return self.answer(503, b'{"message":"fixture provider delete error"}')
            for key in body['prefixes']:
                self.server.objects.pop(key, None)
        self.answer(200, b'[]')


class PhotoFixture:
    @classmethod
    def setUpClass(cls):
        cls.postgres = postgres_environment()
        run_migration(cls.postgres)

    def setUp(self):
        self.provider = StorageDouble()
        self.provider.start()
        self.addCleanup(self.provider.stop)
        self.directory = tempfile.TemporaryDirectory(prefix='kroshka-photos-contract-')
        self.addCleanup(self.directory.cleanup)
        self.server, self.book_id = self.open_book()
        self.cookie = self.server.login()
        self.origin = f'http://127.0.0.1:{self.server.port}'

    def open_book(self):
        book_id = str(uuid.uuid4())
        fixture = {**self.postgres, 'BOOK_ID': book_id, 'FAMILY_PASSWORD': PASSWORD}
        run_migration(fixture, 'init-book')
        self.addCleanup(fixture_sql, f"DELETE FROM kroshka.books WHERE id='{book_id}';")
        environment = {
            **fixture,
            'DATA_DIR': str(Path(self.directory.name) / book_id),
            'PHOTO_STORAGE': 'supabase',
            'SUPABASE_URL': self.provider.url,
            'SUPABASE_STORAGE_BUCKET': BUCKET,
            'SUPABASE_STORAGE_SECRET_KEY': STORAGE_KEY,
            'SUPABASE_STORAGE_ALLOW_HTTP_LOOPBACK': '1',
        }
        environment.pop('FAMILY_PASSWORD')
        environment.pop('MIGRATION_DATABASE_URL')
        server = Server(environment)
        self.addCleanup(server.stop)
        server.start()
        return server, book_id

    def photo_request(self, method, identifier, *, server=None, cookie=None, origin=None, body=None, mime=PNG_TYPE):
        server = server or self.server
        headers = {}
        if cookie:
            headers['Cookie'] = cookie
        if origin:
            headers['Origin'] = origin
        if body is not None:
            headers['Content-Type'] = mime
        connection = http.client.HTTPConnection('127.0.0.1', server.port, timeout=15)
        try:
            connection.request(method, f'/api/photos/{identifier}', body=body, headers=headers)
            response = connection.getresponse()
            return response.status, response.read(), response.headers
        finally:
            connection.close()

    def upload(self, identifier=None, photo=GREEN_PHOTO):
        identifier = identifier or uuid.uuid4()
        status, data, _ = self.photo_request(
            'PUT', identifier, body=photo, cookie=self.cookie, origin=self.origin)
        self.assertIn(status, (200, 201), data)
        self.assertEqual(json.loads(data)['image'], f'photo:{identifier}')
        return identifier, json.loads(data)['image']

    def attach(self, image, *, server=None, cookie=None, revision=None):
        server, cookie = server or self.server, cookie or self.cookie
        status, library, _ = server.request('GET', '/api/library', cookie=cookie)
        self.assertEqual(status, 200, library)
        recipes = copy.deepcopy(library['recipes'])
        recipes[0]['image'] = image
        return server.request('PUT', '/api/library', {
            'revision': revision if revision is not None else library['revision'],
            'recipes': recipes,
        }, cookie=cookie)

    def get_photo(self, identifier):
        return self.photo_request('GET', identifier, cookie=self.cookie)

    def delete_photo(self, identifier):
        return self.photo_request('DELETE', identifier, cookie=self.cookie, origin=self.origin)


class PhotoStorageContract(PhotoFixture, unittest.TestCase):
    def migrate_photos(self, *args):
        return subprocess.run(['node', 'storage/migrate-photos.js', *args], cwd=ROOT,
                              env=self.server.environment, text=True, capture_output=True, timeout=30)

    def test_upload_attach_auth_and_private_response(self):
        session = self.server.request('GET', '/api/session', cookie=self.cookie)[1]
        self.assertIs(session.get('photosEnabled'), True)
        identifier, image = self.upload()
        self.assertEqual(self.get_photo(identifier)[0], 404)
        self.assertEqual(self.attach(image)[0], 200)
        status, body, headers = self.get_photo(identifier)
        self.assertEqual((status, body), (200, GREEN_PHOTO))
        self.assertEqual(headers['Content-Type'], PNG_TYPE)
        self.assertIn('private', headers['Cache-Control'])
        self.assertIn('no-store', headers['Cache-Control'])
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
        self.assertNotIn(STORAGE_KEY.encode(), body)
        self.assertEqual(self.photo_request('GET', identifier)[0], 401)
        self.assertEqual(self.delete_photo(identifier)[0], 409)
        self.assertEqual(self.get_photo(identifier)[1], GREEN_PHOTO)
        self.assertEqual(self.provider.snapshot(), {f'{self.book_id}/{identifier}': (PNG_TYPE, GREEN_PHOTO)})

    def test_file_validation_and_origin_never_reach_provider(self):
        identifier = uuid.uuid4()
        for description, data, mime, cookie, origin, expected in [
                ('unauthenticated', GREEN_PHOTO, PNG_TYPE, None, self.origin, {401}),
                ('missing origin', GREEN_PHOTO, PNG_TYPE, self.cookie, None, {403}),
                ('foreign origin', GREEN_PHOTO, PNG_TYPE, self.cookie, 'https://example.invalid', {403}),
                ('invalid format', b'<svg/>', 'image/svg+xml', self.cookie, self.origin, {400, 415}),
                ('mime spoof', GREEN_PHOTO, 'image/jpeg', self.cookie, self.origin, {400, 415, 422}),
                ('animated PNG', png_pixel((16, 148, 27), animated=True), PNG_TYPE, self.cookie, self.origin, {422}),
                ('corrupt png', GREEN_PHOTO[:24], PNG_TYPE, self.cookie, self.origin, {400, 415, 422}),
                ('oversized', bytes(4 * 1024 * 1024), PNG_TYPE, self.cookie, self.origin, {413}),
        ]:
            with self.subTest(description=description):
                reply = self.photo_request('PUT', identifier, body=data, mime=mime, cookie=cookie, origin=origin)
                self.assertIn(reply[0], expected, reply[1])
        self.assertEqual(self.provider.requests, [])
        self.assertEqual(self.provider.snapshot(), {})

    def test_upload_failure_and_retry_preserve_attached_photo(self):
        old_id, old_image = self.upload()
        self.assertEqual(self.attach(old_image)[0], 200)
        starting = self.server.request('GET', '/api/library', cookie=self.cookie)[1]
        new_id = uuid.uuid4()
        self.provider.fail_next('upload')
        status, error, _ = self.photo_request(
            'PUT', new_id, body=ORANGE_PHOTO, cookie=self.cookie, origin=self.origin)
        self.assertIn(status, (502, 503), error)
        self.assertNotIn(b'fixture provider upload error', error)
        self.assertEqual(self.get_photo(old_id)[1], GREEN_PHOTO)
        self.assertEqual(self.server.request('GET', '/api/library', cookie=self.cookie)[1], starting)
        _, new_image = self.upload(new_id, ORANGE_PHOTO)
        self.assertEqual(self.attach(new_image, revision=starting['revision'] - 1)[0], 409)
        self.assertEqual(self.get_photo(old_id)[1], GREEN_PHOTO)
        self.assertEqual(self.get_photo(new_id)[0], 404)
        self.assertEqual(self.attach(new_image)[0], 200)
        self.assertEqual(self.get_photo(new_id)[1], ORANGE_PHOTO)
        self.assertEqual(self.get_photo(old_id)[0], 404)
        self.assertIn(f'{self.book_id}/{old_id}', self.provider.snapshot())

    def test_uploaded_but_unacknowledged_object_can_be_retried_immutably(self):
        identifier = uuid.uuid4()
        self.provider.fail_next('upload_after_write')
        status, error, _ = self.photo_request(
            'PUT', identifier, body=GREEN_PHOTO, cookie=self.cookie, origin=self.origin)
        self.assertIn(status, (502, 503), error)
        self.assertEqual(self.get_photo(identifier)[0], 404)
        _, image = self.upload(identifier)
        self.assertEqual(self.attach(image)[0], 200)
        status, error, _ = self.photo_request(
            'PUT', identifier, body=ORANGE_PHOTO, cookie=self.cookie, origin=self.origin)
        self.assertEqual(status, 409, error)
        self.assertEqual(self.get_photo(identifier)[1], GREEN_PHOTO)

    def test_book_scope_and_detached_delete_retry(self):
        identifier, image = self.upload()
        self.assertEqual(self.attach(image)[0], 200)
        second, second_book = self.open_book()
        other_cookie = second.login()
        other_origin = f'http://127.0.0.1:{second.port}'
        self.assertEqual(self.photo_request('GET', identifier, server=second, cookie=other_cookie)[0], 404)
        self.assertIn(self.attach(image, server=second, cookie=other_cookie)[0], (400, 404, 409))
        self.assertIn(self.photo_request(
            'DELETE', identifier, server=second, cookie=other_cookie, origin=other_origin)[0], (200, 204, 404))
        self.assertNotIn(('delete', f'{self.book_id}/{identifier}'), self.provider.requests)
        self.assertNotIn(f'{second_book}/{identifier}', self.provider.snapshot())
        self.assertEqual(self.attach(LEGACY_IMAGE)[0], 200)
        unchanged = self.server.request('GET', '/api/library', cookie=self.cookie)[1]
        self.assertEqual(unchanged['recipes'][0]['image'], LEGACY_IMAGE)
        self.provider.fail_next('delete')
        status, error, _ = self.delete_photo(identifier)
        self.assertIn(status, (502, 503), error)
        self.assertIn(self.attach(image)[0], (400, 404, 409))
        self.assertIn(f'{self.book_id}/{identifier}', self.provider.snapshot())
        self.assertIn(self.delete_photo(identifier)[0], (200, 204))
        self.assertNotIn(f'{self.book_id}/{identifier}', self.provider.snapshot())
        self.assertEqual(self.server.request('GET', '/api/library', cookie=self.cookie)[1], unchanged)
        self.assertIn(self.delete_photo(identifier)[0], (200, 204, 404))
        status, error, _ = self.photo_request(
            'PUT', identifier, body=GREEN_PHOTO, cookie=self.cookie, origin=self.origin)
        self.assertEqual(status, 409, error)

    def test_provider_read_error_has_no_cached_or_exposed_details(self):
        identifier, image = self.upload()
        self.assertEqual(self.attach(image)[0], 200)
        self.provider.fail_next('read')
        status, error, _ = self.get_photo(identifier)
        self.assertIn(status, (502, 503), error)
        self.assertNotIn(b'fixture provider read error', error)
        self.assertNotIn(STORAGE_KEY.encode(), error)
        self.provider.fail_next('corrupt_read')
        status, error, _ = self.get_photo(identifier)
        self.assertEqual(status, 503, error)
        self.assertEqual(self.get_photo(identifier)[1], GREEN_PHOTO)

    def test_concurrent_delete_and_attach_cannot_leave_broken_reference(self):
        identifier, image = self.upload()
        attach, deletion = parallel(lambda: self.attach(image), lambda: self.delete_photo(identifier))
        if attach[0] == 200:
            self.assertEqual(deletion[0], 409)
            self.assertEqual(self.get_photo(identifier)[1], GREEN_PHOTO)
        else:
            self.assertIn(attach[0], (400, 404, 409))
            self.assertIn(deletion[0], (200, 204))
            self.assertEqual(self.get_photo(identifier)[0], 404)
            library = self.server.request('GET', '/api/library', cookie=self.cookie)[1]
            self.assertNotIn(image, (recipe['image'] for recipe in library['recipes']))
            self.assertNotIn(f'{self.book_id}/{identifier}', self.provider.snapshot())

    def test_public_bucket_rejected_before_writing_object(self):
        self.provider.public = True
        status, error, _ = self.photo_request(
            'PUT', uuid.uuid4(), body=GREEN_PHOTO, cookie=self.cookie, origin=self.origin)
        self.assertIn(status, (502, 503), error)
        self.assertEqual(self.provider.snapshot(), {})
        self.assertEqual(self.provider.requests, [])

    def test_legacy_migration_dry_run_and_retry_preserve_recipes(self):
        status, library, _ = self.server.request('GET', '/api/library', cookie=self.cookie)
        self.assertEqual(status, 200)
        library['recipes'][0]['image'] = LEGACY_IMAGE
        # Syntactically accepted legacy data URLs are not necessarily decodable.
        invalid = 'data:image/png;base64,' + base64.b64encode(GREEN_PHOTO[:24]).decode()
        library['recipes'][1]['image'] = invalid
        status, _, _ = self.server.request('PUT', '/api/library', library, cookie=self.cookie)
        self.assertEqual(status, 200)
        before = self.server.request('GET', '/api/library', cookie=self.cookie)[1]

        rehearsal = self.migrate_photos('--dry-run')
        self.assertEqual(rehearsal.returncode, 0, rehearsal.stderr)
        self.assertEqual(json.loads(rehearsal.stdout), {
            'mode': 'dry-run', 'revision': before['revision'], 'eligible': 1, 'skipped': 1,
        })
        stale = self.migrate_photos('--apply', '--expect-revision', str(before['revision'] - 1))
        self.assertNotEqual(stale.returncode, 0)
        self.assertEqual(self.provider.requests, [])
        self.assertEqual(self.server.request('GET', '/api/library', cookie=self.cookie)[1], before)

        args = ('--apply', '--expect-revision', str(before['revision']))
        self.provider.fail_next('upload')
        failed = self.migrate_photos(*args)
        self.assertNotEqual(failed.returncode, 0)
        self.assertEqual(self.server.request('GET', '/api/library', cookie=self.cookie)[1], before)

        migrated = self.migrate_photos(*args)
        self.assertEqual(migrated.returncode, 0, migrated.stderr)
        self.assertEqual(json.loads(migrated.stdout.splitlines()[-1]), {
            'revision': before['revision'] + 1, 'migrated': 1, 'skipped': 1,
        })
        after = self.server.request('GET', '/api/library', cookie=self.cookie)[1]
        image = after['recipes'][0]['image']
        self.assertTrue(image.startswith('photo:'))
        self.assertEqual(self.get_photo(image.removeprefix('photo:'))[1], GREEN_PHOTO)
        self.assertEqual(after['recipes'][1:], before['recipes'][1:])
        repeated = self.migrate_photos('--apply', '--expect-revision', str(after['revision']))
        self.assertEqual(repeated.returncode, 0, repeated.stderr)
        self.assertEqual(self.server.request('GET', '/api/library', cookie=self.cookie)[1], after)


class PhotoBrowserContract(PhotoFixture, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from playwright.sync_api import sync_playwright

        super().setUpClass()
        cls.playwright = sync_playwright().start()
        cls.addClassCleanup(cls.playwright.stop)
        executable = os.environ.get('CHROMIUM_EXECUTABLE') or shutil.which('chromium') or shutil.which('google-chrome')
        cls.browser = cls.playwright.chromium.launch(headless=True, executable_path=executable)
        cls.addClassCleanup(cls.browser.close)

    def open_browser(self):
        from playwright.sync_api import expect

        context = self.browser.new_context(accept_downloads=True)
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(self.origin, wait_until='networkidle')
        page.locator('#family-password').fill(PASSWORD)
        page.locator('#auth-submit').click()
        expect(page.locator('#app-shell')).to_be_visible()
        return page, expect

    def test_revoked_session_closes_editor_and_erases_private_fields(self):
        identifier, image = self.upload()
        status, library, _ = self.server.request('GET', '/api/library', cookie=self.cookie)
        self.assertEqual(status, 200)
        target = library['recipes'][0]
        target.update(image=image, title='Private synthetic title')
        status, _, _ = self.server.request('PUT', '/api/library', library, cookie=self.cookie)
        self.assertEqual(status, 200)
        page, expect = self.open_browser()
        page.locator(f'[data-open="{target["id"]}"]').click()
        page.locator('#recipe-dialog [data-edit]').click()
        form = page.locator('#recipe-form')
        expect(form.locator('[name=title]')).to_have_value('Private synthetic title')
        form.locator('[name=title]').fill('Unsaved private draft')

        browser_cookie = next(cookie for cookie in page.context.cookies() if cookie['name'] == 'kroshka_session')
        status, _, _ = self.server.request('POST', '/api/logout', cookie=f'kroshka_session={browser_cookie["value"]}')
        self.assertEqual(status, 200)
        page.evaluate("window.dispatchEvent(new Event('online'))")

        expect(page.locator('#auth-screen')).to_be_visible()
        expect(page.locator('#editor-dialog')).not_to_be_visible()
        expect(page.locator('.recipe-card')).to_have_count(0)
        expect(form.locator('[name=title]')).to_have_value('')
        self.assertNotIn(f'/api/photos/{identifier}', page.locator('#editor-dialog').inner_html())

    def test_export_keeps_bytes_and_reimport_does_not_clone_photo(self):
        identifier, image = self.upload()
        self.assertEqual(self.attach(image)[0], 200)
        page, expect = self.open_browser()
        page.on('dialog', lambda dialog: dialog.accept())
        expect(page.locator(f'#recipe-grid img[src="/api/photos/{identifier}"]')).to_have_count(1)
        with page.expect_download() as exported:
            page.locator('#export-data').click()
        payload = Path(exported.value.path()).read_bytes()
        data = json.loads(payload)
        self.assertEqual(data['version'], 1)
        self.assertEqual(data['recipes'][0]['image'], LEGACY_IMAGE)
        self.assertNotIn(STORAGE_KEY.encode(), payload)
        self.assertNotIn(f'{self.book_id}/{identifier}'.encode(), payload)
        request = lambda reply: reply.request.method == 'PUT' and reply.url == self.origin + '/api/library'
        with page.expect_response(request) as saved:
            page.locator('#import-file').set_input_files({
                'name': 'synthetic-recipes.json', 'mimeType': 'application/json', 'buffer': payload,
            })
        self.assertEqual(saved.value.status, 200)
        library = self.server.request('GET', '/api/library', cookie=self.cookie)[1]
        self.assertEqual(len(library['recipes']), len(data['recipes']))
        self.assertEqual(library['recipes'][0]['image'], image)

    def test_upload_failure_preserves_open_draft_and_can_be_retried(self):
        old_id, image = self.upload()
        self.assertEqual(self.attach(image)[0], 200)
        before = self.server.request('GET', '/api/library', cookie=self.cookie)[1]
        identifier = before['recipes'][0]['id']
        page, expect = self.open_browser()
        page.locator(f'[data-open="{identifier}"]').click()
        page.locator('#recipe-dialog [data-edit]').click()
        form = page.locator('#recipe-form')
        form.locator('[name=title]').fill('Synthetic edit with a new photo')
        page.locator('#image-upload').set_input_files({
            'name': 'synthetic-photo.png', 'mimeType': PNG_TYPE, 'buffer': ORANGE_PHOTO,
        })
        expect(page.locator('#image-preview img[src^="data:image/jpeg"]')).to_be_visible()
        self.provider.fail_next('upload')
        submit = form.locator('[type=submit]')
        submit.click()
        expect(page.locator('#form-error')).to_contain_text('Хранилище фотографий')
        expect(page.locator('#editor-dialog')).to_be_visible()
        expect(form.locator('[name=title]')).to_have_value('Synthetic edit with a new photo')
        expect(page.locator('#image-preview img[src^="data:image/jpeg"]')).to_be_visible()
        self.assertEqual(self.server.request('GET', '/api/library', cookie=self.cookie)[1], before)
        self.assertEqual(self.get_photo(old_id)[1], GREEN_PHOTO)

        submit.click()
        expect(page.locator('#editor-dialog')).not_to_be_visible()
        after = self.server.request('GET', '/api/library', cookie=self.cookie)[1]
        photo_id = after['recipes'][0]['image'].removeprefix('photo:')
        self.assertEqual(after['revision'], before['revision'] + 1)
        self.assertNotEqual(photo_id, str(old_id))
        self.assertEqual(after['recipes'][0]['title'], 'Synthetic edit with a new photo')
        status, body, headers = self.get_photo(photo_id)
        self.assertEqual((status, headers['Content-Type']), (200, 'image/jpeg'))
        self.assertTrue(body.startswith(b'\xff\xd8\xff'))
        self.assertEqual(self.get_photo(old_id)[0], 404)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument('--browser', action='store_true')
    options, unittest_args = parser.parse_known_args()
    suites = ['PhotoStorageContract', 'PhotoBrowserContract'] if options.browser else ['PhotoStorageContract']
    unittest.main(argv=[sys.argv[0], *unittest_args], defaultTest=suites, verbosity=2)
