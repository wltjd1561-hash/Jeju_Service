# Railway로 발표용 JEJU:ON 배포하기

Railway 무료 플랜의 기본 HTTPS 주소, 웹 서비스 1개와 0.5GB 영속 볼륨 1개를 사용한다. Express가 React 빌드와 API를 같은 주소로 제공한다. SQLite의 DB와 WAL 파일은 이 서비스에 연결된 볼륨에 저장된다. 방문자는 일반 브라우저로 접속할 수 있다.

2026년 12월 4일 공식 문서 기준으로 무료 플랜은 결제 카드 없이 월 $5 사용량을 제공한다. 첫 30일에는 별도의 $5 체험 크레딧이 적용된다. 무료 서비스는 유휴 시 잠들어 첫 접속이 느릴 수 있다. 크레딧이 소진되면 서비스가 중지되고 볼륨 데이터는 보존된다. **Billing**에서 현재 계정에 표시되는 조건과 잔액을 확인한다. [Railway 무료 플랜](https://docs.railway.com/pricing/free-plan)

## 1. 계정과 저장소 연결

1. [Railway](https://railway.com/)에서 **Login → GitHub**로 로그인한다. GitHub 권한 승인과 계정 인증 화면은 저장소 소유자가 직접 진행한다.
2. 대시보드에서 **New Project → Deploy from GitHub repo**를 선택한다. 필요하면 **Configure GitHub App**을 누르고 GitHub의 **Only select repositories**에서 `wltjd1561-hash/Jeju_Service`만 허용하고 돌아온다.
3. 해당 저장소를 선택한다. 서비스 타일을 열고 **Settings → Source**의 연결 브랜치를 `jeju-on-phase-2`로 설정한다. 저장소 루트의 `Dockerfile`이 자동 감지된다. **Start Command**는 기본값을 사용한다. 처음에 기본 브랜치 빌드가 표시될 수 있다. 이후 올바른 브랜치와 볼륨·도메인 설정으로 배포한다. [Railway 서비스 연결](https://docs.railway.com/services) · [브랜치 설정](https://docs.railway.com/deployments/github-autodeploys)

## 2. 영속 저장소와 기본 HTTPS 주소

1. 프로젝트 화면의 빈 공간을 우클릭하고 **Add Volume**을 선택한다. JEJU:ON 웹 서비스를 연결 대상으로 선택하고 **Mount Path**에 `/var/lib/jeju-on`을 정확히 입력한다. 무료 플랜의 볼륨을 사용한다.
2. JEJU:ON 서비스의 **Settings → Networking → Public Networking**에서 **Generate Domain**을 누른다. 대상 포트를 묻는다면 `3000`을 입력한다. 생성된 `https://…up.railway.app` 주소가 발표용 공개 주소다. [볼륨 설정](https://docs.railway.com/volumes) · [기본 HTTPS 주소](https://docs.railway.com/networking/public-networking)

## 3. 변수 입력 및 배포

JEJU:ON 서비스의 **Variables → New Variable**에서 다음 값을 각각 등록한다.

| 이름 | 값 |
| --- | --- |
| `APP_MODE` | `production` |
| `PORT` | `3000` |
| `TRUST_PROXY_HOPS` | `1` |
| `RAILWAY_RUN_UID` | `0` |
| `APP_SIGNUP_CODE` | 본인이 생성한 20~200자의 임의 코드. 발표 참가자에게 별도로 전달한다. |

`APP_ORIGIN`과 `APP_DB`는 기본 설정에서 자동 결정된다. Railway 도메인 값이 준비되지 않았다는 로그가 보이면 **Generate Domain**으로 만든 `https://…up.railway.app` 전체 주소를 후행 슬래시 없이 `APP_ORIGIN`으로 입력한다. DB는 `/var/lib/jeju-on/jeju.sqlite`를 사용한다. `RAILWAY_RUN_UID=0`을 사용하면 초기화 과정에서 볼륨 권한을 설정할 수 있고, Node 앱 자체는 `node` 사용자로 권한을 낮춰 실행된다. [Railway 환경 변수](https://docs.railway.com/variables/reference) · [볼륨 권한](https://docs.railway.com/volumes#permissions)

**Settings → Deploy → Healthcheck Path**에 `/api/health`를 입력한다. 상단에 변경사항 배너가 표시되면 **Deploy**를 누른다. 변경 적용 뒤 최신 커밋을 수동으로 배포하려면 명령 팔레트에서 **Deploy Latest Commit**을 실행한다. **Deployments**에서 `Active` 상태와 빌드한 브랜치를 확인한다. [Railway 상태 검사](https://docs.railway.com/deployments/healthchecks)

## 4. 발표 참가자 계정과 비밀 설정

- 방문자는 URL로 바로 탐색할 수 있고, 계정 저장·게시·후기는 초대 가입 후 가능하다. 발표자와 다른 참가자가 운영용 계정을 각각 만든다. 비밀번호는 12자 이상이며 공개 닉네임에는 실명·연락처를 넣지 않는다. 이메일 확인·자동 재설정이 없는 베타다. 필요한 참가자가 가입한 뒤 `APP_SIGNUP_CODE`를 삭제하고 변경을 적용하면 신규 가입을 닫을 수 있다.
- 운영 관리자가 필요하면 본인 Railway 계정으로 서비스 셸에 접속해 이미 제공된 `scripts/provision-admin.ts`를 실행한다. 해당 명령을 실행할 때 운영 이메일과 16자 이상의 별도 비밀번호를 일시적인 `APP_ADMIN_EMAIL`·`APP_ADMIN_PASSWORD`로 전달한다. 셸 이력에 비밀번호를 남기지 않고 대화형 비밀 입력을 사용한다. 예를 들어 `railway ssh`로 연결한 뒤 `/app`에서 다음을 실행한다. [Railway SSH](https://docs.railway.com/cli/ssh)

  ```bash
  cd /app
  bash
  read -r -p 'Admin email: ' APP_ADMIN_EMAIL
  read -rs -p 'Admin password: ' APP_ADMIN_PASSWORD
  printf '\n'
  APP_ADMIN_EMAIL="$APP_ADMIN_EMAIL" APP_ADMIN_PASSWORD="$APP_ADMIN_PASSWORD" \
    sh scripts/container-entrypoint.sh npm run auth:admin
  unset APP_ADMIN_EMAIL APP_ADMIN_PASSWORD
  ```

- 카카오모빌리티 REST 키와 기상청 키가 있으면 Railway **Variables**의 `KAKAO_MOBILITY_REST_API_KEY`, `KMA_SERVICE_KEY`에 넣는다. `KAKAO_MAP_JS_KEY`는 도메인 등록을 적용한 SDK 공개 키다. 초대 코드, 비밀번호, 서버 API 키, DB 파일은 GitHub나 프런트 환경변수에 올리지 않는다. 키 없이도 일정·커뮤니티를 사용할 수 있다. [API 권한과 설정](DEPLOYMENT.md#운영-관리자-및-api-키)

## 5. 공개 주소에서 점검

1. Railway에서 복사한 주소를 PC 브라우저와 스마트폰의 셀룰러 연결에서 연다. `/api/health` 응답의 `ready`가 `true`, `mode`가 `production`인지 확인한다.
2. PC 계정으로 일정을 생성·저장·게시한다. 스마트폰의 다른 계정에서 같은 동선을 읽고 가져온 뒤 후기·평점·댓글을 남긴다. 게시 전 비공개 일정과 게시된 동선의 주소를 구분해 점검한다.
3. 서비스의 현재 배포 메뉴에서 **Restart**를 실행한다. 잠깐 연결이 끊길 수 있다. 재시작 후 두 기기에서 새로고침하고 일정·후기·댓글이 남아 있는지 확인한다. 재시작 시 기존 볼륨을 유지한다.
4. 공개 홈페이지 주소만 Codex에 공유하면 공개 페이지와 상태 API를 추가 확인할 수 있다. 초대 코드, 비밀번호와 개인 API 키는 계정 소유자가 보관한다.

| 증상 | 확인 |
| --- | --- |
| 볼륨 관련 시작 오류 | 볼륨이 **JEJU:ON 웹 서비스에** 연결됐는지와 `/var/lib/jeju-on` 경로를 확인한다. |
| `EACCES` | `RAILWAY_RUN_UID=0`과 `jeju-on-phase-2` 브랜치를 확인한다. |
| 접속 불가/502 | 첫 기동을 기다린 뒤 배포 로그, 주소의 대상 포트 `3000`, `/api/health`를 확인한다. |
| 가입 거절 | 초대 코드와 12자 이상의 비밀번호를 확인한다. 앱 주소로 접근했는지 확인한다. |

SQLite와 볼륨은 단일 서비스 인스턴스로 사용한다. 무료 플랜의 자원 한도와 콜드 스타트를 고려해 발표 전에 미리 접속한다. 계정별 정책이나 발표 일정상 상시 기동이 필요하면 사용자 승인 후 Railway Hobby 또는 Render 유료 웹 서비스와 디스크를 검토한다.
