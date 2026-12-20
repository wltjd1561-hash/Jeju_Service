# JEJU:ON

제주의 관광지를 탐색하고, 맞춤 여행 일정을 만들고, 동선을 공유하는 HRA 기업실무 프로젝트입니다.

## 로컬에서 실행

Node.js 24와 npm이 필요합니다. 외부 서비스 계정이나 API 키 없이 전체 시연 흐름을 실행할 수 있습니다.

```sh
npm ci
npm run dev
# http://localhost:3000
```

첫 실행에서 `.runtime/demo.sqlite`에 마이그레이션과 시드를 적용합니다. 이후 다시 시작해도 일정과 후기 등이 유지됩니다. 로그인 화면에서 **여행자 A**, **여행자 B**, **관리자 대시보드**로 접속할 수 있습니다. 시연 계정은 운영 인증과 분리합니다. 새 테스트 계정은 `.test` 이메일만 받습니다.

| 명령 | 작업 |
| --- | --- |
| `npm run db:migrate` | DB 마이그레이션 |
| `npm run db:seed` | 처음에만 시연 데이터 채우기 |
| `npm run start` | 빌드 후 Node로 정적 파일과 API를 함께 실행 |
| `npm run build:pages` | 상대 경로 기반 GitHub Pages 정적 빌드 |
| `npm run lint` / `npm run typecheck` | 코드 검사 |
| `npm run test` / `npm run test:e2e` | 단위·API 통합 / Chromium 브라우저 검증 |
| `npm run test:host` | 로컬 HTTPS에서 분리된 회원·공유 및 서버 재시작 검증 |

Chromium이 설치되지 않았다면 `npx playwright install chromium`을 사용합니다. 시스템 브라우저를 쓰는 경우 `CHROMIUM_PATH`로 지정합니다. E2E는 메모리 DB와 포트 3137을 사용합니다.

시연을 초기화하려면 실행 중인 서버를 종료하고 기존 파일을 유지한 채 `DEMO_DB=.runtime/new-demo.sqlite npm run dev`처럼 새 파일로 시작하세요. 개인 시연 데이터는 이 경로에 저장되므로 프로젝트에 커밋하지 않습니다.

## 데이터 상태

시연 자료에는 관광지 46곳, 공개 동선 8개, 여행자 및 관리자 계정, 초기 여행 생성·저장·재설계 이벤트가 있습니다. 사진의 라이선스와 일부 계절 태그의 공식 출처는 앱에 표시합니다. 추천은 규칙 기반이며 지도는 근사 좌표로 그린 개념도입니다. 날씨·혼잡·관광 통계의 실시간 결과는 기본 설정에서 표시되지 않습니다.

- 외부 서비스 권한 확보 후 `KAKAO_MAP_JS_KEY`로 실제 지도, `KAKAO_MOBILITY_REST_API_KEY`로 검증 장소의 자동차 도로 경로, `KMA_SERVICE_KEY`로 실시간 일정 재설계의 기상청 예보 모드를 사용할 수 있습니다. 키 발급 및 연결 조건은 [배포 안내](docs/DEPLOYMENT.md)를 참고합니다.
- 키가 필요 없는 앱을 시작하려면 위 환경 변수 없이 실행합니다. 설정명은 [.env.example](.env.example)을 참고합니다. 환경을 파일로 관리할 경우 `node --env-file=.env.local --import tsx src/server/start.ts`로 빌드 결과를 실행할 수 있습니다. `VITE_API_URL`은 공개 프런트 설정입니다.
- 재배포가 허용된 장소와 통계는 [스키마](src/domain/model.ts)에 맞춘 UTF-8 JSON 배열을 입력합니다. 파일 기록은 명시적으로 `--apply`를 지정할 때만 진행됩니다.

```sh
npm run import:places -- data/raw/places.normalized.json
npm run import:stats -- data/raw/stats.normalized.json --apply
```

검증된 장소와 기간·단위별 공식 통계는 시연 데이터와 분리합니다.

## GitHub Pages 배포 준비

발표용으로는 기본 HTTPS URL과 영속 볼륨을 함께 제공하는 [Railway 무료 배포 안내](docs/RAILWAY.md)를 먼저 따른다.

GitHub Pages는 프런트 빌드 결과를 호스팅합니다. 전체 서비스에는 별도 HTTPS API와 영속 데이터베이스가 필요합니다. 공개 운영 전에 시연 인증에서 검증된 운영 인증으로 전환하고, 운영 DB·백업·모니터링과 사용조건을 검토합니다. HTTPS 프런트와 API가 동일 등록 도메인의 하위 도메인을 사용하고 API의 `APP_ORIGIN`에는 정확한 프런트 출처를 지정하면 SameSite 세션 쿠키와 CORS를 사용할 수 있습니다. Pages 기본 `github.io`와 외부 도메인 API는 브라우저의 쿠키 차단 때문에 통합 로그인 검증이 필요합니다.

공개 승인을 받은 뒤 저장소 **Settings → Pages → Source → GitHub Actions**에서 설정합니다. Actions 변수 `VITE_API_URL`에 승인된 HTTPS API의 `/api` 경로를 지정하고 **Publish JEJU ON to GitHub Pages** 워크플로를 수동 실행합니다. 워크플로는 push로 실행되지 않습니다. [GitHub Pages 사용자 지정 워크플로](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## 문서

- [구현 계획](docs/IMPLEMENTATION_PLAN.md) · [기술 구조](docs/ARCHITECTURE.md)
- [데이터 출처와 권리](docs/DATA_SOURCES.md) · [추천·이동·재설계](docs/RECOMMENDATION.md)
- [발표 흐름](docs/DEMO_SCRIPT.md) · [인수 테스트](docs/TEST_REPORT.md) · [기능 상태 및 제한 사항](docs/LIMITATIONS.md)
- [PC·태블릿·모바일 브라우저 캡처](docs/qa/README.md)
- [제주버스정보 링크·ODsay Web 로컬 검증](docs/FREE_TRANSIT.md)

## 2차 고도화

홈의 **검증 카탈로그 탐색**과 **검증 장소로 일정 설계**에서 공공데이터포털·비짓제주·OpenStreetMap의 출처가 있는 354곳을 선택할 수 있습니다. 과거 제주특별자치도 입장객 집계와 2025년 KOSIS 공식 입장객 자료를 관리자 통계에서 연도별로 표시합니다. 2025년 자료가 연결된 21곳의 내국인 입장객 수를 해당 연도의 추천 보조 지표로 사용합니다. 자세한 범위는 [데이터 출처](docs/DATA_SOURCES.md#2차-적재-결과)와 [추천 근거](docs/RECOMMENDATION.md#rules-200)에서 확인할 수 있습니다. 검증 카탈로그 갱신 및 출처별 대조 방법은 [카탈로그 보강](docs/CATALOG_ENRICHMENT.md)에 있습니다.

[Railway 배포 안내](docs/RAILWAY.md)는 도메인 구매 없이 기본 HTTPS 주소로 발표용 서비스를 배포하는 절차를 설명합니다. [운영·API 설정](docs/DEPLOYMENT.md)에서 운영 DB·관리자 분리, Docker/Node 실행, 카카오맵·카카오모빌리티·기상청 키 설정을 확인할 수 있습니다.
