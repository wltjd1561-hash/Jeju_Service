# 제주 입도 관광객 자료

## 공식 출처와 수집 범위

| 홈 표기 | 제공처와 검증 범위 |
| --- | --- |
| 일별 제주 입도 관광객 · 잠정치 | 제주관광공사 제주관광빅데이터플랫폼의 일별 자료. 원자료 제주특별자치도관광협회, 공공누리 제1유형. 공개 표에서 2026-12-04 총 32,632명(내국인 27,777명, 외국인 4,855명)을 확인했다. [일별 관광객 CSV 페이지](https://data.ijto.or.kr/prog/dataPick/bigdata/sub02/view.do?regSn=18) |
| 월별 제주 입도 관광객 추이 · 확정치 | 별도 공식 월별 확정 자료. 공개 표의 2025-12~2026-09 10개월을 확인했다. 공식 페이지가 안내하는 확정치 공개 시차는 통상 약 두 달이다. [월별 CSV 페이지](https://data.ijto.or.kr/prog/dataPick/bigdata/sub02/view.do?regSn=17) · [월별 확정치 원문](https://data.ijto.or.kr/prog/rpstr/bigdata/sub04_01/view.do?regSn=476) |

두 출처의 표와 CSV 다운로드 안내를 확인했다. 실행 환경에서 공식 페이지에 직접 HTTP 요청을 보냈을 때 403이 발생했으며, 별도로 문서화된 제공자 API 또는 자동 다운로드가 허용된 파일 주소와 이용 조건을 확인하지 못했다. 따라서 자동 조회와 스케줄러는 설정하지 않았고, 첨부된 공식 CSV의 가져오기는 별도 테스트 DB에서 확인했다. 처음 표시하는 수치는 해당 공식 공개 표에서 확인해 옮겼으며 홈에 그 사실과 확인일이 표시된다. 출처의 월별 잠정치와 확정치 차이를 반영해 월별 그래프에는 일별 수치의 합계를 사용하지 않는다. 과거 주요 관광지 입장객 시계열과도 별도로 저장한다.

## 공식 CSV 반영

1. 위 일별/월별 출처 페이지의 **CSV 다운로드**에서 파일을 받는다. 월별은 CSV 페이지의 확정 시계열을 선택한다. 확정치 원문 자료실의 XLSX는 참고 자료다.
2. 아래 첫 명령으로 파일을 검사한다. UTF-8(BOM 포함), CP949 계열, 한국어 공식 표 헤더와 쉼표 구분 숫자를 지원한다. 일별은 `기준일자`, 월별은 `기준연월`과 내국인·외국인·전체 열이 필요하다. 다른 버전의 헤더나 파일 형식은 원본과 대조한다.
3. 결과의 최신 기준일과 합계를 공식 표와 대조하고 두 번째 명령을 실행한다. 월별 파일은 `daily`를 `monthly`로 바꿔 별도로 반영한다.

```bash
npm run import:arrivals -- daily ./official-daily.csv
npm run import:arrivals -- daily ./official-daily.csv --apply
```

## Railway 웹 Console과 Files 패널

배포 승인 후 이 기능이 들어간 기존 운영 서비스에서 실행한다. 기존 볼륨과 DB 경로를 유지한다.

1. Railway 프로젝트의 **Production → 기존 JEJU:ON 서비스 → Console**에서 아래 명령으로 가져오기 전용 폴더를 만든다. 운영 DB 파일이 조회되는지 확인한다.

   ```sh
   cd /app
   sh scripts/container-entrypoint.sh test -r /var/lib/jeju-on/jeju.sqlite
   sh scripts/container-entrypoint.sh mkdir -p /var/lib/jeju-on/imports
   ```

2. 운영 볼륨의 **Files** 패널에서 `imports` 폴더를 열고 두 CSV를 `daily.csv`, `monthly.csv`로 올린다. 볼륨 패널이 상대 경로를 보여 주면 `/imports`를 선택한다. PC에서 이름을 바꾼 다음 올리면 Console에서 인용 부호 없이 실행할 수 있다. 폴더에서 기존 DB 파일을 그대로 유지한다.
3. 같은 **Console**에서 파일을 미리 검사한다. 이 첨부본의 기대 결과는 일별 31행·최신 2026-12-04, 월별 16행·최신 2026-09다. 더 최근 파일은 실제 공식 표와 대조한다.

   ```sh
   cd /app
   sh scripts/container-entrypoint.sh npm run import:arrivals -- daily /var/lib/jeju-on/imports/daily.csv
   sh scripts/container-entrypoint.sh npm run import:arrivals -- monthly /var/lib/jeju-on/imports/monthly.csv
   ```

4. 두 미리 검사가 성공하면 적용한다. 운영 서버 재시작 없이 다음 홈 요청부터 새 값이 표시된다.

   ```sh
   sh scripts/container-entrypoint.sh npm run import:arrivals -- daily /var/lib/jeju-on/imports/daily.csv --apply
   sh scripts/container-entrypoint.sh npm run import:arrivals -- monthly /var/lib/jeju-on/imports/monthly.csv --apply
   ```

5. 홈을 새로고침하고 `GET /api/tourism/arrivals`의 `daily.rows[0]`, `monthly.rows`, 각 `method: "csv"`를 확인한다. 적용 전 최신 기준일보다 오래된 파일만 올라오면 이전 데이터는 보존하고 갱신 실패로 표시한다.

다운로드가 실패해 파일을 받지 못했다면 같은 서비스에서 다음 명령으로 상태를 기록할 수 있다.

```bash
sh scripts/container-entrypoint.sh npm run import:arrivals -- daily --failed
```

실패한 적용 시도는 마지막 검증값과 확인일을 덮어쓰지 않는다. 공식 표의 최신 일자가 한국 시간으로 전날보다 오래됐으면 새 집계 대기로 표시한다. 월별은 3개월보다 오래된 기준월을 대기로 표시한다. 월별 그래프는 확보한 확정 월을 모두 날짜순으로 표시하며 자료가 없는 월은 추가하지 않는다. 공개 응답은 `GET /api/tourism/arrivals`에서 확인할 수 있다.

## 첨부 CSV 검증

운영 DB와 분리한 SQLite에서 두 파일을 실제로 가져왔다. 누락·중복이 없는 일별 31일(2026-11-04~2026-12-04)과 월별 16개월(2025-06~2026-09)을 저장했다. 두 파일의 최신 세 값(내국인·외국인·합계)은 공식 공개 표와 대조해 일치했다. 일별 2026-12-04는 27,777명·4,855명·32,632명, 월별 2026-09는 869,953명·253,386명·1,123,339명이다. 두 파일은 운영 서버에 업로드하거나 반영하지 않았다.
