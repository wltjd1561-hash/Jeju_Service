# 제주 입도 관광객 자료

## 공식 출처와 수집 범위

| 홈 표기 | 제공처와 검증 범위 |
| --- | --- |
| 일별 제주 입도 관광객 · 잠정치 | 제주관광공사 제주관광빅데이터플랫폼의 일별 자료. 원자료 제주특별자치도관광협회, 공공누리 제1유형. 공개 표에서 2026-12-04 총 32,632명(내국인 27,777명, 외국인 4,855명)을 확인했다. [일별 관광객 CSV 페이지](https://data.ijto.or.kr/prog/dataPick/bigdata/sub02/view.do?regSn=18) |
| 월별 제주 입도 관광객 추이 · 확정치 | 별도 공식 월별 확정 자료. 공개 표의 2025-12~2026-09 10개월을 확인했다. 공식 페이지가 안내하는 확정치 공개 시차는 통상 약 두 달이다. [월별 CSV 페이지](https://data.ijto.or.kr/prog/dataPick/bigdata/sub02/view.do?regSn=17) · [월별 확정치 원문](https://data.ijto.or.kr/prog/rpstr/bigdata/sub04_01/view.do?regSn=476) |

두 출처의 표와 CSV 다운로드 안내를 확인했다. 실행 환경에서 공식 페이지에 직접 HTTP 요청을 보냈을 때 403이 발생했으며, 별도로 문서화된 제공자 API 또는 자동 다운로드가 허용된 파일 주소와 이용 조건을 확인하지 못했다. 따라서 자동 조회와 스케줄러는 설정하지 않았고, 파일 생성 자체의 실제 검증에는 내려받은 공식 CSV가 필요하다. 처음 표시하는 수치는 해당 공식 공개 표에서 확인해 옮겼으며 홈에 그 사실과 확인일이 표시된다. 출처의 월별 잠정치와 확정치 차이를 반영해 월별 그래프에는 일별 수치의 합계를 사용하지 않는다. 과거 주요 관광지 입장객 시계열과도 별도로 저장한다.

## 공식 CSV 반영

1. 위 일별/월별 출처 페이지의 **CSV 다운로드**에서 파일을 받는다. 월별은 CSV 페이지의 확정 시계열을 선택한다. 확정치 원문 자료실의 XLSX는 참고 자료다.
2. 아래 첫 명령으로 파일을 검사한다. UTF-8(BOM 포함), CP949 계열, 한국어 공식 표 헤더와 쉼표 구분 숫자를 지원한다. 일별은 `기준일자`, 월별은 `기준연월`과 내국인·외국인·전체 열이 필요하다. 다른 버전의 헤더나 파일 형식은 원본과 대조한다.
3. 결과의 최신 기준일과 합계를 공식 표와 대조하고 두 번째 명령을 실행한다. 월별 파일은 `daily`를 `monthly`로 바꿔 별도로 반영한다.

```bash
npm run import:arrivals -- daily ./official-daily.csv
npm run import:arrivals -- daily ./official-daily.csv --apply
```

Railway 반영 시 이 변경이 배포된 기존 서비스에 공식 CSV를 전송하고, 같은 서비스의 셸에서 실행한다. 예시는 이미 등록된 Railway SSH 키를 사용한다.

```bash
scp ./official-daily.csv jeju-service-domain@ssh.railway.com:/tmp/jeju-arrivals-daily.csv
ssh jeju-service-domain@ssh.railway.com
cd /app
sh scripts/container-entrypoint.sh npm run import:arrivals -- daily /tmp/jeju-arrivals-daily.csv
sh scripts/container-entrypoint.sh npm run import:arrivals -- daily /tmp/jeju-arrivals-daily.csv --apply
```

`jeju-service-domain`은 실제 Railway 도메인으로 바꾸고 파일 이름은 다운로드한 자료에 맞춘다. 기존 영속 SQLite 볼륨에 통계 표를 추가하며 기존 계정·일정·커뮤니티 표를 변경하지 않는다. 앱 재시작 없이 다음 홈 요청에 반영된다. [Railway SSH·SCP](https://docs.railway.com/cli/ssh)

다운로드가 실패해 파일을 받지 못했다면 같은 서비스에서 다음 명령으로 상태를 기록할 수 있다.

```bash
sh scripts/container-entrypoint.sh npm run import:arrivals -- daily --failed
```

실패한 적용 시도는 마지막 검증값과 확인일을 덮어쓰지 않는다. 공식 표의 최신 일자가 한국 시간으로 전날보다 오래됐으면 새 집계 대기로 표시한다. 월별은 3개월보다 오래된 기준월을 대기로 표시한다. 월별 그래프는 최근에 확보한 확정치 최대 12개월을 표시한다. 공개 응답은 `GET /api/tourism/arrivals`에서 확인할 수 있다.
