# 데이터 출처와 이용 조건

검토일 2026-12-04 (KST). 예제 장소 46곳은 편집용 분류와 근사 좌표를 가진 시연 카탈로그다. 운영시간·비용·체류시간·후기·환경 트리거는 예시 또는 추정이다. 시연 비용이 0으로 되어 있어도 현장 무료 여부는 공식 안내에서 확인해야 한다. 가격이 없는 경우에는 확인 필요로 유지한다. 아래 웹 페이지의 이용조건과 API 문서를 확인했으며 가입·신청·유료 호출을 하지 않았다.

| 출처 | 확인 범위와 상태 |
| --- | --- |
| [제주관광빅데이터플랫폼 데이터맵](https://data.ijto.or.kr/bigdata/sub01.do), [자료실](https://data.ijto.or.kr/prog/rpstr/bigdata/sub04_01/list.do) | 공식 웹 조회·보고서 목록 확인. Cloud 직접 HTTP는 403이었고 검색 도구에서 읽었다. 내부 데이터맵 요청을 공개 API로 간주하지 않는다. 관측 기간·단위·재배포 조건이 있는 집계 파일 확보가 필요하다. |
| [비짓제주](https://www.visitjeju.net), [관광정보 OPEN API](https://www.visitjeju.net/kr/visitJejuApi) | API 키 담당자 승인과 이용 가이드 준수 필요. 이용 조건 확인 및 키 확보 후 관광지 스키마 매핑과 호출 검증. 앱의 참고 링크는 별도 조회로 제공한다. |
| [한국관광 데이터랩](https://datalab.visitkorea.or.kr) | 이동통신 방문, 신용카드 지출, 검색 지표를 각각 확인. 데이터 정의·분모가 다르므로 합산하지 않는다. |
| [공공데이터포털](https://www.data.go.kr), [관광콘텐츠 15041982](https://www.data.go.kr/data/15041982/fileData.do) | CSV, 포털에 무료·이용 제한 없음으로 기재. 평일·주말 운영시간과 접근성 항목 확인. API 키 및 운영 데이터 미연동. |
| [여행장소 15049995](https://www.data.go.kr/data/15049995/fileData.do) | CSV, 포털에 무료·이용 제한 없음으로 기재. 사용자 수기 장소, ID·이름·주소·WGS84·기준일로 구성. 상세 페이지의 다운로드 UI 확인. 개인 주소 여부와 관광지 적합성을 검토해야 하므로 대량 다운로드/수록하지 않았다. |
| [국문 관광정보 15101578](https://www.data.go.kr/data/15101578/openapi.do) | 국문 관광정보 JSON/XML 개발 문서 확인. 사용자 승인된 서비스 키 필요. 이미지별 공공누리 유형 및 별도 피사체 권리 확인 필요. |
| [카카오 지도 개요](https://developers.kakao.com/docs/ko/kakaomap/common), [Web SDK](https://apis.map.kakao.com/web/guide/) | 웹용 JavaScript 키와 도메인 등록 필요. SDK 미연동 상태에서는 별도 타일 없는 개념도를 표시한다. |
| [카카오모빌리티 시작](https://developers.kakaomobility.com/guide/navi-api/start), [다중 경유지](https://developers.kakaomobility.com/guide/navi-api/waypoints) | REST 키, 사용 권한, 앱 한도와 계약 확인 필요. 단일 자동차 구간 전용 어댑터 구현. 응답의 거리 m, 시간 s, 경로 좌표 변환. 경유지·보행·대중교통 API는 확인 후 확장할 영역이다. 앱에서 실제 호출 검증하지 않았다. |
| [기상청 단기예보](https://www.data.go.kr/data/15084084/openapi.do) | 공공누리 1유형·일부 제3자 권리 조건 확인. 초단기실황 어댑터는 승인된 서버 키와 KMA 격자 입력을 받는다. 발표 시각, 관측 시각, 캐시 시각을 구분한다. 미래 예보는 별도 어댑터 필요. 실제 키 호출 미실행. |
| [비짓제주 AI 여행플래너](https://visitjeju.net/aiplanner), [여행공유](https://www.visitjeju.net/share/), [트리플](https://triple.guide) | 여행공유 페이지 확인. AI 플래너는 본문을 확인하지 못했고 Cloud에서 오류 페이지로 리디렉션됐다. 트리플은 검색 도구에서 NOL로 이동했으며 직접 요청은 403이었다. 화면·텍스트·동선을 복제하지 않았다. |

## 필드별 출처

- 비짓제주에서 확인한 계절 분류는 섭지코지 [봄](https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500343), 협재 [여름](https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500697), 산굼부리 [가을](https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500283), 카멜리아힐 [겨울](https://www.visitjeju.net/kr/themtour/view?contentsid=CNTS_300000000015296)에 표시한다. 개화나 해수욕장 운영의 현재 상태를 보장하는 데이터가 아니다.
- 권역은 여행 동선용 분류다. 제주시 중심·북쪽과 한라산 어리목은 북부, 애월·한림·한경과 오설록 인근은 서부, 성산·구좌와 동쪽 조천 일부는 동부, 서귀포 중심·중문과 주요 남해안은 남부다. 출처 행정구역과는 별개다. 우도는 섬으로 별도 표시하며 개념도 구간은 연결 정보가 없으면 시간 미확인이다.
- 좌표·영업시간 등 공개 레코드를 공식 자료에서 취득하면 원본 ID, 출처 URL, 기준일을 기록한다. 정규화된 장소는 `verified`로 import할 수 있다. 시연 카탈로그에 자동 포함되지 않는다.
- 공식 통계에는 단위·해상도·정의·기준기간이 필요하다. 대시보드의 공식 집계는 입력된 공인 통계 자료만 조회한다. 개인정보 원자료는 수집하지 않는다.

## 사진

실제 제주 풍경을 파일로 저장하고 WebP로 축소했다. 카드 및 히어로에서 표시 영역에 맞춰 잘라 보인다. 라이선스와 저작자 표시를 소스 페이지에도 연결했다.

| 사진 | 저작자와 라이선스 |
| --- | --- |
| [Seongsan Ilchulbong from the air](https://commons.wikimedia.org/wiki/File:Seongsan_Ilchulbong_from_the_air.jpg) | Korea.net / Korean Culture and Information Service · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |
| [Hyeopjae](https://commons.wikimedia.org/wiki/File:Hyeopjae.jpg) | Lcarrion88 · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Jeongbang](https://commons.wikimedia.org/wiki/File:Jeongbang.jpg) | Lcarrion88 · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Jeju Hallasan](https://commons.wikimedia.org/wiki/File:Jeju_Hallasan.jpg) | Olga Lipunova · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [Eorimok Trail at dusk](https://commons.wikimedia.org/wiki/File:Wooden_staircase_steps_in_the_forest_of_Hallasan_Park_Eorimok_Trail_at_dusk_on_Jeju_Island_in_South_Korea.jpg) | Basile Morin · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

## 2차 적재 결과

[검증 카탈로그·라이선스·원본 해시](../data/official/README.md)를 확인할 수 있다. 공공데이터포털 자료의 58개 장소와 출처 ID가 있는 OSM 254개 장소를 받았다. 좌표, 공개 주소와 요일별 시간이 있는 경우만 해당 값이 노출된다. 기존 라이선스가 확인된 현장 사진은 해당 장소명이 일치하는 경우에만 재사용했다. 그 외에는 지역별 카드 이미지 및 장소용 플레이스홀더를 사용한다.

- 공식 과거 자료는 [제주특별자치도 주요 관광지점 입장객](https://www.data.go.kr/data/15084198/fileData.do)의 297개 연도·관광지점·방문객 구분 집계다. 2025년 KOSIS 입장객 자료를 별도 시계열로 적재하며, 추천 보조 점수는 같은 연도의 내국인 자료를 로그 정규화하여 계산한다. [2025년 출처 및 대조 범위](../data/official/README.md#2025년-제주-관광지점-입장객) 입도·체류인구·이동통신·소비와 혼합하지 않는다.
- [제주관광공사 월별 입도 확정치](https://data.ijto.or.kr/prog/rpstr/bigdata/sub04_01/view.do?regSn=476)의 공개 메타데이터에서 월별 XLSX·공공누리 제1유형을 확인했다. 이 실행 환경에서는 공식 원본 호스트 요청이 403이어서 정규화하지 않았다. [관광 데이터랩](https://datalab.visitkorea.or.kr/)에서 이동통신 방문·카드 지출·검색량의 범주와 정의를 확인했으며 재배포 가능한 원본을 확보하지 못했다.
- [월별 내국인 CSV](https://www.data.go.kr/data/3083546/fileData.do)는 공개 원본을 확보했다. 행의 월 표시와 동일한 자료 기준일의 관계가 문서로 확인되지 않아 2차 집계에서 제외했다. [지구·업종별 카드 집계](https://www.data.go.kr/data/15094890/openapi.do)와 [관광지별 내국인 유입자수](https://www.data.go.kr/data/15074264/openapi.do)는 API 활용 승인 후 시험 대상이다.

## 카탈로그 보강

기존 검증 장소 312곳을 유지하면서 30곳을 보강하고 42곳을 추가했다. 갱신 범위와 TourAPI·비짓제주 OPEN API 확인 내역은 [관광 카탈로그 보강](CATALOG_ENRICHMENT.md)에 정리했다.

## 기상청 단기예보

기존 5km 격자 단기예보는 재설계와 새 일정에서 재사용한다. 승인된 키를 사용하는 실제 호출과 네 가지 시험 조건을 구분했다. [단기예보 연동 상태](FORECAST_PLANNING.md)

- 제주특별자치도 버스정보시스템의 [공식 경로 검색](https://bus.jeju.go.kr/)과 [시간표](https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule)를 대중교통 일정에 연결한다. JEJU:ON 일정의 추정 이동 시간은 버스정보시스템의 시간표에서 가져온 값이 아니다. [대중교통 표시 및 ODsay 검증](FREE_TRANSIT.md)

### 일정 이동 기준으로 사용하는 교통시설

제주국제공항 국내외 터미널 인근은 공항 안내센터 좌표(공항로 2)를 사용한다. 제주항 연안(임항로 111)과 국제(임항로 191), 제주시외버스터미널(서광로 174)은 전국관광안내소표준데이터의 시설 내·입구 좌표로 구분한다. [공공데이터포털](https://www.data.go.kr/data/15013112/standard.do) · [공항 위치정보](https://www.data.go.kr/data/15002851/fileData.do) · [JDC 항만터미널](https://www.jdcdutyfree.com/mall/customer/harborguide.do)

서귀포버스터미널 명칭은 제주버스정보의 표기, 주소 일주동로 9217은 기관 안내 자료를 참고했다. 좌표는 OpenStreetMap의 터미널 노드에서 가져왔으며 ODbL 1.0이 적용된다. 이 지점들은 일정의 이동 기준이며 체크인·승선·셔틀 시간은 별도로 확인해야 한다. [제주버스정보](https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule?viewtype=4) · [철도산업정보센터](https://www.kric.go.kr/jsp/board/portal/sub05/res/themeEssayDetail.jsp?board_seq=3288) · [OSM 좌표](https://www.openstreetmap.org/node/368736808) · [ODbL](https://www.openstreetmap.org/copyright)

## TourAPI 입장료 샘플 검증

[한국관광공사 국문 관광정보 서비스 GW](https://www.data.go.kr/data/15101578/openapi.do)에서 활용 신청 후 발급된 일반 인증키(Decoding)를 실행 환경의 `TOUR_API_KEY`에 설정한다. 명령은 배포 브랜치에 병합하기 전에도 작업 브랜치를 받아 Node.js 24에서 실행할 수 있다.

```sh
npm ci
npm run --silent check:tourapi-fees -- --out tourapi-fees-utf8.json
npm run --silent check:tourapi-fees -- osm-way-290489123 osm-way-375190745
```

샘플에는 유료·무료·가격 충돌·누락 후보 6곳이 들어 있다. 최대 20개 ID를 지정할 수 있다. 한 장소에 최대 세 번 호출하며 위치 기반 목록이 불완전하면 중단한다. 스크립트는 저장소의 검증 데이터를 메모리 SQLite에서 대조한다. 운영 DB 파일과 서비스 설정은 사용하지 않는다. Node에서 UTF-8 결과 파일을 직접 저장한다. 같은 이름의 기존 파일이 있으면 새 파일명을 지정한다. 출력된 JSON에는 장소 ID, 콘텐츠 ID(매칭 시), 비교 결과, 확인일, 요금 원문에서 추출한 안내가 포함된다.

| 비교 상태 | 의미 |
|---|---|
| `candidate` | 기존 금액이 비었고 API에서 일반 성인 개인 요금 또는 명시적 무료 확인 |
| `unchanged` | 기본요금이 기존 값과 일치 |
| `conflict` | 단일 기본요금과 기존 값이 다름 |
| `needsReview` | 조건부 기본요금, 일반 요금 내 서로 다른 값 또는 해석 불가 |
| `noFee` | 찾은 장소에 요금 항목이 비어 있음 |
| `unmatched` / `ambiguous` | 500m 안에서 이름이 일치하는 관광지 콘텐츠가 없거나 하나로 좁혀지지 않음 |

일치 여부와 충돌 목록을 실제 호출로 확인한 뒤 정기 수집과 반영 정책을 결정한다. 이 단계에서는 사이트 데이터에 적용할 금액을 쓰지 않는다. 콘솔 출력에는 인증키나 호출 URL을 포함하지 않는다.

## 공개 데이터 출처 화면

출처 표는 카카오 지도·주소 검색·도로 조회와 기상청 예보의 활성화 설정을 공개 런타임 응답으로 표시한다. 카카오 도로의 추정 구간과 일정 단위 예보 적용 여부를 구분한다. 카탈로그에 일부 반영한 CSV, TourAPI 요금 표본 대조, 참고 링크와 미연동 API를 별도로 표시한다. 일별·월별 입도 집계의 마지막 기준일과 갱신 상태는 공개 입도 통계 API를 사용한다.

### 비짓제주 관광정보 Open API

[제주관광공사 비짓제주 Open API](https://www.visitjeju.net/kr/visitJejuApi)에서 이메일 인증을 완료하고 사용기관과 이용 목적을 입력해 신청한다. 운영 서버 환경변수 `VISIT_JEJU_API_KEY`에는 승인된 키를 등록한다. 공식 활용가이드의 `SearchList`를 HTTPS로 호출하며, 승인되지 않은 키로 실제 콘텐츠를 읽지는 않는다.

공식 상세 URL로 대조한 콘텐츠 ID가 있는 검증 장소만 조회한다. 장소 상세의 공식 정보 조회 버튼으로 명칭, 주소, 소개, 출처를 확인할 수 있다. 조회 실패 시 기존 장소 정보를 제공한다. API 응답을 기존 위치, 운영시간, 요금에 덮어쓰거나 별도로 저장하지 않으며 사진은 가져오지 않는다. 키가 없는 확인 요청은 공식 호스트의 웹 방화벽 안내로 응답했다. 승인 키를 등록한 뒤 운영에서 실제 JSON 성공과 콘텐츠 ID 일치를 확인해야 한다.

2026-12-14에 운영 서버의 새 일정 생성으로 2026-12-15 야외 방문 두 곳의 기상청 예보가 확인됐다. 일정 응답에 예보 발표 및 대상 시각이 포함됐으며, 테스트에는 계정 저장과 분석 동의를 사용하지 않았다.

### 장소 상세의 TourAPI 입장료 비교

공공데이터포털에서 국문 관광정보 서비스 GW 활용 승인을 받은 일반 인증키(Decoding)를 Railway 운영 서버의 `TOUR_API_KEY`에 등록한다. 키 값은 서버에서만 사용한다. 검증 장소 상세에서 **TourAPI 요금 조회**를 눌렀을 때 위치 기반 목록과 상세 응답을 조회한다. 기존 이름과 반경 500m 이내 좌표가 한 콘텐츠와 일치하고, 명확한 성인 일반 요금이 있는 경우에만 비교 금액을 표시한다. 중복, 미응답, 불명확한 금액과 두 출처의 요금 차이를 별도로 표시한다. 결과는 기존 장소 요금과 일정 예상 비용에 자동 반영하지 않는다.

기존 표본에서 천제연폭포와 헬로키티아일랜드의 성인 일반 요금을 운영기관 안내와 대조했다. 김택화미술관은 표준자료와 TourAPI의 성인 입장료가 달라 기관의 현재 일반 관람료 확인 전까지 자동 변경하지 않는다.
