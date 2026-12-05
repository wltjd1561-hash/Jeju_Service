"""Collect authorized Jeju records from KTO KorService2 into an offline input file."""
import argparse
from datetime import datetime
import json
import os
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, unquote
from urllib.request import urlopen
from zoneinfo import ZoneInfo

BASE = 'https://apis.data.go.kr/B551011/KorService2/'
TYPES = ('12', '14', '28', '38', '39')
LIST_FIELDS = ('contentid', 'contenttypeid', 'areacode', 'title', 'addr1', 'mapx', 'mapy', 'modifiedtime')
INTRO_FIELDS = ('usetime', 'restdate', 'admissionfee', 'usetimeculture', 'restdateculture', 'usefee',
                'usetimeleports', 'restdateleports', 'usefeeleports', 'opentime', 'restdateshopping',
                'opentimefood', 'restdatefood')

def fetch_collection(service_key, max_requests, detail_limit, prior=None, opener=urlopen):
    requests = 0
    observed = datetime.now(ZoneInfo('Asia/Seoul')).date().isoformat()
    common = {'serviceKey': unquote(service_key), 'MobileOS': 'ETC', 'MobileApp': 'JEJUON', '_type': 'json'}

    def call(operation, **params):
        nonlocal requests
        if requests >= max_requests:
            raise ValueError('Request budget exhausted during listing; increase it within your granted quota.')
        requests += 1
        try:
            with opener(BASE + operation + '?' + urlencode({**common, **params}), timeout=15) as response:
                document = json.loads(response.read(4_000_001))
            envelope = document['response']
            result = str(envelope['header']['resultCode'])
            if result not in ('0', '0000'):
                raise ValueError('TourAPI returned an unsuccessful result code.')
            body = envelope['body']
            items = body.get('items') or {}
            rows = items.get('item', [])
            if isinstance(rows, dict):
                rows = [rows]
            if not isinstance(rows, list):
                raise ValueError('Unexpected TourAPI response list.')
            return body, rows
        except HTTPError as error:
            raise ValueError(f'TourAPI refused {operation} (HTTP {error.code}). Check access and quota.') from None
        except (URLError, TimeoutError, KeyError, TypeError, json.JSONDecodeError):
            raise ValueError(f'TourAPI returned an unavailable or invalid {operation} response.') from None

    items = {}
    for kind in TYPES:
        page = 1
        while True:
            body, rows = call('areaBasedList2', areaCode='39', contentTypeId=kind, numOfRows=100, pageNo=page, arrange='A')
            try:
                total = int(body['totalCount'])
            except (KeyError, TypeError, ValueError):
                raise ValueError('TourAPI returned an invalid listing count.') from None
            if total < 0 or (page == 1 and total and not rows):
                raise ValueError('TourAPI returned an invalid listing count.')
            for row in rows:
                if (str(row.get('areacode')) != '39' or str(row.get('contenttypeid')) != kind
                        or not str(row.get('contentid') or '').isdigit()):
                    raise ValueError('Unexpected TourAPI region, type or content identifier.')
                identifier = str(row['contentid'])
                if identifier in items:
                    raise ValueError('TourAPI repeated a content ID. Retry after its listing stabilizes.')
                items[identifier] = {field: row[field] for field in LIST_FIELDS if field in row}
            if len(rows) != min(100, max(0, total - (page - 1) * 100)):
                raise ValueError('TourAPI changed its listing length during collection. Retry collection.')
            if page * 100 >= total:
                break
            page += 1

    previous = {str(item['contentid']): item for item in (prior or {}).get('items', [])}
    details, fetched = {}, 0
    for identifier, item in items.items():
        old = previous.get(identifier)
        if old and item.get('modifiedtime') and item['modifiedtime'] == old.get('modifiedtime') and identifier in prior.get('details', {}):
            details[identifier] = prior['details'][identifier]
        elif fetched < detail_limit and requests < max_requests:
            _, rows = call('detailIntro2', contentId=identifier, contentTypeId=item['contenttypeid'], numOfRows=1, pageNo=1)
            if rows and str(rows[0].get('contentid')) == identifier:
                details[identifier] = {field: rows[0][field] for field in INTRO_FIELDS if field in rows[0]}
                details[identifier]['observed'] = observed
            fetched += 1
    return {'observed': observed, 'items': list(items.values()),
            'details': details, 'requests': requests}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--previous', type=Path)
    parser.add_argument('--max-requests', type=int, default=900)
    parser.add_argument('--detail-limit', type=int, default=300)
    args = parser.parse_args()
    key = os.environ.get('TOURAPI_SERVICE_KEY', '').strip()
    if not key:
        parser.exit(2, 'TOURAPI_SERVICE_KEY is required; no request was made.\n')
    if args.max_requests < 1 or args.detail_limit < 0:
        parser.error('Use positive max requests and a nonnegative detail limit.')
    prior = json.loads(args.previous.read_text(encoding='utf-8')) if args.previous else None
    try:
        result = fetch_collection(key, args.max_requests, args.detail_limit, prior)
    except ValueError as error:
        parser.exit(1, str(error) + '\n')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.out.with_suffix(args.out.suffix + '.tmp')
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(args.out)
    print(f"items={len(result['items'])}, details={len(result['details'])}, requests={result['requests']}")

if __name__ == '__main__':
    main()
