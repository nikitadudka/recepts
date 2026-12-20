"""Tests for deterministic catalog search and item endpoints on an isolated SQLite book."""
import json
import sys
import unittest
from pathlib import Path
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parent))
from json_api_test import book  # noqa: E402


class CatalogSearchApiTests(unittest.TestCase):
    def test_requires_authentication(self):
        with book() as instance:
            for path in ('/api/catalog/search', '/api/catalog/mojito'):
                status, data, _ = instance.request('GET', path, authenticated=False)
                self.assertEqual(status, 401, (path, data))
                self.assertEqual(set(data), {'error'})

    def test_search_pagination_filters_and_consistency(self):
        with book() as instance:
            status, stats, _ = instance.request('GET', '/api/catalog')
            self.assertEqual(status, 200)

            status, page1, _ = instance.request('GET', '/api/catalog/search?limit=5&offset=0')
            self.assertEqual(status, 200)
            self.assertEqual(page1['total'], stats['total'])
            self.assertEqual(page1['matched'], stats['total'])
            self.assertEqual(len(page1['items']), 5)
            self.assertEqual(page1['limit'], 5)
            self.assertEqual(page1['offset'], 0)

            status, page2, _ = instance.request('GET', '/api/catalog/search?limit=5&offset=5')
            self.assertEqual(status, 200)
            self.assertEqual(len(page2['items']), 5)
            self.assertTrue(set(i['id'] for i in page1['items']).isdisjoint(i['id'] for i in page2['items']))

            query = urlencode({'q': 'чечевица и лук', 'kind': 'dish', 'limit': 20})
            status, filtered, _ = instance.request('GET', '/api/catalog/search?' + query)
            self.assertEqual(status, 200)
            status, rand, _ = instance.request('GET', '/api/catalog/random?' + urlencode({'q': 'чечевица и лук', 'kind': 'dish'}))
            self.assertEqual(status, 200)
            self.assertEqual(filtered['matched'], rand['matched'])
            self.assertGreater(filtered['matched'], 0)

            status, cocktails, _ = instance.request('GET', '/api/catalog/search?kind=cocktail&limit=60')
            self.assertEqual(status, 200)
            self.assertEqual(cocktails['matched'], stats['counts']['cocktail'])
            self.assertTrue(all(item['recipeKind'] == 'cocktail' for item in cocktails['items']))

            status, empty, _ = instance.request('GET', '/api/catalog/search?q=xyz-nothing-found')
            self.assertEqual(status, 200)
            self.assertEqual(empty['matched'], 0)
            self.assertEqual(empty['items'], [])

    def test_item_endpoint_and_validation(self):
        with book() as instance:
            status, found, _ = instance.request('GET', '/api/catalog/mojito')
            self.assertEqual(status, 200)
            self.assertEqual(found['recipe']['id'], 'mojito')
            self.assertTrue(found['recipe']['ingredients'])
            self.assertTrue(found['recipe']['steps'])

            status, missing, _ = instance.request('GET', '/api/catalog/does-not-exist-123')
            self.assertEqual(status, 404)
            self.assertEqual(set(missing), {'error'})

            for query in (
                'limit=0',
                'limit=61',
                'limit=',
                'limit=abc',
                'offset=-1',
                'offset=',
                'offset=10001',
                'kind=invalid',
                urlencode({'q': 'а' * 151}),
            ):
                with self.subTest(query=query):
                    status, data, _ = instance.request('GET', '/api/catalog/search?' + query)
                    self.assertEqual(status, 400, (query, status, data))
                    self.assertEqual(set(data), {'error'})

    def test_saving_from_catalog_item_still_prevents_duplicates(self):
        with book() as instance:
            status, item, _ = instance.request('GET', '/api/catalog/mojito')
            self.assertEqual(status, 200)
            recipe_id = item['recipe']['id']
            first = instance.request('POST', f'/api/catalog/{recipe_id}/save', json.dumps({'destination': 'trial'}).encode())
            self.assertEqual(first[0], 201)
            second = instance.request('POST', f'/api/catalog/{recipe_id}/save', json.dumps({'destination': 'trial'}).encode())
            self.assertEqual(second[0], 200)
            self.assertTrue(second[1]['alreadySaved'])


if __name__ == '__main__':
    unittest.main()
