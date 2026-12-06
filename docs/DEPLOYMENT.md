# 기존 HTTPS 서버에 배포

발표용 서비스는 보유 서버 없이 [Railway 무료 플랜](RAILWAY.md)으로 배포한다. 아래는 독립 HTTPS 호스트를 사용하는 경우의 참고 절차다. 앱과 API를 한 Node 프로세스로 서빙하고, TLS 리버스 프록시의 같은 호스트명 뒤에 연결한다. SQLite는 서버의 전용 영속 디렉터리에 저장한다. 브라우저와 API가 동일 출처라 교차 사이트 세션 쿠키 설정이 필요 없으며, 여러 PC·스마트폰이 동일 DB를 사용한다.

## 호스팅 비교

| 선택지 | 적합성 | 비용과 검토 |
| --- | --- | --- |
| 기존 HTTPS 서버 | 이미 운영 중인 Node.js 24 또는 Docker, TLS 프록시, 영속 디스크가 있을 때 적용 가능 | 현재 보유 서버 없음 |
| GitHub Pages | 정적 SPA 전용. 외부 HTTPS API, 영속 DB, 세션 도메인 설정 필요 | 지원되는 공개 저장소에서 정적 호스팅 가능. 기존 배포 파일은 수동 실행 |
| Vercel | Functions 런타임의 파일은 영속 DB로 사용하기 어려움. 관리형 Postgres로 이전하는 경우 검토 | 플랜·DB 조건 별도 검토 |
| Render | Node 웹 서비스 + 영속 디스크 1개에 해당 구조 수용 | 무료 웹 서비스 디스크 미지원. Starter $7/월, 디스크 $0.25/GB/월부터 |
| Railway | 발표용으로 선택. 기본 HTTPS 주소에 웹 서비스 1개와 영속 볼륨 연결 | 무료 플랜 월 $5 사용량, 0.5GB 볼륨, 유휴 시 일시 중지. Hobby 월 $5부터 |

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Vercel Functions](https://vercel.com/docs/functions/runtimes) · [Render 요금](https://render.com/pricing) · [Render 영속 디스크](https://render.com/docs/disks) · [Railway 요금](https://docs.railway.com/pricing/plans) · [Railway 볼륨](https://docs.railway.com/volumes)

## 설정과 실행

- `APP_MODE=production`, `APP_ORIGIN=https://<승인된 도메인>`, `APP_DB=/var/lib/jeju-on/jeju.sqlite`, `PORT=3000`을 사용한다. `APP_ORIGIN`에 경로 또는 후행 슬래시를 붙이지 않는다.
- 운영 회원가입은 이메일과 12~128자 비밀번호를 사용한다. 이메일은 대소문자 구분 없이 계정당 한 번 등록되며, 가입 요청은 IP별 1분에 10회로 제한한다. 관리자는 별도로 초기화하며 최소 16자 비밀번호를 사용한다. 이메일 소유 확인과 자동 비밀번호 재설정은 미연동 상태다.
- Demo DB와 운영 DB는 접속되지 않는 별도 디렉터리를 사용한다. 운영 시작 과정은 기존 demo DB를 거부하며 demo 계정·게시물·장소를 시드하지 않는다. 승인된 장소·공식 통계는 동일한 검증 적재 절차로 준비한다.
- 프로세스에는 DB, WAL, SHM이 있는 디렉터리와 백업 대상에만 쓰기 권한을 준다. 운영 연결은 Node 서비스 1개와 영속 디스크 1개가 기본이다. 이전하거나 수평 확장할 때는 관리형 Postgres에 대한 마이그레이션을 검증한다.

### Docker

```sh
docker build -t jeju-on:phase2 .
docker volume create jeju-on-db
docker run -d --name jeju-on --restart unless-stopped \
  --env-file /secure/path/jeju-on.env \
  -p 127.0.0.1:3000:3000 \
  --mount type=volume,source=jeju-on-db,target=/var/lib/jeju-on \
  jeju-on:phase2
```

도커 없이 Node 24를 사용할 경우 프로젝트에서 `npm ci --include=dev && npm run build`를 실행하고, 기존 서비스 관리자의 비밀 환경 파일과 작업 폴더로 `npm start`를 관리한다. 신규 외부 서비스 가입은 이 절차에 필요하지 않다.

### HTTPS 프록시

기존 인증서를 유지한다. 실제 프록시가 정확히 한 단계라면 `TRUST_PROXY_HOPS=1`이다. Node 포트는 공개 인터넷에 직접 노출하지 않고 프록시에서만 접근할 수 있게 한다. 아래는 기존 TLS 서버 블록 안에 적용할 Nginx 예시다.

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-Host $host;
}
```

공개 베타는 전체 HTTPS 호스트를 사용한다. 운영에서 세션은 Secure·HttpOnly·SameSite, Origin 허용 목록 및 CSRF 헤더가 적용된다. 링크 토큰은 해시로 저장하며 공유 경로 접근 로그를 마스킹한다. 공식 API는 HTTPS 요청만 서버에서 보낸다. HTTPS 리버스 프록시로 로그인, 데이터 저장, 서버 재기동 후 세션·데이터 복원, PC와 스마트폰 외부 접속을 각각 점검한다.

### 운영 관리자 및 API 키

- 운영 호스트 비밀 환경에서만 `APP_ADMIN_EMAIL`과 `APP_ADMIN_PASSWORD`를 전달해 `npm run auth:admin`을 실행한다. CLI는 기존 계정을 승격하지 않는다. 실행 후 초기 비밀번호 환경변수는 제거하고 사용자와 별도로 전달한다.
- [카카오 Developers 지도 Web 가이드](https://apis.map.kakao.com/web/guide/)에서 앱을 생성하고 **플랫폼 키 → JavaScript 키 → JavaScript SDK 도메인**에 실제 프런트 주소를 등록한다. 제한된 공개 키를 `KAKAO_MAP_JS_KEY`에 넣고 서버를 재시작한다.
- [카카오모빌리티 자동차 길찾기](https://developers.kakaomobility.com/guide/navi-api/directions) 사용 권한·쿼터를 확인하고 REST 키를 서버 변수 `KAKAO_MOBILITY_REST_API_KEY`에 설정한다. 검증 카탈로그를 사용하는 로그인 회원의 자동차 일정만 실제 도로 구간을 조회한다. 지도 SDK만 연결한 경우에는 지도 위 위치를 볼 수 있고 도로 거리는 추정으로 유지한다.
- [ODsay 제주 버스 구간](ODSAY_TRANSIT.md)은 서버 변수 `ODSAY_SERVER_API_KEY`와 등록된 고정 발신 IPv4를 사용한다. 검증 장소의 로그인 대중교통 일정에서 조회 가능한 구간의 버스 경로를 제공한다. 제주 공식 시간표 링크는 상세와 추정 구간에 모두 제공한다.
- [기상청 단기예보 API](https://www.data.go.kr/data/15084084/openapi.do) 활용 신청 후 발급받은 **디코딩된** 키를 서버 변수 `KMA_SERVICE_KEY`에 설정한다. 일정 재설계 화면의 기상청 단기예보 모드는 첫 미완료 야외 일정의 격자와 시간대에서 72시간 범위의 강수·풍속을 확인한다. 예보 발표·대상 시각, 출처, 강수와 풍속을 비교 화면에 표시한다. 키가 없거나 예보가 없으면 기존 DB 일정을 유지한다. 새 일정에서도 검증 장소와 방문 시간대에 확보된 예보로 대안을 제안한다. [예보 검증 및 갱신 기준](FORECAST_PLANNING.md)

저장소에는 쿠키·REST 키·사용자 DB를 업로드하지 않는다. 배포용 환경 파일은 읽기 범위를 최소화하고 DB는 SQLite 온라인 백업 또는 서비스 정지 후 볼륨 단위 백업을 사용한다. 실제 외부 검증에는 서버 호스트명·도메인·접속 수단 및 운영 권한이 필요하다.
