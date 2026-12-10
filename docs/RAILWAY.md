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

`APP_ORIGIN`과 `APP_DB`는 기본 설정에서 자동 결정된다. Railway 도메인 값이 준비되지 않았다는 로그가 보이면 **Generate Domain**으로 만든 `https://…up.railway.app` 전체 주소를 후행 슬래시 없이 `APP_ORIGIN`으로 입력한다. DB는 `/var/lib/jeju-on/jeju.sqlite`를 사용한다. `RAILWAY_RUN_UID=0`을 사용하면 초기화 과정에서 볼륨 권한을 설정할 수 있고, Node 앱 자체는 `node` 사용자로 권한을 낮춰 실행된다. [Railway 환경 변수](https://docs.railway.com/variables/reference) · [볼륨 권한](https://docs.railway.com/volumes#permissions)

**Settings → Deploy → Healthcheck Path**에 `/api/health`를 입력한다. 상단에 변경사항 배너가 표시되면 **Deploy**를 누른다. 변경 적용 뒤 최신 커밋을 수동으로 배포하려면 명령 팔레트에서 **Deploy Latest Commit**을 실행한다. **Deployments**에서 `Active` 상태와 빌드한 브랜치를 확인한다. [Railway 상태 검사](https://docs.railway.com/deployments/healthchecks)

## 4. 발표 참가자 계정과 비밀 설정

- 방문자는 이메일로 회원가입할 수 있고, 로그인 후 계정 저장·게시·후기가 가능하다. 비밀번호는 12~128자이며 공개 닉네임에는 실명·연락처를 넣지 않는다. 가입 요청은 IP별 1분에 10회로 제한한다. 이메일 소유 확인과 자동 비밀번호 재설정은 미연동 상태다. 기존 서비스에 반영할 때 연결된 볼륨을 유지한 채 최신 커밋을 배포한다.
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

- 카카오모빌리티 REST 키와 기상청 키가 있으면 Railway **Variables**의 `KAKAO_MOBILITY_REST_API_KEY`, `KMA_SERVICE_KEY`에 넣는다. `KAKAO_MAP_JS_KEY`는 도메인 등록을 적용한 SDK 공개 키다. 비밀번호, 서버 API 키, DB 파일은 GitHub나 프런트 환경변수에 올리지 않는다. 키 없이도 일정·커뮤니티를 사용할 수 있다. [API 권한과 설정](DEPLOYMENT.md#운영-관리자-및-api-키)

## 5. 공개 주소에서 점검

1. Railway에서 복사한 주소를 PC 브라우저와 스마트폰의 셀룰러 연결에서 연다. `/api/health` 응답의 `ready`가 `true`, `mode`가 `production`인지 확인한다.
2. PC 계정으로 일정을 생성·저장·게시한다. 스마트폰의 다른 계정에서 같은 동선을 읽고 가져온 뒤 후기·평점·댓글을 남긴다. 게시 전 비공개 일정과 게시된 동선의 주소를 구분해 점검한다.
3. 서비스의 현재 배포 메뉴에서 **Restart**를 실행한다. 잠깐 연결이 끊길 수 있다. 재시작 후 두 기기에서 새로고침하고 일정·후기·댓글이 남아 있는지 확인한다. 재시작 시 기존 볼륨을 유지한다.
4. 공개 홈페이지 주소만 Codex에 공유하면 공개 페이지와 상태 API를 추가 확인할 수 있다. 비밀번호와 개인 API 키는 계정 소유자가 보관한다.

| 증상 | 확인 |
| --- | --- |
| 볼륨 관련 시작 오류 | 볼륨이 **JEJU:ON 웹 서비스에** 연결됐는지와 `/var/lib/jeju-on` 경로를 확인한다. |
| `EACCES` | `RAILWAY_RUN_UID=0`과 `jeju-on-phase-2` 브랜치를 확인한다. |
| 접속 불가/502 | 첫 기동을 기다린 뒤 배포 로그, 주소의 대상 포트 `3000`, `/api/health`를 확인한다. |
| 가입 거절 | 이메일 형식·기존 등록 여부와 12~128자 비밀번호를 확인한다. 요청 제한에 도달했다면 1분 뒤 다시 시도한다. |

SQLite와 볼륨은 단일 서비스 인스턴스로 사용한다. 무료 플랜의 자원 한도와 콜드 스타트를 고려해 발표 전에 미리 접속한다. 계정별 정책이나 발표 일정상 상시 기동이 필요하면 사용자 승인 후 Railway Hobby 또는 Render 유료 웹 서비스와 디스크를 검토한다.

### 일정 설계의 숙소·렌터카 위치 검색

같은 카카오디벨로퍼스 앱에서 **카카오맵 → 사용 설정 → 상태 ON**을 확인한 뒤 플랫폼 키의 REST API 키를 Railway 프로젝트의 **JEJU:ON 서비스 → Variables**에 `KAKAO_LOCAL_REST_API_KEY`로 넣는다. JavaScript 지도용 `KAKAO_MAP_JS_KEY`와 자동차 길찾기용 `KAKAO_MOBILITY_REST_API_KEY`는 기존 용도로 사용한다. 카카오맵 로컬 주소 변환과 키워드 검색의 무료 일간 한도는 각각 100,000건이며, 개발자 계정에서 카카오맵을 처음 활성화한 앱에만 무료 한도가 적용된다. 적용 앱과 월간·일간 사용량은 카카오디벨로퍼스의 **통계 → 쿼터**에서 확인한다. 유료 전환은 운영 승인 후 별도로 판단한다. [카카오맵 설정](https://developers.kakao.com/docs/ko/kakaomap/common) · [공식 쿼터](https://developers.kakao.com/docs/ko/getting-started/quota)

숙소명은 검색과 지도 확인에 사용한다. 저장과 복원에는 사용자가 직접 입력하고 지도에서 확인한 유일한 도로명주소·지번주소를 사용한다. 장소 ID는 검색 화면의 카카오맵 링크에만 일시적으로 사용한다. 기존 이름 기반 선택은 일정에서 확인할 수 있고, 다시 위치를 사용하려면 여행 기본 정보의 **숙소·반납 지점 설정**에서 주소를 직접 입력한다. 검색 결과와 좌표는 현재 이용 과정의 메모리에서 사용한다. 숙소나 사용자 검색 도착지가 포함된 구간은 추정 거리·시간을 표시한다. 공개 공유는 관광지 방문 목록으로 구성한다. [로컬 API 명세](https://developers.kakao.com/docs/ko/local/dev-guide) · [카카오의 여행 일정 저장 범위 안내](https://devtalk.kakao.com/t/api/152683)

`DEMO_ANCHOR_SEARCH=1`은 시연 서버에서만 가상 숙소와 렌터카 위치를 반환한다. 운영에서 키가 없으면 공식 교통시설 선택과 관광지 검색, 숙소 없이 일정 만들기를 사용할 수 있다.

#### 운영과 분리한 실제 응답 테스트

로컬에서는 서버를 시작할 셸에 `KAKAO_LOCAL_REST_API_KEY`를 설정한다. Windows PowerShell에서는 아래처럼 화면에 표시되지 않는 입력으로 키를 받아 현재 프로세스에만 설정할 수 있다.

```powershell
$localKey = Read-Host 'Kakao Local REST API key' -AsSecureString
$env:KAKAO_LOCAL_REST_API_KEY = [System.Net.NetworkCredential]::new('', $localKey).Password
```

별도 Railway 테스트 서비스를 쓰는 경우 해당 서비스의 **Variables**에 같은 이름으로 추가한다. 서버의 `/api/runtime`에서 `anchorSearch`가 `kakao`인지 확인한다. 이 응답은 키 값 대신 연결 모드만 반환한다.

자동 검증은 로컬 테스트용 메모리 DB에서 실행한다. 공개 숙박시설의 정확한 이름·도로명·지번을 지정한 뒤 다음을 실행한다.

```powershell
$env:JEJU_LIVE_ANCHOR_CHECK = '1'
$env:JEJU_LIVE_LODGING_NAME = '공개 숙박시설의 이름'
$env:JEJU_LIVE_LODGING_ROAD = '공개 숙박시설의 도로명주소'
$env:JEJU_LIVE_LODGING_LOT = '공개 숙박시설의 지번주소'
npm run test:e2e -- anchor-live.spec.ts
Remove-Item Env:KAKAO_LOCAL_REST_API_KEY, Env:JEJU_LIVE_ANCHOR_CHECK
```

이 테스트는 실제 검색 세 가지의 위치를 비교하고, 주소로 저장한 3일 일정의 재조회, 2일차 출발지와 마지막 도착지, 비회원 공유 응답과 화면을 확인한다. 실제 응답을 담는 스크린샷·동영상·브라우저 트레이스는 설정에서 비활성화한다.
