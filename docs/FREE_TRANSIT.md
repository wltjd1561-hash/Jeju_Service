# 무료 Railway용 대중교통 안내

대중교통 일정 편집기와 동행 링크·커뮤니티 상세에서 [제주버스정보 공식 경로 검색](https://bus.jeju.go.kr/)과 [노선별 시간표](https://bus.jeju.go.kr/publicTrafficInformation/generalBusSchedule)를 새 탭에 연다. 경로 검색 링크는 공식 홈의 `경로검색` 입력란으로 연결한다. 이용자가 공식 사이트에서 출발지와 도착지를 입력한다. 링크에는 이용자의 장소, 일정 ID, 공유 토큰을 전달하지 않는다. [제주버스정보 이용안내](https://bus.jeju.go.kr/introduction/homepageUseGuide)

일정에 표시되는 대중교통 이동 시간은 직선거리, 시속 22km, 여유 15분을 적용한 기존 계획용 추정값이다. 조회하지 않은 구간별 시간과 합계에 `추정`을 표시하고, 시간을 계산할 수 없는 구간은 `확인 필요`로 표시한다. 공개 스냅샷에는 공개된 장소 사이의 추정치만 표시한다. Railway 변수와 DB 마이그레이션이 필요 없다.

## ODsay Web 제주공항 → 동문시장 단건 확인

Chromium에서 고정 좌표로 ODsay `searchPubTransPathT`에 직접 GET을 보냈다. 발신 `Origin`과 `Referer`가 로컬 페이지와 일치했고 응답은 `HTTP 200`, `Access-Control-Allow-Origin: *`였다. 키를 비워 둔 요청의 API 본문은 `500 / ApiKeyAuthFailed`, `path` 0건이었다. 유효한 Web 키로 받은 실제 버스 상세는 미검증 상태다. 브라우저에 325번·테스트 정류장·도보·환승·예상 시간을 표시하는 동작은 모의 응답으로만 검증했다. [ODsay 경로 검색 API](https://lab.odsay.com/guide/releaseReference) · [ODsay Web 인증 안내](https://lab.odsay.com/community/boardView?seq=674)

ODsay Web은 브라우저의 `Referer`와 등록된 URI로 인증한다. Windows에서 썼던 서버 키의 발신 IP 인증과 별도다. 이 호출 방식에는 Railway 고정 발신 IP가 필요 없다. [ODsay 등록 및 개발 가이드](https://lab.odsay.com/guide/guide?platform=web) · [로컬 Web URI 등록 안내](https://lab.odsay.com/community/boardView?seq=716)

1. ODsay LAB에서 기존 애플리케이션의 `Web / URI` 플랫폼을 설정한다. 로컬 URI에 `http://localhost:3138`을 등록한다. 등록 UI에서 호스트와 포트만 받으면 `localhost:3138`을 사용한다. 계정에서 `Basic` 이용 가능 기간과 잔여 호출 한도를 확인한다. [ODsay 이용 안내](https://lab.odsay.com/doc/totalPolicy)
2. Windows PowerShell에서 이 브랜치의 저장소 폴더로 이동해 `node scripts/check-odsay-web.mjs`를 실행한다.
3. 브라우저에서 `http://localhost:3138`을 연다. Web 키를 로컬 페이지의 입력칸에만 붙여넣고 `조회`를 누른다. 키와 원본 요청 URL은 공유하지 않는다.
4. `HTTP 200 / verified_response`와 버스 번호, 승하차 정류장, 도보, 환승, 예상 시간이 나타나는지 확인한다. 웹 화면에 결과가 나오면 운영 적용 전에 실제 공개 도메인의 Web URI 등록, CSP 연결 허용 및 요청의 `Referer` 정책을 따로 검증한다.

## 운영 주소로 인증 확인

운영 `cde631d` 페이지에서 브라우저 직접 호출은 `connect-src`에 차단됐다. 응답의 기본 `Referrer-Policy`는 `no-referrer`다. 같은 운영 HTTPS 주소의 출처를 사용하는 독립 Chromium 점검 페이지는 실제 운영 서버에 게시하지 않고 로컬 브라우저에서만 제공한다. ODsay에는 브라우저가 운영 `Origin`과 `Referer`를 직접 보낸다. 키 없는 대조 요청은 두 헤더가 예상과 일치했고 실제 ODsay 응답은 HTTP 200, API 오류 코드 500이었다.

Windows PowerShell에서 저장소의 검토 브랜치를 받은 뒤 다음을 실행한다. 의존성과 Chromium을 이미 설치했다면 앞의 두 줄은 생략할 수 있다.

```powershell
npm ci
npx playwright install chromium
node scripts/check-odsay-web.mjs --production-origin
```

열린 점검용 Chromium에 URI가 등록된 Web 키를 직접 입력한다. 출력에는 요청 URL과 키가 표시되지 않는다. Codex Cloud에서는 개인 보관함의 Web 키를 `ODSAY_WEB_API_KEY`로 연결하면 같은 명령이 헤드리스로 단건을 제출한다. `--no-key`는 키를 보내지 않는 대조 시험이다.
