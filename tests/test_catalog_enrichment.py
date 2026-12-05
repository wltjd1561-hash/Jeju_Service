import io
import json
from pathlib import Path
from runpy import run_path
import unittest
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
catalog = run_path(str(SCRIPTS / 'enrich-catalog.py'))
collector = run_path(str(SCRIPTS / 'collect-tourapi.py'))


class CatalogEnrichment(unittest.TestCase):
    def test_exact_name_requires_matching_location_and_conflicts_are_held(self):
        original = {'id': 'saved-id', 'names': {'ko': '제주 문화관'}, 'address': '제주특별자치도 제주시 중앙로 1',
                    'lat': 33.5, 'lng': 126.5, 'category': 'museum'}
        row = {'name': '제주문화관', 'address': original['address'], 'lat': 33.5001, 'lng': 126.5,
               'category': 'museum', 'provider': 'tourapi', 'sourceId': '123'}
        self.assertEqual(catalog['match'](row, [original]), (original, []))
        self.assertEqual(catalog['match']({**row, 'lat': 33.2}, [original]), (None, ['saved-id']))
        self.assertEqual(catalog['match'](row, [original, {**original, 'id': 'other-id'}]),
                         (None, ['saved-id', 'other-id']))

    def test_midnight_defaults_are_missing_and_false_is_explicit(self):
        row = {'평일오픈시간': '0:00', '평일클로즈시간': '0:00',
               '휴식시작시간': '1:30', '휴식종료시간': '0:00', '장애인화장실': 'N', '장애인주차구역': ''}
        hours, fact = catalog['visitjeju_facts'](row, '2026-03-03')
        self.assertEqual(hours, {})
        self.assertNotIn('rest', fact)
        self.assertEqual(fact['facilities'], {'accessibleToilet': False})
        hours, fact = catalog['visitjeju_facts']({**row, '평일오픈시간': '9:00', '평일클로즈시간': '18:00',
                                                 '휴식시작시간': '12:00', '휴식종료시간': '13:00'}, '2026-03-03')
        self.assertEqual(hours['Mo'], [['09:00', '12:00'], ['13:00', '18:00']])
        self.assertEqual(fact['rest'], ['12:00', '13:00'])
        self.assertNotIn('Sa', hours)

    def test_collector_pages_all_five_types_and_reuses_unchanged_details(self):
        calls = []

        def open_mock(url, timeout):
            self.assertEqual(timeout, 15)
            query = parse_qs(urlsplit(url).query)
            self.assertEqual(query['serviceKey'], ['test+key'])
            calls.append(query)
            kind = query.get('contentTypeId', [''])[0]
            if 'areaBasedList2' in url:
                self.assertEqual(query['areaCode'], ['39'])
                page = int(query['pageNo'][0])
                total = 101 if kind == '12' else 1
                items = [{'contentid': str(int(kind) * 1000 + index), 'contenttypeid': kind,
                          'areacode': '39', 'modifiedtime': '20261205'}
                         for index in range((page - 1) * 100, min(total, page * 100))]
            else:
                total = 1
                items = [{'contentid': query['contentId'][0], 'usetime': '09:00–18:00'}]
            return io.BytesIO(json.dumps({'response': {'header': {'resultCode': '0000'},
                'body': {'totalCount': total, 'items': {'item': items[0] if len(items) == 1 else items}}}}).encode())

        batch = collector['fetch_collection']('test%2Bkey', 7, 1, opener=open_mock)
        self.assertEqual(len(batch['items']), 105)
        self.assertEqual(batch['requests'], 7)
        self.assertEqual(len(batch['details']), 1)
        renewed = collector['fetch_collection']('test%2Bkey', 6, 1, prior=batch, opener=open_mock)
        self.assertEqual(renewed['requests'], 6)
        self.assertEqual(renewed['details'], batch['details'])

    def test_service_errors_never_echo_the_key(self):
        def refused(url, timeout):
            raise HTTPError(url, 403, 'Forbidden', {}, None)

        with self.assertRaisesRegex(ValueError, r'HTTP 403') as error:
            collector['fetch_collection']('test-secret-key', 6, 1, opener=refused)
        self.assertNotIn('test-secret-key', str(error.exception))


if __name__ == '__main__':
    unittest.main()
