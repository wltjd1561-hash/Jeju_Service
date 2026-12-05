"""Prepare the Jeju rows from the public data portal's published museum preview."""
import argparse
import csv
from html import unescape
import re
from pathlib import Path
from runpy import run_path

columns = run_path(str(Path(__file__).with_name('enrich-catalog.py')))['MUSEUM_COLUMNS']
retained = [name for name in columns if name in {
    '시설명', '박물관미술관구분', '소재지도로명주소', '소재지지번주소', '위도', '경도',
    '평일관람시작시각', '평일관람종료시각', '공휴일관람시작시각', '공휴일관람종료시각',
    '휴관정보', '어른관람료', '데이터기준일자',
}]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('csv', type=Path)
    args = parser.parse_args()
    data = args.html.read_text(encoding='utf-8')
    rows = []
    for body in re.findall(r'<tbody[^>]*>(.*?)</tbody>', data, re.S | re.I):
        for row in re.findall(r'<tr[^>]*>(.*?)</tr>', body, re.S | re.I):
            if '제주특별자치도' not in row:
                continue
            values = [unescape(re.sub(r'<[^>]*>', ' ', field)).strip()
                      for field in re.findall(r'<td[^>]*>(.*?)</td>', row, re.S | re.I)]
            if len(values) == len(columns) and values[2].startswith('제주특별자치도 '):
                rows.append(dict(zip(columns, values)))
    if not rows:
        parser.error('No matching published Jeju rows; verify the table and its columns.')
    with args.csv.open('w', encoding='utf-8', newline='') as out:
        writer = csv.DictWriter(out, fieldnames=retained, extrasaction='ignore')
        writer.writeheader()
        writer.writerows(rows)
    print(f'{len(rows)} Jeju rows')

if __name__ == '__main__':
    main()
