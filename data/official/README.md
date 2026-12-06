# 출처가 있는 제주 카탈로그 및 입장객 자료

수집 확인일 2026-12-04 (한국 시간). 변환기는 `scripts/normalize-jeju.py`다. 원본 CSV와 OpenStreetMap 응답 전체에는 선별하지 않은 행과 태그가 있어 저장소에 넣지 않는다.

| 파일 | 근거 | 행 |
| --- | --- | ---: |
| `jeju-tourism.json` | 제주관광공사의 [관광콘텐츠](https://www.data.go.kr/data/15041982/fileData.do), [여행장소](https://www.data.go.kr/data/15049995/fileData.do). 공공데이터포털 이용허락범위 제한 없음. 동일명·주소·좌표 형식을 확인하고 중복/불명확 장소를 제외한 선별 목록. | 58 |
| `osm-jeju.json` | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). 지리 범위, 시설 분류, 중복 제외 및 4권역 표본화로 변경한 데이터베이스. 이 파일의 데이터베이스는 ODbL 1.0으로 제공한다. | 254 |
| `jeju-admissions.json` | 제주특별자치도 [주요관광지점입장객현황](https://www.data.go.kr/data/15084198/fileData.do). 공공데이터포털 이용허락범위 제한 없음. 장소 식별이 가능한 19개 지점의 2010~2019 연도·내외국인별 값. 원본 기준일 2021-06-30. | 297 |

고유 방문자 수, 관광 성과, 현재 혼잡을 추정하는 자료가 아니다. 0의 의미를 확정할 수 없는 원본 행은 점수·차트에서 제외한다. OSM 운영시간은 해석 가능한 단순 주간 문법만 변환했다. 주소는 전체 151개, 요일별 운영시간은 78개가 채워져 있으며 입장료와 주차 여부는 확인 필요 상태다. 좌표는 원본 지점·중심점이며 출입구를 보장하지 않는다. 지역은 JEJU:ON 분류이며 행정 통계 구역과 다르다.

현재 검증 카탈로그는 위 기반 장소 312곳과 `jeju-catalog-supplement.json`의 신규 42곳을 함께 불러온다. 보강된 기존 장소 30곳과 신규 장소의 출처, 중복 검토, 반복 적재는 [관광 카탈로그 보강](../../docs/CATALOG_ENRICHMENT.md)에 정리했다.

## 재현

```sh
python scripts/normalize-jeju.py /path/15041982.csv /path/15049995.csv \
  /path/15084198.csv data/official /path/osm-overpass.json
```

Overpass 질의의 지리 바운드는 `(33.14,126.12,33.58,127.00)`이다. 검색 조건은 `nwr["tourism"~"^(attraction|museum|gallery|theme_park)$"]["name"]`, `node["amenity"~"^(cafe|restaurant)$"]["name"]`이며 관계·경로는 `out center`로 중심점을 받았다. 자동 변환 후 검증 불가능한 항목을 다른 출처의 정보로 임의 보완하지 않는다.

| 원본 | SHA-256 |
| --- | --- |
| 15041982 CSV | `75b916387a2334f3a3560dbc2f156fbb0934dd1f40efffaa62a5117b52aba856` |
| 15049995 CSV | `62415d38b70d715562c0f7d694672bcbaab3bb9c11838bc0b5142b5f06e4fc2e` |
| 15084198 CSV | `f71686d5cef852a8418b4e2e73015b9be312534de0a4f4f284c3259f4c4306a6` |
| Overpass JSON | `e0a9c7ffb66d6015d707b40da6c43c0af1c998488d7b258c4560119e63a582da` |

`jeju-transport-hubs.json`은 [관광안내소 표준자료](https://www.data.go.kr/data/15013112/standard.do)의 터미널 1층 좌표로 제주국제공항 교통 거점 1개를 추가한다. 일정 출발·도착지에 사용할 수 있으며 기존 카탈로그 장소 354개의 ID는 유지한다.
