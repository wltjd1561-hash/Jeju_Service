"""Normalize official CSV and OpenStreetMap exports. Raw files remain outside Git."""
import argparse
import collections
import csv
import hashlib
import json
from pathlib import Path
import re
import unicodedata

CATALOG_DATE = '2026-03-03'
ADMISSIONS_DATE = '2021-06-30'
VISIT_JEJU = 'https://www.data.go.kr/data/15041982/fileData.do'
LOCATIONS = 'https://www.data.go.kr/data/15049995/fileData.do'
ADMISSIONS = 'https://www.data.go.kr/data/15084198/fileData.do'
ODBL = 'https://www.openstreetmap.org/copyright'
OFFICIAL_LICENSE = '공공데이터포털 이용허락범위 제한 없음'
WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
# These exact catalog/location matches were reviewed individually. Coordinates retain their source.
CURATED = {
    '보롬왓': 'landmark', '백약이오름': 'landmark', '본태박물관': 'museum', '캔디원': 'experience',
    '황우지해안 열두굴': 'landmark', '아침미소목장': 'experience', '김녕항': 'landmark',
    '이중섭거리': 'landmark', '한울랜드': 'museum', '대포포구': 'landmark', '법환포구': 'landmark',
    '일출랜드': 'experience', '제주목관아': 'museum', '월평포구': 'landmark', '용눈이오름': 'landmark',
    '수월봉': 'landmark', '중문관광단지': 'landmark', '초콜릿랜드': 'experience',
    '알프스승마장포니': 'experience', '박물관은 살아있다': 'museum', '제주러브랜드': 'museum',
    '액트몬 제주점': 'experience', '제주향교': 'landmark', '우도등대': 'landmark',
    '넥슨컴퓨터박물관': 'museum', '사려니숲길': 'landmark', '성읍민속마을': 'landmark',
    '이니스프리제주하우스': 'cafe', '건강과성박물관': 'museum', '우도박물관': 'museum',
    '저지 예술인 마을': 'landmark', '검은오름': 'landmark', '새별오름': 'landmark',
    '쇠소깍해변': 'beach', '신비의도로': 'landmark', '포도뮤지엄': 'museum',
    '제주레일바이크': 'experience', '애월해안도로': 'landmark', '무민랜드': 'museum',
    '백록담': 'landmark', '종달리해안도로': 'landmark', '소인국테마파크': 'experience',
    '관음사': 'landmark', '가파도': 'landmark', '제주곶자왈도립공원': 'landmark',
    '대평포구': 'landmark', '북촌포구': 'landmark', '애월한담해안산책로': 'landmark',
    '판포포구': 'landmark', '김녕해안도로': 'landmark', '다이나믹메이즈': 'experience',
    '제주레포츠랜드': 'experience', '헬로키티아일랜드': 'experience', '서귀포치유의숲': 'landmark',
    '신화워터파크': 'experience', '제주아트센터': 'museum', '노형수퍼마켙': 'museum',
    'M1971 요트투어': 'experience',
}
TAG = {
    'landmark': ['nature'], 'beach': ['nature', 'beach'], 'museum': ['culture', 'indoor'],
    'market': ['culture', 'food'], 'cafe': ['cafe'], 'restaurant': ['food'], 'experience': ['activity'],
}
VISIT = {'landmark': 50, 'beach': 45, 'museum': 65, 'market': 50, 'cafe': 45, 'restaurant': 55, 'experience': 80}
QUOTAS = {'landmark': 62, 'beach': 18, 'museum': 50, 'market': 8, 'cafe': 52, 'restaurant': 60, 'experience': 34}

def rows(path):
    contents = path.read_bytes()
    try:
        text = contents.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = contents.decode('cp949')
    return list(csv.DictReader(text.splitlines()))

def key(value):
    return re.sub(r'[^0-9a-z가-힣一-龯ぁ-んァ-ン]', '', unicodedata.normalize('NFKC', value).lower())

def fragment(value):
    return hashlib.sha256(value.encode()).hexdigest()[:15]

def coordinate(lat, lng):
    return 33.1 < lat < 33.57 and 126.11 < lng < 127.01

def region(lat, lng):
    if lng >= 126.70:
        return 'east'
    if lng <= 126.36:
        return 'west'
    return 'north' if lat >= 33.385 else 'south'

def offshore(lat, lng, name):
    return ('우도' in name or '가파도' in name or '마라도' in name
            or (126.936 <= lng and 33.475 <= lat)
            or (lng < 126.303 and lat < 33.187)
            or (lng < 126.246 and 33.399 <= lat <= 33.421 and lng > 126.218))

def interval(a, b):
    time = r'(?:[01]\d|2[0-3]):[0-5]\d'
    if re.fullmatch(time, a or '') and re.fullmatch(time, b or '') and a < b:
        return [a, b]
    return None

def government_hours(row):
    weekday = interval(row['평일오픈시간'], row['평일클로즈시간'])
    weekend = interval(row['주말오픈시간'], row['주말클로즈시간'])
    pause = interval(row['휴식시작시간'], row['휴식종료시간'])
    result = {}
    for i, day in enumerate(WEEK):
        span = weekday if i < 5 else weekend
        if span:
            if pause and span[0] < pause[0] < pause[1] < span[1]:
                result[day] = [[span[0], pause[0]], [pause[1], span[1]]]
            else:
                result[day] = [span]
    return result

def osm_hours(value):
    # Parse only the simple grammar we can faithfully interpret.
    if not value:
        return {}
    if value == '24/7':
        return {day: [['00:00', '23:59']] for day in WEEK}
    output = {}
    for rule in value.split(';'):
        match = re.fullmatch(r'(?:(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))? )?(off|\d\d:\d\d-\d\d:\d\d(?:,\d\d:\d\d-\d\d:\d\d)*)', rule.strip())
        if not match:
            return {}
        first, last, times = match.groups()
        start, end = WEEK.index(first) if first else 0, WEEK.index(last or first) if first else 6
        days = WEEK[start:end+1] if start <= end else WEEK[start:] + WEEK[:end+1]
        periods = [] if times == 'off' else [interval(*s.split('-')) for s in times.split(',')]
        if any(span is None for span in periods):
            return {}
        for day in days:
            output[day] = periods
    return output

def entry(id, name, category, lat, lng, source, updated, license):
    return {
        'id': id, 'names': {'ko': name, 'en': '', 'ja': ''}, 'region': region(lat, lng),
        'tags': TAG[category], 'category': category, 'lat': lat, 'lng': lng,
        'setting': 'outdoor' if category == 'beach' else 'indoor' if category in ('museum', 'cafe', 'restaurant') else 'unknown',
        'minutes': VISIT[category], 'price': None, 'hours': None,
        'island': offshore(lat, lng, name), 'hidden': False, 'source': source,
        'state': 'verified', 'updated': updated, 'rights': license,
    }

def group(rows, column):
    output = collections.defaultdict(list)
    for row in rows:
        output[key(row[column])].append(row)
    return output

def curated(content, locations):
    targets = group([row for row in locations if row['사용여부'].lower() == 'y' and row['도로명주소'].startswith('제주특별자치도')], '장소명')
    grouped = group(content, '콘텐츠명')
    output = []
    for name, cat in CURATED.items():
        codes = targets[key(name)]
        details = grouped[key(name)]
        if len(codes) != 1 or len(details) != 1:
            continue
        loc, detail = codes[0], details[0]
        try:
            lat, lng = float(loc['위도']), float(loc['경도'])
        except (ValueError, TypeError):
            continue
        if not coordinate(lat, lng):
            continue
        doc = entry('jto-' + loc['장소아이디'], name, cat, lat, lng, LOCATIONS, CATALOG_DATE, OFFICIAL_LICENSE)
        doc.update(sourceId=loc['장소아이디'], address=loc['도로명주소'], hoursWeek=government_hours(detail), hoursSource=VISIT_JEJU)
        if detail['안내소접근가능여부'].lower() == 'y':
            doc['infoDeskAccessible'] = True
        if cat == 'landmark':
            doc['setting'] = 'outdoor'
        if any(x in name for x in ('민속마을', '향교', '거리', '관음사')):
            doc['tags'] = ['culture']
        output.append(doc)
    return output

def osm_category(tags):
    if tags.get('natural') == 'beach':
        return 'beach'
    if tags.get('amenity') in ('cafe', 'restaurant'):
        return tags['amenity']
    if tags.get('amenity') == 'marketplace':
        return 'market'
    if tags.get('tourism') in ('museum', 'gallery'):
        return 'museum'
    if tags.get('tourism') == 'theme_park':
        return 'experience'
    if tags.get('tourism') == 'attraction':
        return 'landmark'
    return None

def read_osm(sources, official):
    all_places = collections.defaultdict(list)
    for filename in sources:
        query = json.loads(filename.read_text())
        updated = query['osm3s']['timestamp_osm_base'][:10]
        for record in query['elements']:
            tags = record.get('tags', {})
            category = osm_category(tags)
            name = (tags.get('name:ko') or tags.get('name') or '').strip()
            center = record.get('center', record)
            if (not category or not 2 <= len(name) <= 100 or not re.search(r'[가-힣]', name)
                or any(k.startswith(('disused:', 'abandoned:', 'proposed:')) for k in tags)
                or tags.get('access') in ('private', 'no', 'customers') or not coordinate(center['lat'], center['lon'])):
                continue
            lat, lng = center['lat'], center['lon']
            osm_id = str(record['id'])
            doc = entry('osm-' + record['type'] + '-' + osm_id, name, category, lat, lng,
                'https://www.openstreetmap.org/' + record['type'] + '/' + osm_id, updated, 'ODbL 1.0')
            doc['names'].update(en=tags.get('name:en', '')[:120], ja=tags.get('name:ja', '')[:120])
            alias_fields = ('alt_name:ko', 'alt_name:en', 'alt_name:ja', 'alt_name', 'name:ja_kana', 'name:ja-Hira', 'name:ja-Latn', 'name:ko-Latn')
            aliases = list(dict.fromkeys(value.strip()[:120] for field in alias_fields for value in tags.get(field, '').split(';')))
            aliases = [value for value in aliases if value and value not in doc['names'].values()]
            if aliases:
                doc['aliases'] = aliases[:16]
            doc['sourceId'] = record['type'] + '-' + osm_id
            doc['hoursWeek'] = osm_hours(tags.get('opening_hours'))
            # The record describes June hydrangeas, not a year-round road attraction.
            if doc['id'] == 'osm-node-4826763640' and re.match(r'^6월\s+수국', name):
                doc['activityMonths'] = [6]
            if tags.get('addr:street') and tags.get('addr:housenumber'):
                doc['address'] = (tags['addr:street'] + ' ' + tags['addr:housenumber'])[:240]
            if tags.get('wheelchair') in ('yes', 'no'):
                doc['accessible'] = tags['wheelchair'] == 'yes'
            if tags.get('fee') == 'no' and category in ('beach', 'museum', 'landmark', 'experience'):
                doc['price'] = 0
            if tags.get('historic'):
                doc['tags'] = sorted(set(doc['tags'] + ['culture']))
            if tags.get('natural') in ('peak', 'beach') or tags.get('leisure') in ('park', 'garden'):
                doc['setting'] = 'outdoor'
            if tags.get('indoor') == 'yes':
                doc['setting'] = 'indoor'
            # Prefer descriptions with stable corroborating fields.
            quality = sum(bool(tags.get(field)) for field in ('website', 'wikidata', 'opening_hours', 'addr:street', 'name:en'))
            all_places[category].append((quality, doc))
    covered = {key(item['names']['ko']) for item in official}
    seen_coords = set()
    output = []
    for cat, items in all_places.items():
        areas = collections.defaultdict(list)
        sampled = 0
        for quality, doc in sorted(items, key=lambda pair: (-pair[0], pair[1]['id'])):
            areas[doc['region']].append((quality, doc))
        while sampled < QUOTAS[cat] and any(areas.values()):
            for area in sorted(areas):
                if sampled >= QUOTAS[cat] or not areas[area]:
                    continue
                _, doc = areas[area].pop(0)
                name_key = key(doc['names']['ko'])
                location = (round(doc['lat'], 4), round(doc['lng'], 4), cat)
                if name_key in covered or location in seen_coords:
                    continue
                covered.add(name_key)
                seen_coords.add(location)
                output.append(doc)
                sampled += 1
    return output

ALIASES = {
    '목관아지': '제주목관아', '제주목관아지': '제주목관아', '도립미술관': '제주도립미술관',
    '성산일출봉(유료)': '성산일출봉', '제주김녕미로공원': '김녕미로공원',
}

def admission_stats(raw, places):
    places_by_name = {key(place['names']['ko']): place for place in places}
    data = []
    for row in raw:
        name = row['관광지']
        place = places_by_name.get(key(ALIASES.get(name, name)))
        if not place:
            continue
        audience = {'내국인': 'domestic', '외국인': 'international'}.get(row['내/외국인구분'])
        if not audience:
            continue
        for year in range(2010, 2020):
            value = row[f'{year}년'].strip().replace(',', '')
            if not value.isdigit() or int(value) == 0:
                continue
            data.append({
                'id': 'adm-' + fragment(f'{place["id"]}:{audience}:{year}'), 'source': ADMISSIONS,
                'agency': '제주특별자치도', 'metric': 'siteAdmissions',
                'unit': '명', 'definition': '발표 자료에 수록된 관광지점의 연간 입장객 수. 도 전체 순방문객 또는 현재 혼잡도가 아님.',
                'start': f'{year}-01-01', 'end': f'{year}-12-31', 'region': place['region'],
                'value': int(value), 'license': OFFICIAL_LICENSE, 'observed': row['데이터기준일자'],
                'placeId': place['id'], 'audience': audience, 'series': 'jeju-admissions-2010-2019',
            })
    return data

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('content', type=Path)
    ap.add_argument('locations', type=Path)
    ap.add_argument('admissions', type=Path)
    ap.add_argument('output', type=Path)
    ap.add_argument('osm', type=Path, nargs='+')
    args = ap.parse_args()
    official = curated(rows(args.content), rows(args.locations))
    osm = read_osm(args.osm, official)
    stats = admission_stats(rows(args.admissions), official + osm)
    args.output.mkdir(parents=True, exist_ok=True)
    for file, data in [('jeju-tourism.json', official), ('osm-jeju.json', osm), ('jeju-admissions.json', stats)]:
        # One object per line keeps future updates reviewable in Git.
        (args.output / file).write_text('[\n' + ',\n'.join(json.dumps(item, ensure_ascii=False, sort_keys=True) for item in data) + '\n]\n')
    print(len(official), len(osm), len(stats), collections.Counter(p['category'] for p in official + osm))

if __name__ == '__main__':
    main()
