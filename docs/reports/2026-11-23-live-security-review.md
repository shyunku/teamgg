# Live security review verification

| 항목 | 내용 |
|---|---|
| 점검 | 2026-11-23 사용자 라이브 점검(비파괴): 공개 응답·헤더 확인과 무인증 API 호출 |
| 검증 | 2026-11-23 15:42 KST 코드 분석, 공개 URL HEAD/GET, 운영 백엔드 로그 집계(읽기 전용) |
| 후속 작업 | [#82](../tasks/082.md) 프론트엔드, [#83](../tasks/083.md) 백엔드 |

## 판정

| # | 점검 결과 | 판정 | 심각도(검증 후) | 근거 |
|---|---|---|---|---|
| 1 | 프로덕션 소스맵 공개 | 확인 | 중간 | `rollup.config.js`의 `output.sourcemap: true`가 빌드 종류와 무관하다. `https://teamgg.kr/build/production/bundle.js.map` 200, 2,431,682B. 자체 소스·주석·TODO가 그대로 보인다 |
| 2 | access/refresh 토큰을 localStorage에 저장 | 확인 | 중간 | `AuthStore.js`가 `PersistStore("auth")`로 `accessToken`·`refreshToken`을 localStorage에 둔다. 다만 화면 코드의 HTML 삽입 지점은 `MarkdownRenderer.svelte` 하나이고 전부 이스케이프 후 태그를 붙여 현재 확인된 XSS 경로는 없다. XSS가 생기면 계정 탈취로 이어지는 방어 심층성 문제다 |
| 3 | 보안 헤더 없음 | 확인 | 중간 | `teamgg.kr`(CloudFront → S3) 응답에 CSP·HSTS·X-Frame-Options·X-Content-Type-Options·Referrer-Policy가 없다 |
| 4 | 클라이언트 `sha256(id + pw)` 전송, DB 유출 시 바로 로그인 | 일부 확인 | 중간 | 서버는 `sha256(userId + 클라이언트 해시)`를 저장·비교한다. 저장값은 로그인에 쓰는 값이 아니므로 "DB 유출 시 바로 로그인"은 사실이 아니다. 실제 문제는 아이디만 salt로 쓰는 빠른 SHA-256 2회라 유출 시 오프라인 대입이 쉽다는 점이다 |
| 5 | socket.io 연결 시 accessToken을 쿼리스트링으로 전송 | 확인 | 낮음 | `SocketStore.js`의 `query.accessToken`. 운영 백엔드 로그에는 소켓 핸드셰이크 URL이 남지 않았다(오늘 컨테이너 시작 후 0건). API는 Cloudflare 경유라 그 로그에 남을 수 있다. `UnsafeAuthMiddleware`는 웹소켓뿐 아니라 모든 `/v1/platform` HTTP 요청에서 `?accessToken=`을 받는다 |
| 6 | `/v1/platform/tokenTest` 디버그 엔드포인트 | 확인 | 낮음 | 무인증 `{"message":"still alive"}`. 토큰을 검사하지 않는 생존 확인용이다 |
| 7 | API 루트가 버전 정보 노출 | 확인 | 정보 | `{"dataDragonVersion","isProduction","version"}`. 조치 불필요 |
| A | `custom-game/info`·`balance`가 인증 없이 동작 | 설계상 공개 | 낮음 | `/v1/platform`은 선택 인증(`UnsafeAuthMiddleware`)이다. 변경 API 20개는 모두 개설자(`CreatorUid != uid`) 또는 본인 권한을 검사한다. 무인증은 조회 2개뿐이고 내전 ID는 UUID v4라 추측할 수 없으며 웹 내전 화면도 로그인 없이 링크로 열린다. 공유 링크 방식이지만 응답에 `creatorUid`가 포함된다. 정책 확정이 필요하다 |
| B | 잘못된 입력에 500 | 확인 | 낮음 | 없는 ID의 `info`는 500(`GetCustomGameConfigurationVO`가 없음을 오류로 반환). 404/400이어야 한다 |
| C | `tokenTest` 무인증 | 6과 같음 |  |  |
| D | `tier-rank` 무인증 | 설계상 공개 | 정보 | 입력값으로 티어를 계산만 한다. 조치 불필요 |

## 추가 발견

| # | 내용 | 심각도 | 근거 |
|---|---|---|---|
| E | 만료된 access token이 refresh token 수명 동안 계속 유효하다 | 중간 | `ValidateToken`은 서명이 맞고 만료만 된 토큰에서 uid를 돌려준다. `UnsafeAuthMiddleware`·`AuthMiddleware`는 이때 서버(Redis)에 저장된 그 uid의 refresh token을 검증해 요청을 인증된 것으로 처리하고 refresh token을 교체한다. 탈취된 access token은 만료 후에도 최대 refresh token 수명(운영 720h) 동안 쓸 수 있고, 교체로 정상 사용자의 refresh token이 무효가 돼 강제 로그아웃된다. 서명 위조로 uid를 얻는 경로는 없다(서명 오류 시 uid를 반환하지 않음) |

## 제외

- 서명 위조 JWT: `ValidateToken`이 서명 오류에는 빈 uid를 반환해 우회되지 않는다.
- 내전 변경 API 무단 호출: 모두 권한 검사가 있다.
