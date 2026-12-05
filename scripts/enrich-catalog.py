"""Build a reviewable supplement from licensed public data; never reassign an existing place ID."""
import argparse
from collections import Counter, defaultdict
from datetime import date
from difflib import SequenceMatcher
import hashlib
import json
from math import asin, cos, radians, sin, sqrt
from pathlib import Path
import re
from runpy import run_path

ROOT = Path(__file__).resolve().parents[1]
normalizer = run_path(str(ROOT / 'scripts/normalize-jeju.py'))
csv_rows = normalizer['rows']
key = normalizer['key']
WEEK = normalizer['WEEK']
VISIT_JEJU = normalizer['VISIT_JEJU']
LOCATIONS = normalizer['LOCATIONS']
OFFICIAL_LICENSE = normalizer['OFFICIAL_LICENSE']
TOUR = 'https://www.data.go.kr/data/15101578/openapi.do'
MUSEUM = 'https://www.data.go.kr/data/15017323/standard.do'
MUSEUM_COLUMNS = ['시설명', '박물관미술관구분', '소재지도로명주소', '소재지지번주소', '위도', '경도',
    '운영기관전화번호', '운영기관명', '운영홈페이지', '편의시설정보', '평일관람시작시각', '평일관람종료시각',
    '공휴일관람시작시각', '공휴일관람종료시각', '휴관정보', '어른관람료', '청소년관람료', '어린이관람료',
    '관람료기타정보', '박물관미술관소개', '교통안내정보', '관리기관전화번호', '관리기관명', '데이터기준일자']
TYPE = {'12': 'landmark', '14': 'museum', '28': 'experience', '38': 'shopping', '39': 'restaurant'}
FACILITIES = {'장애인주차구역': 'accessibleParking', '장애인엘레베이터': 'accessibleElevator',
              '장애인화장실': 'accessibleToilet', '장애인화장실유효공간': 'toiletTurningSpace',
              '장애인관람석및열람석': 'accessibleSeating', '영유아돌봄시설': 'childcare',
              '안내소접근가능여부': 'infoDesk'}
# These aliases and venue-within-venue cases require checking the mapped point or ticket scope.
RELATED_MUSEUMS = {
    '휴애리': 'osm-way-375036950', '일출랜드식물원': 'jto-741', '소인국테마파크전시관': 'jto-1081',
    '돌하르방미술관': 'osm-node-368632448', '넥슨뮤지엄': 'jto-4414', '에코랜드': 'osm-node-4826762936',
    '테마공원 선녀와나무꾼': 'osm-way-372139574', '제주건강과 성 박물관': 'jto-3535',
    '러브랜드미술관': 'jto-3119', '감귤박물관': 'osm-node-368735788',
    '민속자연사박물관': 'osm-way-1513358325',
}
MUSEUM_CATEGORIES = {
    '루나폴': 'experience', '숨도 귤림성': 'landmark', '방림원': 'landmark', '여미지식물원': 'landmark',
    '한림공원': 'landmark', '훈데르트바서파크': 'mixed-venue',
}
# Public VisitJeju detail map and address cross-checked against the corresponding place-file ID.
JTO_REVIEWED = {
    '6939': ('도두동무지개해안도로', 'CNTS_200000000007625', '제주특별자치도 제주시 도두1동 1734', 33.5093109, 126.4739327, 'landmark', 'outdoor'),
    '7203': ('싱계물공원', 'CNTS_000000000020871', '제주특별자치도 제주시 한경면 신창리 1322-1', 33.343376, 126.173996, 'landmark', 'outdoor'),
    '3437': ('월령선인장군락지', 'CONT_000000000500494', '제주특별자치도 제주시 한림읍 월령리 359-4', 33.377865, 126.21586, 'landmark', 'outdoor'),
    '582': ('어영공원', 'CNTS_200000000008020', '제주특별자치도 제주시 서해안로 452 (맞은편 공원)', 33.51774, 126.4878545, 'landmark', 'outdoor'),
    '6285': ('목장카페 드르쿰다', 'CNTS_200000000009866', '제주특별자치도 서귀포시 표선면 번영로 2454', 33.4091347, 126.7701478, 'cafe', 'mixed'),
    '6236': ('서부두명품횟집거리', 'CNTS_200000000012455', '제주특별자치도 제주시 서부두길 16', 33.5176631, 126.5284004, 'landmark', 'outdoor'),
    '641': ('김경숙해바라기농장', 'CNTS_000000000018385', '제주특별자치도 제주시 번영로 854-1', 33.47736, 126.62767, 'landmark', 'outdoor'),
}
JTO_DETAIL = 'https://www.visitjeju.net/kr/detail/view?contentsid='
JTO_TYPE = [
    ('museum', r'박물관|미술관|기념관|전시관|전시실|자료관|갤러리|아트센터|문화예술회관'),
    ('shopping', r'면세점|아울렛|백화점|쇼핑몰'),
    ('market', r'전통시장|오일장|오일시장|시장$'),
    ('cafe', r'카페|커피숍|커피점'),
    ('restaurant', r'식당|음식점|횟집|해장국|국수$|냉면$|곰탕$'),
    ('experience', r'승마장|체험장|레일바이크|스쿠버|다이빙|카트장|서핑|패러글라이딩|골프장'),
    ('beach', r'해수욕장|해변$'),
    ('landmark', r'오름$|폭포$|수목원$|숲길$|공원$|산책로$|전망대$|등대$|사찰$|포구$|해안도로$|동굴$'),
]

def address_key(value):
    return key(str(value or '').replace('제주특별자치도', '').replace('제주도 ', ''))

def names(place):
    return {key(value) for title in [place['names']['ko'], *place.get('aliases', [])]
            for value in re.split(r'[;；]', title) if key(value)}

def distance(a, b):
    y1, x1, y2, x2 = map(radians, [a['lat'], a['lng'], b['lat'], b['lng']])
    return 12742000 * asin(min(1, sqrt(sin((y2 - y1) / 2) ** 2 + cos(y1) * cos(y2) * sin((x2 - x1) / 2) ** 2)))

def geo(address, lat, lng):
    try:
        lat, lng = float(lat), float(lng)
    except (ValueError, TypeError):
        return None
    if not address.startswith(('제주특별자치도 ', '제주도 ')) or not (33.08 <= lat < 34 and 126.08 <= lng <= 127.06):
        return None
    return {'address': address[:240], 'lat': lat, 'lng': lng}

def parse_clock(value):
    match = re.fullmatch(r'(\d{1,2}):([0-5]\d)', (value or '').strip())
    if match and int(match[1]) < 24:
        return f'{int(match[1]):02d}:{match[2]}'
    return None

def pair(row, a, b):
    start, end = parse_clock(row.get(a)), parse_clock(row.get(b))
    return [start, end] if start and end and start < end else None

def visitjeju_facts(row, checked):
    weekdays = pair(row, '평일오픈시간', '평일클로즈시간')
    weekend = pair(row, '주말오픈시간', '주말클로즈시간')
    rest = pair(row, '휴식시작시간', '휴식종료시간')
    hours, verified_rest = {}, False
    for day, span in zip(WEEK, [weekdays] * 5 + [weekend] * 2):
        if not span:
            continue
        if rest and span[0] < rest[0] < rest[1] < span[1]:
            hours[day] = [[span[0], rest[0]], [rest[1], span[1]]]
            verified_rest = True
        else:
            hours[day] = [span]
    flags = {field: row[column].strip().lower() == 'y' for column, field in FACILITIES.items()
             if (row.get(column) or '').strip().lower() in ('y', 'n')}
    facts = {'provider': 'visitjeju', 'source': VISIT_JEJU, 'observed': checked}
    if flags:
        facts['facilities'] = flags
    if verified_rest:
        facts['rest'] = rest
    if row.get('기타시설', '').strip():
        facts['facilityNote'] = row['기타시설'].strip()[:300]
    return hours, facts

def provider_ids(place):
    refs = place.get('catalogRefs', {})
    identifier = place.get('sourceId')
    source = place.get('source')
    return {**({'visitjeju': identifier} if identifier and source == LOCATIONS else {}), **refs}

def match(place, catalog):
    name = key(place['name'])
    addr = address_key(place['address'])
    provider, identifier = place['provider'], place['sourceId']
    references, strong, uncertain = [], [], []
    for candidate in catalog:
        candidate_names = names(candidate)
        same_name = name in candidate_names
        if provider_ids(candidate).get(provider) == identifier:
            if same_name and (distance(place, candidate) <= 300 or
                     addr == address_key(candidate.get('address'))):
                references.append(candidate)
            else:
                uncertain.append(candidate)
            continue
        candidate_name = key(candidate['names']['ko'])
        meters = distance(place, candidate)
        same_address = bool(addr and addr == address_key(candidate.get('address')))
        if same_name and (meters <= 200 or (same_address and meters <= 350)):
            strong.append(candidate)
        elif same_name or ((meters <= 200 or same_address) and
                           SequenceMatcher(None, name, candidate_name).ratio() >= .74) or (
            meters <= 3500 and min(len(name), len(candidate_name)) >= 4 and
            (name.startswith(candidate_name) or candidate_name.startswith(name))) or (
            place['category'] == 'museum' and candidate['category'] in {'museum', 'experience', 'landmark'}
            and (meters <= 75 or same_address)):
            uncertain.append(candidate)
    if len(references) == 1 and all(item['id'] == references[0]['id'] for item in strong):
        return references[0], []
    if len(strong) == 1 and not uncertain and not references:
        return strong[0], []
    return None, [item['id'] for item in references + strong + uncertain]

def new_place(place):
    category = place['category']
    result = normalizer['entry'](
      ({'visitjeju': 'jto-', 'tourapi': 'kto-', 'museum': 'museum-'}[place['provider']]) + place['sourceId'],
      place['name'], 'market' if category == 'shopping' else category, place['lat'], place['lng'],
      place['placeSource'], place['facts']['observed'], place['rights'])
    result['category'] = category
    if place.get('setting'):
        result['setting'] = place['setting']
    result['catalogRefs'] = {place['provider']: place['sourceId']}
    result['island'] = result['island'] or '추자면' in place['address']
    result.update(address=place['address'], sourceId=place['sourceId'])
    return result

def enrich(existing, place):
    patch = {}
    previous_hours = existing.get('hoursWeek', {})
    missing_hours = {}
    if not existing.get('visitInfo') and not existing.get('hours'):
        missing_hours = {day: windows for day, windows in place['hours'].items() if day not in previous_hours}
    facts = place['facts'].copy()
    if missing_hours:
        patch['hoursWeek'] = missing_hours
        if not previous_hours:
            patch['hoursSource'] = facts['source']
        facts['hoursDays'] = list(missing_hours)
    elif facts.get('rest') and not any(len(windows) > 1 and
            windows[0][1] == facts['rest'][0] and windows[1][0] == facts['rest'][1] for windows in previous_hours.values()):
        facts.pop('rest')
    if existing.get('price') is None and 'price' in place:
        patch['price'] = place['price']
    if not existing.get('address'):
        patch['address'] = place['address']
    if len(facts) > 3:
        patch['catalogFacts'] = [facts]
    if patch or not existing:
        patch['catalogRefs'] = {place['provider']: place['sourceId']}
    return patch

def jto_candidates(content, locations, checked, review):
    active = defaultdict(list)
    for row in locations:
        name = row['장소명'].strip()
        if (row.get('사용여부') or '').lower() != 'y' or not row['장소아이디'].isdigit():
            continue
        point = geo(row['도로명주소'].strip(), row['위도'], row['경도'])
        if point and name:
            active[key(name)].append((row, point))
    by_name = defaultdict(list)
    for row in content:
        if row['콘텐츠명'].strip():
            by_name[key(row['콘텐츠명'])].append(row)
    candidates = []
    for name, details in by_name.items():
        locations = active[name]
        if len(details) != 1 or len(locations) != 1:
            review.append({'provider': 'visitjeju', 'name': details[0]['콘텐츠명'], 'reason': 'ambiguous-source' if locations else 'no-linked-location',
                           'sourceIds': [row['장소아이디'] for row, _ in locations]})
            continue
        loc, point = locations[0]
        title = loc['장소명'].strip()
        if len(title) > 100:
            continue
        category = next((kind for kind, pattern in JTO_TYPE if re.search(pattern, title)), None)
        hours, facts = visitjeju_facts(details[0], checked)
        candidate = {**point, 'provider': 'visitjeju', 'sourceId': loc['장소아이디'], 'name': title, 'category': category,
                     'hours': hours, 'facts': facts, 'placeSource': LOCATIONS, 'rights': OFFICIAL_LICENSE}
        reviewed = JTO_REVIEWED.get(candidate['sourceId'])
        if reviewed:
            expected_name, detail_id, address, lat, lng, category, setting = reviewed
            if key(title) == key(expected_name) and distance(candidate, {'lat': lat, 'lng': lng}) <= 450:
                candidate.update(address=address, lat=lat, lng=lng, category=category, setting=setting,
                                 placeSource=JTO_DETAIL + detail_id, reviewed=True)
        candidates.append(candidate)
    return candidates

def tour_candidates(path, review):
    batch = json.loads(path.read_text(encoding='utf-8'))
    checked = batch['observed']
    date.fromisoformat(checked)
    fields = {
      '12': ('usetime', 'restdate', 'admissionfee'),
      '14': ('usetimeculture', 'restdateculture', 'usefee'),
      '28': ('usetimeleports', 'restdateleports', 'usefeeleports'),
      '38': ('opentime', 'restdateshopping', None),
      '39': ('opentimefood', 'restdatefood', None),
    }
    for row in batch['items']:
        title, identifier, kind = (str(row.get(k) or '').strip() for k in ('title', 'contentid', 'contenttypeid'))
        point = geo(str(row.get('addr1') or '').strip(), row.get('mapy'), row.get('mapx'))
        if not identifier.isdigit() or kind not in TYPE or not 2 <= len(title) <= 100 or not point:
            review.append({'provider': 'tourapi', 'name': title, 'sourceIds': [identifier], 'reason': 'invalid-location'})
            continue
        detail = batch['details'].get(identifier, {})
        facts = {'provider': 'tourapi', 'source': TOUR, 'observed': date.fromisoformat(detail.get('observed', checked)).isoformat()}
        for field, key_name in zip(('openingNotice', 'closureNotice', 'admissionNotice'), fields[kind]):
            value = re.sub(r'<[^>]+>', ' ', str(detail.get(key_name) or '')).strip()[:300]
            if value and value not in ('-', '정보없음', '문의', '별도 문의'):
                facts[field] = value
        yield {**point, 'provider': 'tourapi', 'sourceId': identifier, 'name': title, 'category': TYPE[kind],
               'hours': {}, 'facts': facts, 'placeSource': TOUR, 'rights': '한국관광공사 TourAPI 공공데이터 이용조건, 출처 표시'}

def museum_candidates(path, review):
    for row in csv_rows(path):
        title = row['시설명'].strip()
        address = row['소재지도로명주소'].strip() or row['소재지지번주소'].strip()
        point = geo(address, row['위도'], row['경도'])
        observed = row['데이터기준일자'].strip()
        if not address.startswith('제주'):
            continue
        if re.search(r'(?:[/·(]|\s)(?:휴관|폐관|휴업)(?:중|\)|$)', title) or re.search(r'전면휴관|잠정휴관|무기한|폐관|장기휴관', row['휴관정보']):
            review.append({'provider': 'museum', 'name': title, 'reason': 'closure-status-review'})
            continue
        if not point or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', observed) or not 2 <= len(title) <= 100:
            review.append({'provider': 'museum', 'name': title, 'reason': 'invalid-location-or-date'})
            continue
        identifier = normalizer['fragment'](key(title) + ':' + address_key(address))
        related = RELATED_MUSEUMS.get(title)
        if related:
            review.append({'provider': 'museum', 'name': title, 'sourceIds': [identifier],
                           'reason': 'possible-duplicate', 'existingIds': [related]})
            continue
        facts = {'provider': 'museum', 'source': MUSEUM, 'observed': observed}
        weekday = pair(row, '평일관람시작시각', '평일관람종료시각')
        holiday = pair(row, '공휴일관람시작시각', '공휴일관람종료시각')
        hours = {day: [weekday] for day in WEEK[:5]} if weekday else {}
        if holiday:
            facts['holidayHours'] = holiday
        closure = row['휴관정보'].strip()
        if closure and closure not in ('-', '문의', '정보없음'):
            facts['closureNotice'] = closure[:300]
            days = dict(zip('월화수목금토일', WEEK))
            for token in re.split(r'[+,/]', closure):
                token = token.strip()
                if re.fullmatch(r'(?:매주\s*)?주말(?:\s*휴관|\s*휴무)?', token):
                    hours['Sa'] = hours['Su'] = []
                result = re.fullmatch(r'(?:매주\s*)?([월화수목금토일])(?:요일)?(?:\s*휴관|\s*휴무)?', token)
                if result:
                    hours[days[result[1]]] = []
        price = row['어른관람료'].strip().replace(',', '')
        fee = {}
        if price.isdigit() and int(price) <= 1_000_000:
            fee['price'] = int(price)
            facts['adultPrice'] = int(price)
        category = MUSEUM_CATEGORIES.get(title, 'museum')
        if category == 'mixed-venue':
            category = 'experience'
        yield {**point, **fee, 'provider': 'museum', 'sourceId': identifier, 'name': title, 'category': category,
               'setting': 'mixed' if title in MUSEUM_CATEGORIES else 'indoor',
               'hours': hours, 'facts': facts, 'placeSource': MUSEUM, 'rights': '공공데이터포털 제주특별자치도 표준 자료, 출처 표시'}

def build(content_file, location_file, checked, tour_file=None, museum_file=None, previous=None):
    official = ROOT / 'data/official'
    baseline = [item for filename in ('jeju-tourism.json', 'osm-jeju.json')
                for item in json.loads((official / filename).read_text(encoding='utf-8'))]
    catalog = {item['id']: item.copy() for item in baseline}
    patches, additions, review = {}, {}, []
    prior_additions = {row['id']: row for row in (previous or {}).get('additions', [])}
    catalog.update(prior_additions)
    checked_existing = set()
    rows = jto_candidates(csv_rows(content_file), csv_rows(location_file), checked, review)
    if museum_file:
        rows.extend(museum_candidates(museum_file, review))
    if tour_file:
        rows.extend(tour_candidates(tour_file, review))
    for place in rows:
        same, uncertain = match(place, catalog.values())
        identifier = place['sourceId']
        if same:
            place_id = same['id']
            checked_existing.add(place_id)
            if place_id in additions:
                target = additions[place_id]
            elif place_id in prior_additions:
                target = additions.setdefault(place_id, {**same, 'catalogFacts': list(same.get('catalogFacts', []))})
            else:
                target = patches.setdefault(place_id, {'id': place_id, 'name': same['names']['ko']})
        elif uncertain or not place['category'] or (place['provider'] == 'visitjeju' and not place.get('reviewed')):
            review.append({'provider': place['provider'], 'name': place['name'], 'sourceIds': [identifier],
                           'existingIds': uncertain, 'reason': 'possible-duplicate' if uncertain else 'new-visitjeju-needs-location-review' if place['provider'] == 'visitjeju' else 'unconfirmed-category'})
            continue
        else:
            same = new_place(place)
            place_id = same['id']
            target = additions[place_id] = same.copy()
        delta = enrich(same, place)
        if not delta:
            continue
        for field in ('hoursWeek', 'catalogRefs'):
            if field in delta:
                target[field] = {**target.get(field, {}), **delta.pop(field)}
        if 'catalogFacts' in delta:
            facts = {fact['provider']: fact for fact in target.get('catalogFacts', [])}
            facts.update({fact['provider']: fact for fact in delta.pop('catalogFacts')})
            target['catalogFacts'] = list(facts.values())
        target.update(delta)
        merged = {**same, **target}
        for field in ('hoursWeek', 'catalogRefs'):
            if field in target:
                merged[field] = {**same.get(field, {}), **target[field]}
        catalog[place_id] = merged
    for identifier, previous_place in prior_additions.items():
        if identifier not in additions:
            additions[identifier] = previous_place
            review.append({'provider': next(iter(previous_place['catalogRefs'])), 'name': previous_place['names']['ko'],
                           'existingIds': [identifier], 'reason': 'previously-imported-not-confirmed-in-refresh'})
    output = {'checked': checked, 'contentSha256': hashlib.sha256(content_file.read_bytes()).hexdigest(),
              'locationsSha256': hashlib.sha256(location_file.read_bytes()).hexdigest(),
              'patches': [row for row in patches.values() if len(row) > 2], 'additions': list(additions.values())}
    if museum_file:
        output['museumSha256'] = hashlib.sha256(museum_file.read_bytes()).hexdigest()
    if tour_file:
        output['tourSha256'] = hashlib.sha256(tour_file.read_bytes()).hexdigest()
    review.sort(key=lambda item: (item['reason'], item.get('name', '')))
    enriched = {row['id'] for row in output['patches']}
    checks = [{'id': row['id'], 'name': row['names']['ko'], 'state': 'enriched' if row['id'] in enriched else
              'matched-without-new-fields' if row['id'] in checked_existing else 'no-confirmed-match'} for row in baseline]
    return output, {'baseline': len(baseline), 'matchedExisting': len(checked_existing & {row['id'] for row in baseline}),
                    'enrichedExisting': len(enriched), 'new': len(additions), 'review': review,
                    'reviewReasons': dict(Counter(row['reason'] for row in review)), 'existingPlaces': checks}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('content', type=Path)
    parser.add_argument('locations', type=Path)
    parser.add_argument('--checked', type=date.fromisoformat, required=True, help='Official dataset reference date YYYY-MM-DD')
    parser.add_argument('--tour', type=Path)
    parser.add_argument('--museum', type=Path, help='Official nationwide museum standard CSV, or equivalent official published table export.')
    parser.add_argument('--previous', type=Path, help='Last reviewed supplement, used to preserve published place IDs.')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--review', type=Path, required=True)
    parser.add_argument('--compact-review', action='store_true', help='Exclude source rows with no location from the review list; keep their counts.')
    args = parser.parse_args()
    previous = json.loads(args.previous.read_text(encoding='utf-8')) if args.previous else None
    result, review = build(args.content, args.locations, args.checked.isoformat(), args.tour, args.museum, previous)
    if args.compact_review:
        review['review'] = [row for row in review['review'] if row['reason'] != 'no-linked-location']
    for path, value in [(args.out, result), (args.review, review)]:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({key: len(value) if isinstance(value, list) else value for key, value in review.items()}))

if __name__ == '__main__':
    main()
