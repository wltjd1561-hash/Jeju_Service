# JEJU:ON 2차 브라우저 캡처

Chromium에서 실행한 시연 서버의 실제 화면이다. 관광지 카탈로그와 관리자 공식 입장 통계에는 출처가 표시된다. 지도 키를 설정하지 않은 실행의 동선은 출처가 있는 좌표에 기반한 시연용 개념도다.

| 화면 | PC 1440×960 | 모바일 390×844 | 태블릿 768×900 |
| --- | --- | --- | --- |
| 홈 | [열기](screenshots/home-pc.jpg) | [열기](screenshots/home-mobile.jpg) | |
| 검증 관광지 카탈로그 | [열기](screenshots/catalog-pc.jpg) | [열기](screenshots/catalog-mobile.jpg) | |
| 여행 설계 폼 | | | [열기](screenshots/planner-tablet.jpg) |
| 생성된 일정 | | [열기](screenshots/itinerary-mobile.jpg) | |
| 관리자 공식 관광 통계 | [열기](screenshots/official-statistics-pc.jpg) | | |

![JEJU:ON PC 홈](screenshots/home-pc.jpg)

![JEJU:ON 모바일 홈](screenshots/home-mobile.jpg)

## 한 화면 여행 설계와 생성 결과

로컬 Chromium에서 검증 카탈로그의 성산일출봉을 출발지로, 섭지코지를 필수 방문지로 정해 실제 일정을 생성했다.

| 화면 | PC 1440×940 | 모바일 390×844 |
| --- | --- | --- |
| 한 화면 설계 | [열기](screenshots/jeju-planner-desktop.jpg) | [열기](screenshots/jeju-planner-mobile.jpg) |
| 생성 결과 | [열기](screenshots/jeju-results-desktop.jpg) | [열기](screenshots/jeju-results-mobile.jpg) |

## 여행자 화면 검토

로컬 Chromium에서 검증 카탈로그 장소와 시연 계정을 사용했다. 커뮤니티의 게시물 없음 상태는 빈 API 응답으로 재현했다.

| 화면 | PC 1440×940 | 모바일 390×844 |
| --- | --- | --- |
| 홈 | [캡처](screenshots/traveler-home-desktop.jpg) | [캡처](screenshots/traveler-home-mobile.jpg) |
| 일정 만들기 | [캡처](screenshots/traveler-plan-desktop.jpg) | [캡처](screenshots/traveler-plan-mobile.jpg) |
| 대중교통 일정 결과 | [캡처](screenshots/traveler-result-desktop.jpg) | [캡처](screenshots/traveler-result-mobile.jpg) |
| 탐색 지도 | [캡처](screenshots/traveler-explore-desktop.jpg) | [캡처](screenshots/traveler-explore-mobile.jpg) |
| 장소 상세 | [캡처](screenshots/traveler-place-desktop.jpg) | [캡처](screenshots/traveler-place-mobile.jpg) |
| 나의 여행 | [캡처](screenshots/traveler-trips-desktop.jpg) | [캡처](screenshots/traveler-trips-mobile.jpg) |
| 커뮤니티 빈 상태 | [캡처](screenshots/traveler-community-empty-desktop.jpg) | [캡처](screenshots/traveler-community-empty-mobile.jpg) |
| 커뮤니티 게시 목록 | [캡처](screenshots/traveler-community-desktop.jpg) | [캡처](screenshots/traveler-community-mobile.jpg) |
| 비회원 공유 일정 | [캡처](screenshots/traveler-share-desktop.jpg) | [캡처](screenshots/traveler-share-mobile.jpg) |
| 회원가입 | [캡처](screenshots/traveler-signup-desktop.jpg) | [캡처](screenshots/traveler-signup-mobile.jpg) |

## 장소를 일정에 추가하고 이동 시간 확인

2026년 12월 6일(KST) GitHub 운영 브랜치 `jeju-on-phase-2`와 Railway 공개 `/api/health`에서 모두 `f67f9f1f0349dc930ad5486662a323291f8141fd`를 확인했다. 공개 사이트의 별도 비회원 Chromium 세션에 브라우저 초안 두 개를 넣어 아침미소목장 상세에서 두 초안이 목록에 나타나지 않는 문제를 재현했다. 운영 설계 화면에서도 출발에 선택 항목 355개가 표시되고, 검색 결과가 하나로 좁혀져도 별도로 선택해야 하는 점을 확인했다. 운영 버전의 지도 설명은 도로 조회 여부와 관계없이 직선거리 추정 안내를 출력했다.

| 검증 | 방법과 결과 |
| --- | --- |
| 비회원 초안과 날짜 | 같은 제목의 기존 저장 형식 AI 초안 3일, 수동 초안 1일을 준비했다. 탐색에서 아침미소목장 상세를 열고 AI 초안 2일차를 선택했다. 로그인 화면에서 뒤로 돌아와도 선택한 날짜가 복원됐다. 추가 후 같은 초안의 2일차가 열렸고 기존 장소 순서·고정 상태, 1·3일차, 수동 초안은 그대로였다. 같은 날짜를 다시 선택하면 경고와 재추가 선택이 표시됐다. 이어 수동 초안을 선택해 장소를 추가하는 흐름도 확인했다. |
| 저장된 일정과 새 일정 | 빈 브라우저에서 장소를 넣은 새 수동 초안을 열었다. 시연 DB에서 별도 계정을 만들어 빈 목록을 확인한 뒤 저장된 일정의 2일차를 선택했다. 저장을 503으로 차단해도 선택이 남았고 재시도 후 해당 날짜에만 장소가 추가됐다. |
| 출발지와 필수 방문지 | 모바일 터치와 키보드로 후보 선택·해제·재선택을 실행했다. 성산일출봉 출발과 섭지코지 필수 방문이 생성 요청과 결과에 반영됐다. 새로고침 시 출발지와 접힌 상세 조건이 복원됐다. |
| 경로와 합계 | 브라우저에서 도로 조회 API를 모의 응답으로 바꿔 대기 → 전체 조회, 실제 조회 1구간과 추정 1구간, HTTP 503 실패를 각각 실행했다. 타임라인, 날짜별 지도와 합계의 상태가 일치했다. 카탈로그에 없는 ID가 있는 일정에서는 해당 구간에 확인 필요, 지도와 합계에 일부 합산을 표시했다. |
| 날짜, 같은 장소, 검색 | 지난 설계 날짜의 안내에서 시작일로 초점을 옮겼고 날짜를 바꿔도 나머지 설정이 생성 요청에 남았다. 이전 일정 자체의 날짜는 그대로였다. 출발지와 첫 방문지 ID가 같을 때 이동 행이 생략됐고 방문 시각과 체류 시간은 남았다. `아침미소목쟝`으로 검색해 검색어만 지우기, 필터만 해제하기, 조회 오류 안내를 확인했다. |
| 회귀 | 초안 새로고침과 로그인 취소, 탐색 상세에서 지도 모드·검색어·필터·선택 장소·범위 복원, 개인 대중교통과 비회원 공유의 추정 표시 및 제주버스정보 링크를 확인했다. |

PC와 모바일 검증은 로컬 Chromium에서 했다. 수정본의 도로 조회 숫자는 모의 응답이며, 이 검증에서는 실제 카카오 키나 운영 계정의 일정·공유 데이터를 사용하지 않았다.

| 화면 | PC 1440×940 | 모바일 390×844 |
| --- | --- | --- |
| 아침미소목장을 AI 초안 2일차에 추가 | [캡처](screenshots/place-add-draft-desktop.jpg) | [캡처](screenshots/place-add-draft-mobile.jpg) |
| 출발 장소 검색 후보 | [캡처](screenshots/place-departure-search-desktop.jpg) | [캡처](screenshots/place-departure-search-mobile.jpg) |
| 도로 조회와 추정이 섞인 결과, 전체 페이지 | [캡처](screenshots/place-mixed-travel-desktop.jpg) | [캡처](screenshots/place-mixed-travel-mobile.jpg) |

캡처는 `JEJU_REVIEW_SCREENSHOTS=docs/qa/screenshots npm run test:e2e -- place-to-draft`로 다시 생성할 수 있다.

최종 검증에서 `npm run typecheck`, `npm run lint`, `npm test` 25건, `npm run test:e2e` 35건, 로컬 HTTPS에서 운영 형태를 확인하는 `npm run test:host`가 통과했다.

## 첫날 출발지와 비공개 숙소

Chromium에서 시연 주소·응답으로 촬영했다. 일정에는 이름 또는 주소 검색으로 확인한 숙소를 넣었고, 공항은 첫날 출발, 숙소는 첫날 도착과 둘째 날 출발·도착, 제주항 연안여객터미널은 마지막 날 도착으로 설정했다.

| 화면 | PC | 모바일 |
| --- | --- | --- |
| 예약 주소로 숙소 검색 | [보기](screenshots/lodging-address-desktop.jpg) | [보기](screenshots/lodging-address-mobile.jpg) |
| 1일차 공항 출발 | [보기](screenshots/day-one-anchors-desktop.jpg) | [보기](screenshots/day-one-anchors-mobile.jpg) |
| 2일차 숙소 출발 | [보기](screenshots/day-two-anchors-desktop.jpg) | [보기](screenshots/day-two-anchors-mobile.jpg) |
