# 제주 버스 경로 연동 사전 검증

## Railway 발신 IP와 ODsay 인증

ODsay LAB **내 애플리케이션 → 서버 플랫폼**은 서버 요청의 공인 IPv4를 등록된 IP와 대조한다. 서버 플랫폼의 IP 등록 한도는 문서 기준 5개다. [ODsay 플랫폼 안내](https://lab.odsay.com/guide/guide) · [ODsay 서버 인증 답변](https://lab.odsay.com/community/boardView?seq=716)

Railway는 **Pro**에서만 서비스의 발신 IPv4를 고정한다. 현재 콘솔의 요금제와 발신 IP 할당은 공개 사이트에서 확인할 수 없었다. 기존 Free/Hobby가 그대로라면 고정 발신 IP 조건을 충족할 수 없다. 콘솔에서 **Billing**의 플랜과 기존 서비스 **Settings → Networking → Static Outbound IPs** 상태를 읽어 확인한다. Pro에서 활성화하면 문서 기준 발신 트래픽이 3개 주소에 분산되므로, 해당 서비스에 할당된 모든 IPv4를 등록해야 한다. 설정 뒤 서비스 재배포가 필요하며 리전 변경 시 주소가 바뀐다. [Railway 고정 발신 IP](https://docs.railway.com/networking/static-outbound-ips) · [Railway 요금](https://docs.railway.com/pricing/understanding-your-bill)

공개 도메인의 DNS 주소는 수신용이다. Console에서 한 번 관측한 일반 발신 IP도 고정 주소를 보장하지 않는다. Railway 운영 플랜 변경 없이 우선 확인하려면 ODsay에 이미 등록한 공인 IPv4의 PC 또는 테스트 서버에서 검증 명령을 실행할 수 있다. 운영 적용 여부는 이 검증과 배포 비용 확인 뒤 결정한다.

## 요청과 결과

`searchPubTransPathT`에서 도시 내 버스 경로를 요청한다. 경도는 X, 위도는 Y다. 공항 출발 좌표는 터미널 1층 제주종합관광안내센터의 공개 좌표를 썼다. 나머지 좌표는 JEJU:ON 검증 카탈로그를 사용했다. [ODsay 길찾기 문서](https://lab.odsay.com/guide/releaseReference) · [관광안내소 표준데이터](https://www.data.go.kr/data/15013112/standard.do)

| 구간 | 서버 키 없이 받은 실제 API 응답 | 제주버스정보 참고 |
| --- | --- | --- |
| 제주국제공항 → 동문시장 | HTTP 200 · 본문 `ApiKeyAuthFailed` · 경로 없음 | [325번 제주국제공항 → 동문로터리 방면](https://bus.jeju.go.kr/mobile/schedule/detailSchedule?scheduleId=2511) |
| 성산일출봉 → 섭지코지 | HTTP 200 · 본문 `ApiKeyAuthFailed` · 경로 없음 | [295번 성산리·섭지코지 경유](https://bus.jeju.go.kr/mobile/schedule/detailSchedule?scheduleId=2166) · [295번 변경 공지](https://bus.jeju.go.kr/notice/detail?noticeId=591) |

이후 사용자는 등록된 Windows IPv4에서 승인된 서버 키로 두 구간 모두 HTTP 200 및 `verified_response`를 확인했다. 시간표는 운영기관의 노선 확인 자료다. 관광지까지의 실제 도보 접근·환승·대기 시간은 해당 날짜와 시간의 경로 확인을 거친다. [제주버스정보 공식 시간표](https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule)

## ODsay 공개 길찾기 화면 결과

공개 지도에서 장소 이름을 직접 검색해 두 구간의 최적 경로를 확인했다. 공개 지도에서 선택한 지점의 조회 결과이며, 위 좌표로 호출한 인증된 서버 응답과는 검증 범위가 다르다. 예상 시간은 조회 결과이며 실제 운행 시간표는 제주버스정보에서 확인한다. [ODsay 공개 길찾기](https://map.odsay.com/route)

| 구간 | 버스 | 승차 → 하차 | 도보 | 환승 | 예상 소요 |
| --- | --- | --- | ---: | ---: | ---: |
| 제주국제공항 → 동문시장 | 325 | 제주국제공항3(용담·시청) → 동문로터리·동문시장 | 3분 | 0회 | 20분 |
| 성산일출봉 → 섭지코지 | 295 | 성산리입구 → 섭지코지 | 42분 | 0회 | 58분 |

## 같은 두 구간 다시 검증

ODsay에 등록된 IPv4에서 승인된 서버 키를 해당 셸의 `ODSAY_SERVER_API_KEY`에 설정하고, 저장소 루트에서 실행한다. 키를 GitHub, 프런트 빌드 또는 채팅에 넣지 않는다.

```sh
node scripts/check-odsay.mjs
```

Node 24의 프록시를 써야 하는 접근 승인 환경에서는 `node --use-env-proxy --use-system-ca scripts/check-odsay.mjs`로 실행한다. 검증 명령은 총 예상 분, 도보 거리·분, 버스 번호·승하차 정류장과 환승 횟수를 출력한다. 인증 실패, 네트워크 오류, 경로 없음은 실패 상태로 보고하며 URL 및 응답 원문은 출력하지 않는다.

## 일정에서 확인

- 로그인하고 **AI 여행 설계**의 장소 데이터를 **검증**, 이동 수단을 **대중교통**으로 선택한다. 직접 일정 편집에서는 검증 장소와 함께 대중교통을 선택한다. 상세에서 제주국제공항을 출발지로 설정할 수 있다. 운영 볼륨에 적용하는 경우 기존 장소 ID에 손대지 않고 [터미널 1층 관광안내소](https://www.data.go.kr/data/15013112/standard.do)를 기준으로 교통 거점 1개를 추가한다.
- **버스 경로 상세**를 열면 총 예상 시간, 도보 시간, 환승 횟수, 노선 번호, 순서대로 정렬된 도보·승하차 정보를 확인할 수 있다. 출발지부터 첫 장소, 방문 사이, 마지막 장소부터 도착지까지 같은 방식으로 표시한다. [제주버스정보 공식 시간표](https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule)
- 서버 키 미설정, 인증 실패, 경로 없음, 호출 실패는 구간별 직선거리 기반 시간에 **추정**을 표시한다. 같은 날 다른 구간이 조회되면 그 상세는 유지한다. ODsay 결과도 예상 이동 시간이므로 실제 운행이나 해당 시간의 정류장 출발 여부는 공식 시간표에서 확인한다. 도보나 버스의 지도 좌표는 이 기능에서 제공하는 상세 데이터에 포함되지 않는다.
- 버스 경로는 실제 서버가 2~12개 검증 장소 ID를 확인한 뒤 공개 장소의 좌표만 ODsay에 전달한다. 브라우저로 서버 키를 반환하지 않는다. 서울 등 다른 지역이나 섬 간 배편, 도보 전용 경로는 이 제주 버스 상세 범위에 포함하지 않는다.

키가 연결된 Windows PowerShell 7에서 실행할 때는 저장소 루트에서 아래 명령을 사용한다. 안내상 키가 이미 설정된 셸에서는 첫 줄을 건너뛸 수 있다.

```powershell
$env:ODSAY_SERVER_API_KEY = Read-Host "ODsay 서버 키" -MaskInput
npm run dev
```

브라우저에서 `http://localhost:3000`을 열고 로컬 시연 계정으로 로그인한다. 시연 계정 인증은 로컬 테스트용이고, 검증 카탈로그 모드의 버스 조회에는 설정한 ODsay 서버가 사용된다. 로컬 검증은 두 구간의 노선·도보·환승과 세 번째 구간의 추정 표시를 ODsay 응답 형식의 모의 응답으로 시험했다. Railway의 허용 IP에서 인증되는지는 운영 전 별도 확인 대상이다.
