# D. 음악 플랫폼 연동 (백로그 6번) 구현 지시서

작성일: 2026-12-26 · 읽는 사람: 이 문서만 보고 바로 구현하는 Sonnet 에이전트 · 함께 읽을 것: [00-overview.md](00-overview.md)

---

## 0. Sonnet에게 (꼭 지킬 것)

1. **git 쓰기 금지.** commit, push, branch, PR은 사용자만 한다. `git status`, `git diff`처럼 읽기만 한다.
2. **개인정보 금지.** 사용자의 이름, 이메일, 실제 ListenBrainz·Last.fm 사용자 이름을 코드, 테스트, 로그, 요청에 넣지 않는다. 테스트의 사용자 이름은 `test-listener` 같은 가짜만 쓴다.
3. **계정과 키 금지.** 계정을 만들지 않는다. API 키와 토큰을 입력하거나 코드에 넣지 않는다. 이번 범위는 키가 필요 없다. `LASTFM_API_KEY` 같은 환경변수도 읽지 않는다(1장 참고).
4. **속도 제한을 지킨다.** 모든 외부 요청은 `server/upstream.ts`를 거친다(호스트당 1.1초, iTunes 3.1초). 봇 차단 페이지를 우회하지 않는다. User-Agent를 바꾸지 않는다. 화면 긁기(스크래핑)와 비공식 API는 쓰지 않는다.
5. **브랜드 자산 금지.** 로고, 아이콘, 브랜드 색을 쓰지 않는다. 플랫폼은 글자 타일만.
6. **명령은 1분 안쪽.** 확인용 서버는 **포트 5404**와 임시 `DATA_DIR`로 띄우고, 끝나면 **직접 띄운 pid만** 끈다. 5173은 사용자가 쓴다.
7. **테스트.** 지금 `npm test`는 42개 파일, 621개 테스트가 모두 통과한다(2026-12-26 확인). 끝날 때도 모두 통과해야 하고, 새 동작에는 테스트를 더한다. 끝나기 전에 `npm test`, `npx tsc --noEmit`, `npm run build`를 돌린다.
8. **공유 파일은 작게 고친다.** 다른 에이전트(A, B, C)가 같은 시간에 고친다. **고치기 바로 전에 그 파일을 다시 읽고**, 이 문서가 말한 줄만 바꾼다. 파일 전체를 다시 쓰지 않는다.
9. 이 문서와 실제 코드가 다르면 코드를 기준으로 가장 작은 변경을 하고, 다른 점을 작업 로그에 적는다. 막히면 멈추고 사용자에게 묻는다.

---

## 1. 범위와 완료 기준

### 결정 (바꾸지 않는다)

| 항목 | 결정 | 이유 |
|---|---|---|
| 동작하는 연동 | **ListenBrainz 하나** | 공개된 들은 기록을 사용자 이름만으로, 키 없이 받을 수 있다(직접 호출로 확인) |
| Last.fm | **준비 중으로 둔다** (원래 계획에서 바꿈) | 2026-12-26 현재 Last.fm API 약관이 **유료 Pro 계정**을 요구한다. 또 데이터는 "임시 저장"만 허락하고, 사용 상한(50MB), AI·머신러닝 개발 금지 조항이 있다. 사용자에게 유료 가입을 요구할 수 없으므로 이번에는 만들지 않는다 |
| ListenBrainz 토큰 | **받지 않는다** | 기록 읽기에는 필요 없다. 저장할 비밀값이 없어야 지우기와 개인정보가 단순하다 |
| 사용자 이름 저장 위치 | **브라우저의 `tune:v3`에만** (`link` 항목) | 프로필과 기록이 이미 브라우저에 있다. `프로필 삭제` 한 번으로 모두 지워지고, 서버는 사용자를 기억하지 않는다 |
| 서버 저장 | **새 표 없음, `SCHEMA_VERSION` 그대로(5)** | 서버는 기록을 받아 노래를 맞춘 뒤 돌려주기만 한다. 맞춘 노래 정보는 기존 `songs` 표(캐시)에 들어간다 |
| 읽는 기록 수 | 최근 **300번**을 한 번의 요청으로 읽는다 | |
| 가져오는 기록 수 | 노래를 찾은 것 중 최근 **100번**까지 | 들은 기록 한도가 100이고(`MAX_HISTORY`), 서버 모음은 최근 30곡만 쓴다 |
| 이름으로 찾기 | 서로 다른 곡 **100개까지**, Labs `acr-lookup`에 **50개씩 묶어** 묻는다 | 한 번에 여러 곡을 물을 수 있다(직접 호출로 확인) |
| 기록 합치기 | 가져온 기록(시각 순서) **다음에** 직접 들은 기록. 합쳐서 최근 100번 | 기존 기록에는 시각이 없다. 앱에서 직접 누른 것이 지금의 뜻이므로 더 최근으로 친다 |
| 다시 가져오기 | 이전에 가져온 기록을 **통째로 바꾼다**(덧붙이지 않음) | 중복이 생기지 않는다 |
| 진행 표시 | 요청 하나, 진행 막대는 끝을 모르는 모양 + 8초 뒤 문구 바뀜 | 보통 5~10초, 서버 제한 30초 |

### 완료 기준 (체크리스트)

- [ ] `연동하기` 창에서 ListenBrainz 타일만 버튼이고, 나머지 9개는 `준비 중`과 한 줄 이유를 보여 준다(Tab으로 가지 않음).
- [ ] 사용자 이름을 넣고 `들은 기록 가져오기`를 눌러야만 요청이 나간다. 진행 중 표시, `취소`가 있다.
- [ ] 결과: `N곡 가져왔어요, M곡은 찾지 못했어요.`(경우별 문구는 4.6). 연결한 사용자와 마지막으로 가져온 때가 보인다.
- [ ] 가져온 기록이 추천 계산과 노래 모음 요청에 들어간다(가져온 것 → 직접 들은 것 순서, 최근 100번).
- [ ] `다시 가져오기`, `연동 해제`(확인 후 사용자 이름과 가져온 기록 삭제)가 된다.
- [ ] `기록 지우기`는 가져온 기록도 지우고 `되돌리기`로 돌아온다. `프로필 삭제`는 연동 정보도 지운다.
- [ ] 없는 사용자, 비공개, 너무 많은 요청, 서버 꺼짐, 시간 초과에 각각 알맞은 한국어 안내가 나온다.
- [ ] `link`가 없는 예전 `tune:v3` 데이터가 그대로 읽힌다. 기존 저장 테스트가 고치지 않아도 통과한다.
- [ ] 서버 로그와 오류 메시지에 사용자 이름이 나오지 않는다(테스트로 확인).
- [ ] 새 테스트 4개 파일(9장)과 기존 테스트 모두 통과, `npx tsc --noEmit`, `npm run build` 통과.
- [ ] 문서 갱신(10장).

---

## 2. 플랫폼 API 확인 결과 (확인일: 2026-12-26)

| 플랫폼 | 들은 기록 API | 확인한 사실 | 결정 | 출처 |
|---|---|---|---|---|
| ListenBrainz | `GET https://api.listenbrainz.org/1/user/{이름}/listens?count=N` | 최신순. `count` 기본 25, 최대 1000. 없는 사용자는 404(`{"code":404,"error":"Cannot find user: …"}`). 토큰 없이 공개 사용자에게 200. 응답 헤더에 `X-RateLimit-Limit: 30`, `X-RateLimit-Remaining`, `X-RateLimit-Reset-In`(upstream.ts가 이미 읽음). 각 기록의 `track_metadata`에 `track_name`, `artist_name`, 있으면 `mbid_mapping.recording_mbid`와 `additional_info.recording_mbid` (직접 호출로 확인) | **사용** | [API 문서](https://listenbrainz.readthedocs.io/en/latest/users/api/core.html) |
| ListenBrainz Labs `acr-lookup` | `POST https://labs.api.listenbrainz.org/acr-lookup/json` | 본문 `[{"artist_credit_name","recording_name"}, …]`. 한 요청에 여러 행(100행 요청도 200). 답의 행마다 `index`(보낸 위치), `recording_mbid`, `recording_name`, `artist_credit_name`, `artist_mbids`. **못 찾은 행은 답에 없다.** 같은 입력은 한 번만 답한다. 키 없음. 대소문자·기호·악센트를 무시하고 찾는다 (직접 호출로 확인) | **사용**(이름으로 찾기) | [Labs 페이지](https://labs.api.listenbrainz.org/acr-lookup) |
| ListenBrainz `metadata/lookup` | `GET/POST /1/metadata/lookup/` | `Authorization: Token` 필요 | 쓰지 않음 | [metadata 문서](https://listenbrainz.readthedocs.io/en/latest/users/api/metadata.html) |
| Last.fm | `user.getRecentTracks` | `limit` 기본 50, 최대 200, `api_key` 필수. 약관: **API를 쓰려면 Pro 계정 필수**, 개인·비상업만, 평균 초당 2회(5분)·월 5만 회, 데이터는 임시 저장만·50MB 상한, AI·ML 개발 금지 | **준비 중** | [API 약관](https://www.last.fm/api/tos), [메서드 문서](https://www.last.fm/api/show/user.getRecentTracks) |
| Spotify | `GET /v1/me/player/recently-played` (최근 50곡) | 2026-02부터 개발 모드는 앱 주인이 Premium, 사용자 5명까지. 신규 통합이 보류됐다는 보고. 공개하려면 확장 할당량 심사 | 준비 중 | [공지](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security), [이전 안내](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide) |
| Apple Music | `GET /v1/me/recent/played/tracks` | 유료 Apple Developer Program(MusicKit 개발자 토큰)과 사용자 토큰 필요. 개발자 포럼 보고: 요청당 10개, 전체 30~50개뿐 | 준비 중 | [문서](https://developer.apple.com/documentation/applemusicapi/get-v1-me-recent-played-tracks), [포럼](https://developer.apple.com/forums/thread/735988) |
| YouTube Music | 없음 | 공식 공개 API 없음. **이번에 새로 확인하지 못함**(알려진 사실로 둠) | 준비 중 | — |
| 멜론, 지니, FLO, 벅스 | 없음 | 공개 개발자 API 문서를 찾지 못함. **확인하지 못함**(없다는 공식 발표도 못 찾음) | 준비 중 | — |
| Deezer | `/user/me/history` (OAuth) | 2025-06 커뮤니티 공지: API 이용을 당분간 막음. 재개 공지는 찾지 못함. 약관이 데이터베이스 구축·AI 사용 금지(설계 문서 2.1) | 준비 중 | [커뮤니티](https://en.deezercommunity.com/features-feedback-44/api-auth-impossible-80857), [약관](https://developers.deezer.com/termsofuse) |

타일의 한 줄 이유(화면 문구)는 4.2의 `PLATFORMS`에 있다.

---

## 3. 파일 담당

### 3.1 D만 고치는 파일 (OWNED)

| 파일 | 할 일 |
|---|---|
| `server/connect.ts` (새 파일) | 가져오기 서비스: ListenBrainz 기록 받기, 노래 맞추기, 오류 바꾸기 |
| `src/ui/listens.ts` (새 파일) | 브라우저 쪽 연동 데이터: `Link` 형식, 읽기·정리, 기록 합치기 |
| `src/ui/connect.ts` | 다시 쓴다(지금은 회색 자리표시) |
| `src/ui/connect.css` | 규칙을 더한다. **기존 규칙(`.platforms`, `.platform`, `.platform-mark`, `.platform-name`, `.platform-soon`, `.connect-note`)은 지우거나 바꾸지 않는다** — `platform-menu.ts`가 같이 쓴다 |
| `test/server-connect.test.ts` (새) | 서비스와 주소 테스트 |
| `test/ui-connect.test.ts` | 다시 쓴다 |
| `test/ui-listens.test.ts` (새) | 저장 호환과 합치기 테스트 |
| `test/ui-client-connect.test.ts` (새) | `api/client.ts`의 새 함수 테스트 |

### 3.2 같이 쓰는 파일 (SHARED, 이 줄들만)

| 파일 | 바꿀 곳 (앵커) | 다른 트랙 |
|---|---|---|
| `server/routes.ts` | ① import 줄 2개 추가 ② `Services` 인터페이스에 `connect?` ③ `createApi({ … })` 매개변수에 `connect` ④ `if (path === '/api/warm') {` **바로 위에** 새 블록 하나 | B가 `/api/pool` 블록과 `parsePoolRequest`를 고친다. 그 부분은 건드리지 않는다 |
| `server/index.ts` | import 1줄, `createApi({ … })` 호출에 `connect: …` 1개 | — |
| `server/upstream.ts` | `UpstreamError`에 `status?: number` 필드, `classify`의 마지막 `return` 한 곳 | — |
| `server/config.ts` | **파일 맨 끝에** 상수 블록 추가. `SCHEMA_VERSION`은 건드리지 않는다 | B가 `SCHEMA_VERSION`을 올릴 수 있다 |
| `src/api/types.ts` | 파일 끝에 형식 추가, `Api` 인터페이스에 선택 메서드 1개 | B가 `PoolRequest`를 고칠 수 있다 |
| `src/api/client.ts` | `call`의 시간 제한 1곳, 검사 함수 1개, 메서드 1개 | B가 `pool` 요청을 고칠 수 있다 |
| `src/ui/storage.ts` | `Saved`, `Loaded`, `load`, `save`만 | — |
| `src/ui/app.ts` | 5.6에 적은 줄만 | A(알림, 재생 바), B(`api.pool` 요청 본문), C(리캡) |
| `src/ui/menu.ts` | `프로필 삭제` 확인 문구 1줄 | — |
| 문서 | 10장에 적은 절만 | 모두 |

### 3.3 SCHEMA_VERSION 규칙 (B와의 충돌)

- **D는 `SCHEMA_VERSION`과 `server/db.ts`를 고치지 않는다.** 표를 더하지 않으므로 올릴 까닭이 없다.
- 00-overview 5절의 규칙(표를 바꾸는 쪽이 고치기 직전 값 + 1)은 B에게만 해당한다. B가 올려도 D의 기능은 영향이 없다(사용자 데이터는 브라우저에 있고, `songs` 표는 캐시라 다시 받으면 된다).
- 구현 중에 표가 필요해 보이면 만들지 말고 멈춰서 보고한다.

### 3.4 다른 트랙에 알릴 것

- **C(리캡):** 가져온 기록까지 세려면 `app.ts`의 `history`가 아니라 `basis`(또는 D가 만드는 `counted()`)를 읽어야 한다. D 이후 `history`는 "이 앱에서 직접 누른 기록"만 뜻한다. `basis`는 지금도 `genreShares`에 쓰이는 "계산에 쓰는 기록"이다.
- **B:** `app.ts`의 `api.pool({ taste: tasteOf(profile!), history: [...history] }, …)`에서 D는 `history: [...history]`만 `history: counted()`로 바꾼다. B가 같은 객체에 다른 항목(예: 뺀 곡)을 더했으면 그대로 둔다.

---

## 4. 화면 (UX)

### 4.1 흐름

1. 프로필 메뉴 → `연동하기` → `음악 플랫폼 연동` 창. 초점은 **ListenBrainz 타일**에 간다.
2. ListenBrainz 타일(버튼)을 누르면 타일 아래에 ListenBrainz 칸이 펼쳐진다(`aria-expanded`). 초점은 사용자 이름 입력 칸(연결 전) 또는 `다시 가져오기`(연결 후)로 간다. 다시 누르면 접힌다.
3. **연결 전:** 설명, 사용자 이름 입력 칸, `들은 기록 가져오기`. 이 버튼을 누르는 것이 가져오기에 대한 명시적 동의다. 누르기 전에는 아무 요청도 없다.
4. **가져오는 중:** 입력 칸은 읽기 전용, 버튼들은 `disabled`. 끝을 모르는 진행 막대와 `ListenBrainz에서 들은 기록을 받고 노래를 찾고 있어요.` 8초 뒤 `조금 더 걸리고 있어요. 30초 안에 끝나요.` `취소` 버튼에 초점. `취소`, `닫기`, Escape, 바깥 누르기는 요청을 취소하고 아무것도 저장하지 않는다.
5. **끝:** 칸이 "연결 후" 모양으로 바뀐다: `연결한 사용자: <이름>`, 결과 문구, `마지막으로 가져온 때: 2026년 12월 26일 오후 3:04`, 버튼 `다시 가져오기`, `연동 해제`. 초점은 `다시 가져오기`. 결과 문구를 창 안의 알림 영역(`role="status"`)으로 읽어 준다. 뒤에서 추천이 새로 계산되고, 노래 모음을 다시 받는다(지금의 `refreshQuietly`가 `추천을 새로 찾았어요. …`를 알린다).
6. **실패:** 연결 전이면 입력 칸 아래 빨간 한 줄(`role="alert"`)과 `aria-invalid`, 초점은 입력 칸. 연결 후(다시 가져오기)면 결과 아래 빨간 한 줄, 초점은 `다시 가져오기`. 저장된 것은 바뀌지 않는다.
7. **연동 해제:** 누르면 그 자리에 확인 문구 `연동을 해제하면 사용자 이름과 가져온 기록 N번이 지워져요. 직접 들은 기록은 그대로예요.`와 `취소`, `해제`. 초점은 `취소`. `해제` → 사용자 이름과 가져온 기록 삭제, 칸은 연결 전 모양(입력 칸 비움), 알림 `ListenBrainz 연동을 해제했어요. 가져온 기록을 지웠어요.`, 초점은 ListenBrainz 타일. 추천과 모음이 다시 계산된다.
8. 연결된 상태로 창을 다시 열면 ListenBrainz 칸이 펼쳐져 있다.

### 4.2 타일

| 순서 | 이름 | 머리글 | 상태 줄 |
|---|---|---|---|
| 1 | ListenBrainz | `LB` | 버튼. `연결 안 됨` / `연결됨` |
| 2 | Apple Music | `A` | `준비 중` + `유료 개발자 계정 필요` |
| 3 | Spotify | `S` | `준비 중` + `Premium·앱 심사 필요` |
| 4 | YouTube Music | `Y` | `준비 중` + `공식 API 없음` |
| 5 | 멜론 | `멜` | `준비 중` + `공개 API 없음` |
| 6 | 지니 | `지` | `준비 중` + `공개 API 없음` |
| 7 | FLO | `F` | `준비 중` + `공개 API 없음` |
| 8 | 벅스 | `벅` | `준비 중` + `공개 API 없음` |
| 9 | Deezer | `D` | `준비 중` + `API 이용 막힘` |
| 10 | Last.fm | `L` | `준비 중` + `유료 Pro 계정 필요` |

- `준비 중` 타일은 지금처럼 `li.platform[aria-disabled="true"]`이고 버튼, 링크, `tabindex`가 없다. 스크린리더는 `Apple Music 준비 중 유료 개발자 계정 필요`로 읽는다.
- ListenBrainz 타일은 `li` 안의 `button.platform.platform-option`이다(`aria-expanded`, `aria-controls="connect-lb"`).
- `Api`에 `importListens`가 없으면(옛 가짜 Api) ListenBrainz도 `준비 중` + `이 서버에서는 쓸 수 없어요`로 그린다.

### 4.3 키보드와 초점

- Tab과 Shift+Tab은 창 안의 보이고 켜진 버튼과 입력 칸만 돈다(마지막 → 처음으로 감김). `[hidden]` 안의 것과 `disabled`는 건너뛴다.
- Escape: 가져오는 중이면 취소하고 창을 닫는다. 아니면 창을 닫는다. 닫으면 초점은 프로필 버튼으로 돌아간다(지금과 같다).
- 입력 칸에서 Enter는 `들은 기록 가져오기`와 같다.
- 회색 타일을 마우스로 눌러도 초점이 옮겨 가지 않는다(지금의 `mousedown` 처리 유지, 버튼은 제외).

### 4.4 입력 칸

- `<input id="connect-lb-user" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64">`, 라벨 `ListenBrainz 사용자 이름`, `aria-describedby="connect-lb-about connect-lb-problem"`.
- 브라우저에서 먼저 검사한다(`userProblem`, 5.4): 비었으면 `사용자 이름을 입력해 주세요.`, 64자 초과 `사용자 이름은 64자까지예요.`, 제어 문자·`/`·`\`가 있으면 `사용자 이름에 쓸 수 없는 글자가 있어요.` 이때는 요청하지 않는다.
- 입력하면 오류 줄과 `aria-invalid`를 지운다.

### 4.5 오류 안내 (서버가 주는 `message`를 그대로 보여 준다)

| 상황 | HTTP | `code` | 문구 |
|---|---|---|---|
| 사용자 이름 형식 | 400 | `bad_user` | `사용자 이름을 확인해 주세요.` |
| 없는 사용자 | 404 | `user_not_found` | `ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.` |
| 비공개(401·403이 오면) | 403 | `private` | `이 사용자의 들은 기록은 공개되어 있지 않아요.` |
| 이미 가져오는 중(다른 탭) | 429 | `busy` | `이미 기록을 가져오고 있어요. 끝난 뒤에 다시 시도해 주세요.` |
| 너무 많은 요청·차단(재시도 후에도) | 503 | `rate_limited` | `ListenBrainz가 지금 요청을 받지 않아요. 잠시 뒤에 다시 시도해 주세요.` |
| 연결 실패·이해 못 할 답 | 503 | `unavailable` | `ListenBrainz에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.` |
| 30초 넘음(기록 받기 전) | 503 | `timeout` | `기록을 가져오는 데 너무 오래 걸려요. 잠시 뒤에 다시 시도해 주세요.` |
| 다른 컴퓨터에서 접속 | 403 | `local_only` | `이 컴퓨터에서만 쓸 수 있어요.` |
| 이 서버가 꺼짐 | — | `offline` | `client.ts`의 `MESSAGES.offline` 그대로 |
| 이 서버가 40초 안에 답 없음 | — | `timeout` | `client.ts`의 `MESSAGES.timeout` 그대로 |

ListenBrainz는 비공개 기록 기능을 문서에 적지 않았다. 그래도 401·403을 받으면 `private`로 바꾼다.

### 4.6 결과 문구 (`resultMessage(link)`)

| 조건 (위에서부터 처음 맞는 것) | 문구 |
|---|---|
| `importedAt === null` (기록 지우기 뒤) | `가져온 기록이 없어요.` |
| `scanned === 0` | `가져올 들은 기록이 없어요.` |
| `found === 0` | `가져온 노래가 없어요. ${missed}곡은 찾지 못했어요.` |
| `missed === 0` | `${found}곡 가져왔어요.` |
| 그 밖 | `${found}곡 가져왔어요, ${missed}곡은 찾지 못했어요.` |

`degraded`가 참이면 뒤에 ` 일부는 지금 확인하지 못했어요. 나중에 다시 가져오면 더 찾을 수 있어요.`를 붙인다(`importedAt === null`일 때는 붙이지 않는다).

---

## 5. 구현 단계

순서대로 한다. 각 단계 끝에 그 단계의 테스트를 돌린다.

### 5.1 `src/api/types.ts` (SHARED, 파일 끝에 추가 + `Api`에 1줄)

파일 끝에 붙인다:

```ts
/** Music platforms whose listens can be imported (docs/impl/D-platform-connect.md). Only ListenBrainz for now. */
export type LinkPlatform = 'listenbrainz';
/** A user name on the platform: 1-64 characters after NFC and trimming, no control characters, no / or \. */
export const MAX_USER_LENGTH = 64;
export const USER_PATTERN = /^[^\p{Cc}\p{Cf}\/\\]{1,64}$/u;

/** POST /api/connect/<platform>/import with the body { user }. Nothing is stored on the server. */
export interface ImportRequest { platform: LinkPlatform; user: string }
/** One imported listen: a song of the catalog and when it was played (epoch ms, from the platform). */
export interface ImportedListen { id: string; at: number }
export interface ImportResponse {
  /** Oldest first, at most 100, the same song twice in a row only once. */
  listens: ImportedListen[];
  /** One per song in `listens`, in the order they first appear, for their names. */
  songs: SongBrief[];
  /** Different songs in `listens`. */
  found: number;
  /** Different tracks (title + main artist) among the listens considered that matched no song. */
  missed: number;
  /** Listens read from the platform (at most 300). */
  scanned: number;
  /** A lookup failed or ran out of time: some tracks were not checked. */
  degraded: boolean;
}
```

`Api` 인터페이스의 `preview?(…)` 줄 **바로 아래**에 더한다:

```ts
  /** POST /api/connect/<platform>/import. Optional so that fakes without it still fit; the screen then shows ListenBrainz as 준비 중. */
  importListens?(request: ImportRequest, signal: AbortSignal): Promise<ImportResponse>;
```

### 5.2 `server/config.ts` (SHARED, 파일 맨 끝에 추가)

```ts
// Importing listens from a music platform (docs/impl/D-platform-connect.md). No table, no stored user.
/** Listens read with one request (ListenBrainz allows up to 1000). */
export const IMPORT_SCAN = 300;
/** Matched listens handed to the browser: the history keeps 100 (MAX_HISTORY). */
export const IMPORT_MAX_LISTENS = 100;
/** Different tracks looked up by name at most, newest first. */
export const IMPORT_LOOKUPS = 100;
/** Rows per Labs acr-lookup request. */
export const ACR_BATCH = 50;
/** One import gives up after this long. */
export const IMPORT_DEADLINE_MS = 30_000;
```

### 5.3 `server/upstream.ts` (SHARED, 두 곳)

1. `class UpstreamError`의 `kind: UpstreamErrorKind;` 줄 아래에 더한다:

```ts
  /** The HTTP status of a refused request (bad-response), when there was one. */
  status?: number;
```

2. `classify`의 마지막 줄
`return { kind: 'fail', error: new UpstreamError('bad-response', \`bad-response: HTTP ${status}\`) };`
를 다음으로 바꾼다:

```ts
    const refused = new UpstreamError('bad-response', `bad-response: HTTP ${status}`);
    refused.status = status;
    return { kind: 'fail', error: refused };
```

다른 곳은 바꾸지 않는다. `test/server-upstream.test.ts`가 그대로 통과해야 한다.

### 5.4 `server/connect.ts` (OWNED, 새 파일)

아래 코드를 그대로 쓴다(주석은 영어, 코드 스타일은 기존 서버 파일과 같다). 이 코드와 5.1~5.3, 5.5, 5.6의 코드는 2026-12-26에 작업 복사본에 넣어 `npx tsc --noEmit`이 통과했고, 가짜 ListenBrainz로 id·저장소·이름 찾기, 404, 시간 초과를 확인했다(기존 `server-upstream`, `server-routes` 테스트도 통과). 테스트를 위해 `parseListens`, `trackKey`, `ConnectError`, `CONNECT_MESSAGES`를 export한다.

```ts
// Imports the public listens of a ListenBrainz user and matches them to songs of the catalog
// (docs/impl/D-platform-connect.md). Nothing about the user is stored or logged here: the user name only
// goes into the one request to ListenBrainz, and the result goes back to the browser.
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import { ID_PATTERN } from '../src/api/types.ts';
import type { ImportResponse, ImportedListen, LinkPlatform, SongBrief } from '../src/api/types.ts';
import type { Catalog } from './catalog.ts';
import { ACR_BATCH, IMPORT_DEADLINE_MS, IMPORT_LOOKUPS, IMPORT_MAX_LISTENS, IMPORT_SCAN, LABS, LB } from './config.ts';
import { coverKnown } from './covers.ts';
import type { SongRow } from './db.ts';
import { UpstreamError } from './upstream.ts';
import type { Upstream } from './upstream.ts';

export const CONNECT_MESSAGES = {
  unknownPlatform: '지원하지 않는 플랫폼이에요.',
  userNotFound: 'ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.',
  private: '이 사용자의 들은 기록은 공개되어 있지 않아요.',
  busy: '이미 기록을 가져오고 있어요. 끝난 뒤에 다시 시도해 주세요.',
  rateLimited: 'ListenBrainz가 지금 요청을 받지 않아요. 잠시 뒤에 다시 시도해 주세요.',
  unavailable: 'ListenBrainz에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  timeout: '기록을 가져오는 데 너무 오래 걸려요. 잠시 뒤에 다시 시도해 주세요.',
} as const;

/** A failure with the status and the Korean message the route sends as it is. */
export class ConnectError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ConnectError';
    this.status = status;
    this.code = code;
  }
}

/** One listen as the platform gave it, newest first. */
export interface RawListen { at: number; title: string; artist: string; mbid: string | null }

export interface ConnectService {
  importListens(platform: LinkPlatform, user: string, signal: AbortSignal): Promise<ImportResponse>;
}

export interface ConnectOptions {
  catalog: Catalog;
  upstream: Upstream;
  /** The signal that ends one import; tests give one that has already fired. */
  deadline?: (ms: number) => AbortSignal;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

/** The same track whatever the version marks or guests: "Song (Remastered)" by "A feat. B" is "song" by "a". */
export const trackKey = (title: string, artist: string) => `${plainTitle(title)}\u0000${plain(mainArtist(artist))}`;

/** GET LB/user/<name>/listens: payload.listens[], newest first. Rows without a time, a title or an artist are skipped. */
export function parseListens(answer: unknown): RawListen[] {
  if (!isRecord(answer) || !isRecord(answer.payload) || !Array.isArray(answer.payload.listens)) {
    throw new UpstreamError('bad-response', 'bad-response: listens');
  }
  const listens: RawListen[] = [];
  for (const row of answer.payload.listens as unknown[]) {
    if (!isRecord(row) || !Number.isSafeInteger(row.listened_at) || (row.listened_at as number) <= 0) continue;
    const meta = isRecord(row.track_metadata) ? row.track_metadata : null;
    const title = text(meta?.track_name);
    const artist = text(meta?.artist_name);
    if (!meta || !title || !artist) continue;
    const mapping = isRecord(meta.mbid_mapping) ? meta.mbid_mapping : {};
    const info = isRecord(meta.additional_info) ? meta.additional_info : {};
    const mbid = isId(mapping.recording_mbid) ? mapping.recording_mbid : isId(info.recording_mbid) ? info.recording_mbid : null;
    listens.push({ at: (row.listened_at as number) * 1000, title, artist, mbid });
  }
  return listens.sort((a, b) => b.at - a.at).slice(0, IMPORT_SCAN);
}

export function createConnectService({ catalog, upstream, deadline = (ms) => AbortSignal.timeout(ms) }: ConnectOptions): ConnectService {
  const { db } = catalog;
  let running = false;
  /** A song that can be used: its information has come and the service knows it. */
  const usable = (row: SongRow | undefined) => !!row && row.meta_at !== null && row.meta_missing === 0;

  /** Turns a failure of the listens request into what the user is told. */
  function refusal(error: unknown, stop: AbortSignal): ConnectError {
    if (stop.aborted) return new ConnectError(503, 'timeout', CONNECT_MESSAGES.timeout);
    if (error instanceof UpstreamError) {
      if (error.status === 404) return new ConnectError(404, 'user_not_found', CONNECT_MESSAGES.userNotFound);
      if (error.status === 401 || error.status === 403) return new ConnectError(403, 'private', CONNECT_MESSAGES.private);
      if (error.kind === 'busy' || error.kind === 'blocked') return new ConnectError(503, 'rate_limited', CONNECT_MESSAGES.rateLimited);
    }
    return new ConnectError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
  }

  /** A song of the store with the same plain title and main artist; name-only rows count too (their information is asked for later). */
  function matchLocal(title: string, artist: string): SongRow | null {
    // One word each: songs.search is plain(title) + ' ' + plain(artist), so these are substrings of it even when
    // the stored title carries a version mark ("Song (Remastered)").
    const words = [plainTitle(title), plain(mainArtist(artist))].filter((word) => word !== '');
    const key = trackKey(title, artist);
    return db.searchSongs(words, 20).find((row) => trackKey(row.title, row.artist) === key) ?? null;
  }

  /** Labs acr-lookup, ACR_BATCH rows a request. A batch that fails is left out and reported. */
  async function lookupNames(tracks: { key: string; title: string; artist: string }[], stop: AbortSignal) {
    const found = new Map<string, string>();
    let failed = false;
    for (let i = 0; i < tracks.length; i += ACR_BATCH) {
      const batch = tracks.slice(i, i + ACR_BATCH);
      try {
        const body = batch.map(({ title, artist }) => ({ artist_credit_name: artist, recording_name: title }));
        const rows = await upstream.request(`${LABS}/acr-lookup/json`, { body, priority: 'user', signal: stop });
        if (!Array.isArray(rows)) throw new UpstreamError('bad-response', 'bad-response: acr-lookup');
        for (const row of rows as unknown[]) {
          if (!isRecord(row) || !Number.isInteger(row.index) || !isId(row.recording_mbid)) continue;
          const track = batch[row.index as number];
          if (track && !found.has(track.key)) found.set(track.key, row.recording_mbid);
        }
      } catch {
        failed = true;
        if (stop.aborted) break;
      }
    }
    return { found, failed };
  }

  async function importListens(platform: LinkPlatform, user: string, signal: AbortSignal): Promise<ImportResponse> {
    if (platform !== 'listenbrainz') throw new ConnectError(404, 'unknown_platform', CONNECT_MESSAGES.unknownPlatform);
    if (running) throw new ConnectError(429, 'busy', CONNECT_MESSAGES.busy);
    running = true;
    try {
      const timer = deadline(IMPORT_DEADLINE_MS);
      const stop = AbortSignal.any([signal, timer]);
      let raw: RawListen[];
      try {
        const url = `${LB}/user/${encodeURIComponent(user)}/listens?count=${IMPORT_SCAN}`;
        raw = parseListens(await upstream.request(url, { priority: 'user', signal: stop }));
      } catch (error) {
        if (signal.aborted) throw error;
        throw refusal(error, timer);
      }
      if (raw.length === 0) return { listens: [], songs: [], found: 0, missed: 0, scanned: 0, degraded: false };

      // Different tracks, newest listen first. The newest listen that names an id gives the track its id.
      const tracks = new Map<string, { key: string; title: string; artist: string; mbid: string | null }>();
      for (const listen of raw) {
        const key = trackKey(listen.title, listen.artist);
        const track = tracks.get(key);
        if (!track) tracks.set(key, { key, title: listen.title, artist: listen.artist, mbid: listen.mbid });
        else if (!track.mbid && listen.mbid) track.mbid = listen.mbid;
      }
      let degraded = false;
      const resolved = new Map<string, string>();
      const load = async (ids: string[]) => {
        if (!ids.length) return;
        try { await catalog.loadSongs(ids, 'user', stop); } catch { degraded = true; }
      };

      // 1. The ids the platform gave.
      const named = [...new Set([...tracks.values()].flatMap((t) => (t.mbid ? [t.mbid] : [])))];
      await load(named);
      const rows = db.getSongs(named);
      for (const track of tracks.values()) if (track.mbid && usable(rows.get(track.mbid))) resolved.set(track.key, track.mbid);

      // 2. The store, by plain title and main artist. 3. Labs, by name, at most IMPORT_LOOKUPS tracks.
      const later: { key: string; id: string }[] = [];
      const ask: { key: string; title: string; artist: string }[] = [];
      for (const track of tracks.values()) {
        if (resolved.has(track.key)) continue;
        const row = matchLocal(track.title, track.artist);
        if (row && usable(row)) resolved.set(track.key, row.id);
        else if (row) later.push({ key: track.key, id: row.id });
        else if (ask.length < IMPORT_LOOKUPS) ask.push(track);
      }
      if (ask.length && !stop.aborted) {
        const { found, failed } = await lookupNames(ask, stop);
        if (failed) degraded = true;
        for (const [key, id] of found) later.push({ key, id });
      }
      await load([...new Set(later.map((entry) => entry.id))]);
      const laterRows = db.getSongs(later.map((entry) => entry.id));
      for (const { key, id } of later) if (!resolved.has(key) && usable(laterRows.get(id))) resolved.set(key, id);
      if (stop.aborted && !signal.aborted) degraded = true;
      if (signal.aborted) throw new UpstreamError('aborted', 'aborted');

      // The window: newest first, until IMPORT_MAX_LISTENS listens matched.
      const taken: ImportedListen[] = [];
      const missedKeys = new Set<string>();
      for (const listen of raw) {
        if (taken.length >= IMPORT_MAX_LISTENS) break;
        const key = trackKey(listen.title, listen.artist);
        const id = resolved.get(key);
        if (id) taken.push({ id, at: listen.at });
        else missedKeys.add(key);
      }
      const listens = taken.reverse().filter((listen, i, all) => listen.id !== all[i - 1]?.id);
      const ids = [...new Set(listens.map((listen) => listen.id))];
      const songRows = db.getSongs(ids);
      const now = catalog.now();
      const songs: SongBrief[] = ids.flatMap((id) => {
        const row = songRows.get(id);
        return row ? [{ id, title: row.title, artist: row.artist, ...(coverKnown(row, now) ? { cover: true } : {}) }] : [];
      });
      return { listens, songs, found: ids.length, missed: missedKeys.size, scanned: raw.length, degraded };
    } finally {
      running = false;
    }
  }

  return { importListens };
}
```

메모:
- `db.searchSongs(words, limit)`은 낱말마다 `LIKE`로 찾고(기호는 이스케이프), `meta_missing = 0`인 행만 준다. 이름만 아는 행(`meta_at`이 null)도 오므로 뒤에서 정보를 받아 확인한다.
- `coverKnown(row, now)`은 `server/covers.ts`에서 이미 export된다(`search.ts`가 쓰는 방식과 같다).
- 로그를 남기지 않는다. `upstream.ts`의 로그는 호스트, 상태, 시간만 적는다.
- `scripts/select.mjs`를 import하는 방식은 `server/db.ts`와 같다.

### 5.5 `server/routes.ts`와 `server/index.ts` (SHARED)

`server/routes.ts`:

1. import 추가(기존 import들 끝에):
```ts
import { CONNECT_MESSAGES, ConnectError } from './connect.ts';
import type { ConnectService } from './connect.ts';
```
그리고 기존 `import { ID_PATTERN } from '../src/api/types.ts';`를 `import { ID_PATTERN, USER_PATTERN } from '../src/api/types.ts';`로 바꾼다.

2. `Services` 인터페이스에 `connect?: ConnectService;`를 더한다(`cache?: CacheKeeper;` 뒤).

3. `export function createApi({ catalog, search, pool, preview, covers, cache }: Services)`에 `connect`를 더한다: `{ catalog, search, pool, preview, covers, cache, connect }`.

4. `route` 함수 안의 `if (path === '/api/warm') {` **바로 위에** 이 블록을 넣는다:

```ts
    const connectPath = /^\/api\/connect\/([^/]+)\/import$/.exec(path);
    if (connectPath && connect) {
      need('POST');
      if (!isLocalAddress(req.socket?.remoteAddress)) throw new HttpError(403, 'local_only', '이 컴퓨터에서만 쓸 수 있어요.');
      if (connectPath[1] !== 'listenbrainz') throw new HttpError(404, 'unknown_platform', CONNECT_MESSAGES.unknownPlatform);
      const body = await readJson(req);
      if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
      onlyKeys(body, ['user'], '요청');
      const user = typeof body.user === 'string' ? body.user.normalize('NFC').trim() : '';
      if (!USER_PATTERN.test(user)) throw bad('bad_user', '사용자 이름을 확인해 주세요.');
      try {
        return send(res, 200, await connect.importListens('listenbrainz', user, signal));
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ConnectError) throw new HttpError(error.status, error.code, error.message);
        // Never the user name: only the kind of error.
        console.error('import failed:', error instanceof Error ? error.name : 'error');
        throw new HttpError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
      }
    }
```

`server/index.ts`:
- import 추가: `import { createConnectService } from './connect.ts';`
- `createApi({ … })` 호출의 `covers, cache,` 뒤에 `connect: createConnectService({ catalog, upstream }),`를 더한다.

### 5.6 브라우저 데이터: `src/ui/listens.ts` (OWNED, 새 파일)

```ts
/**
 * The connection to a music platform and the listens imported from it (docs/impl/D-platform-connect.md).
 * Kept in tune:v3 as `link`, in this browser only. The user name goes to this computer's server, which uses it
 * for the one request to the platform and keeps nothing.
 */
import { ID_PATTERN, MAX_USER_LENGTH, USER_PATTERN } from '../api/types';
import type { ImportResponse, ImportedListen, LinkPlatform } from '../api/types';
import { MAX_HISTORY } from '../core/types';
import { isRecord } from './profile';

export interface Link {
  platform: LinkPlatform;
  /** As it was entered (NFC, trimmed). */
  user: string;
  /** Oldest first, at most 100; the same song twice in a row only once. */
  listens: ImportedListen[];
  /** When the listens were imported (ms); null after 기록 지우기 emptied them. */
  importedAt: number | null;
  found: number;
  missed: number;
  scanned: number;
  degraded: boolean;
}

/** The name as it is sent, or null when it cannot be one. */
export function cleanUser(text: string): string | null {
  const user = text.normalize('NFC').trim();
  return USER_PATTERN.test(user) ? user : null;
}

/** What is wrong with a typed name, or null. */
export function userProblem(text: string): string | null {
  const user = text.normalize('NFC').trim();
  if (!user) return '사용자 이름을 입력해 주세요.';
  if ([...user].length > MAX_USER_LENGTH) return `사용자 이름은 ${MAX_USER_LENGTH}자까지예요.`;
  return USER_PATTERN.test(user) ? null : '사용자 이름에 쓸 수 없는 글자가 있어요.';
}

const count = (value: unknown) => (Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : 0);

/** Song-id listens with a time, sorted by time, without a repeat in a row, the latest 100. */
export function cleanListens(value: unknown): ImportedListen[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((l): l is ImportedListen => isRecord(l) && typeof l.id === 'string' && ID_PATTERN.test(l.id)
      && typeof l.at === 'number' && Number.isFinite(l.at) && l.at > 0)
    .map(({ id, at }) => ({ id, at }))
    .sort((a, b) => a.at - b.at)
    .filter((l, i, all) => l.id !== all[i - 1]?.id)
    .slice(-MAX_HISTORY);
}

/** A stored link, or null when there is none or it cannot be read (that is no damage: the rest still loads). */
export function cleanLink(value: unknown): Link | null {
  if (!isRecord(value) || value.platform !== 'listenbrainz' || typeof value.user !== 'string') return null;
  const user = cleanUser(value.user);
  if (user === null) return null;
  const importedAt = typeof value.importedAt === 'number' && Number.isFinite(value.importedAt) && value.importedAt > 0 ? value.importedAt : null;
  const listens = importedAt === null ? [] : cleanListens(value.listens);
  return {
    platform: 'listenbrainz', user, listens, importedAt,
    found: count(value.found), missed: count(value.missed), scanned: count(value.scanned), degraded: value.degraded === true,
  };
}

/** The link after an import: the new listens replace the earlier ones. */
export function linkFrom(user: string, response: ImportResponse, now: number): Link {
  return {
    platform: 'listenbrainz', user, listens: cleanListens(response.listens), importedAt: now,
    found: response.found, missed: response.missed, scanned: response.scanned, degraded: response.degraded,
  };
}

/** The same connection without imported listens (기록 지우기). */
export const emptied = (link: Link): Link => ({ ...link, listens: [], importedAt: null, found: 0, missed: 0, scanned: 0, degraded: false });

/**
 * Every listen that counts, oldest first: the imported ones, then the ones pressed in this app (they count as newer:
 * they have no time, and they are what the user wants now). The same song twice in a row once; the latest 100.
 */
export function listensOf(direct: readonly string[], link: Link | null | undefined): string[] {
  const imported = link?.listens.map((listen) => listen.id) ?? [];
  return [...imported, ...direct].filter((id, i, all) => id !== all[i - 1]).slice(-MAX_HISTORY);
}
```

### 5.7 `src/ui/storage.ts` (SHARED, 네 곳)

예전 데이터 호환과 **기존 테스트를 고치지 않기 위해** `link`는 있을 때만 읽기 결과와 저장 JSON에 들어간다(없으면 키 자체가 없다).

1. import 추가: `import { cleanLink, type Link } from './listens';`
2. `export interface Saved { profile: Profile | null; history: string[]; settings: Settings; feedback?: Feedback }`
   → 끝에 `; link?: Link | null` 를 더한다. 주석 한 줄: `/** link: the connected platform and its imported listens (docs/impl/D); left out when there is none. */`
3. `export type Loaded = Saved & { feedback: Feedback; status: LoadStatus; migrated: boolean };`
   → `export type Loaded = Saved & { feedback: Feedback; link?: Link; status: LoadStatus; migrated: boolean };`
4. `load`의 마지막 `return { profile, history, settings, feedback, status, migrated: … };` 바로 위에
   `const link = version === 3 ? cleanLink(data.link) : null;` 를 넣고, return 객체에 `...(link ? { link } : {}),`를 `feedback,` 뒤에 더한다.
5. `save`의 매개변수 분해에 `link = null`을 더하고, `JSON.stringify({ version: VERSION, profile, history, settings, feedback })`를
   `JSON.stringify({ version: VERSION, profile, history, settings, feedback, ...(link ? { link } : {}) })`로 바꾼다.

`VERSION`은 3 그대로다. `erase`는 그대로(키를 지우면 `link`도 지워진다).

### 5.8 `src/api/client.ts` (SHARED, 세 곳)

1. `call`의 `init` 형식에 `timeoutMs?: number`를 더하고, `setTimeout(…, timeoutMs)`를 `setTimeout(…, init.timeoutMs ?? timeoutMs)`로 바꾼다.
2. 검사 함수(기존 `previewResponse` 아래):

```ts
const isListen = (v: unknown): v is ImportedListen => isObject(v) && isString(v.id) && ID_PATTERN.test(v.id) && isNumber(v.at) && v.at > 0;
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

function importResponse(value: unknown): ImportResponse {
  if (!isObject(value) || !isList(value.listens, isListen) || !isList(value.songs, isSongBrief) || !isCount(value.found)
    || !isCount(value.missed) || !isCount(value.scanned) || typeof value.degraded !== 'boolean') throw bad();
  return { listens: value.listens, songs: value.songs, found: value.found, missed: value.missed, scanned: value.scanned, degraded: value.degraded };
}
```
   import에 `ID_PATTERN`(값), `ImportedListen`, `ImportRequest`, `ImportResponse`(형식)를 더한다.
3. 반환 객체의 `preview(…) {…},` 뒤에 메서드:

```ts
    importListens(request: ImportRequest, signal) {
      // Reading 300 listens and matching them can take up to 30 seconds on the server.
      return call(`/api/connect/${encodeURIComponent(request.platform)}/import`,
        { method: 'POST', body: { user: request.user }, timeoutMs: timeoutMs * 2 }, signal, importResponse);
    },
```

### 5.9 `src/ui/connect.ts` (OWNED, 다시 쓰기)

공개 형식:

```ts
export interface Platform {
  id: 'listenbrainz' | 'apple-music' | 'spotify' | 'youtube-music' | 'melon' | 'genie' | 'flo' | 'bugs' | 'deezer' | 'lastfm';
  name: string;
  /** One or two letters on a plain circle. No logos or brand colours. */
  mark: string;
  /** Why it cannot be connected yet; empty for ListenBrainz. */
  why: string;
}
export const PLATFORMS: readonly Platform[]   // 4.2 표의 순서와 문구 그대로
export const CONNECT_TEXTS = { … }              // 아래 표의 문구 전부
export function resultMessage(link: Link): string   // 4.6
export interface ConnectOptions {
  returnTo: () => HTMLElement | null;
  importListens?: (request: ImportRequest, signal: AbortSignal) => Promise<ImportResponse>;
  link: () => Link | null;
  onImported: (link: Link, songs: SongBrief[]) => void;
  onDisconnect: () => void;
}
export function createConnectDialog(options: ConnectOptions): {
  el: HTMLDialogElement;
  /** `refocus` false when the page behind goes away (the profile was deleted). Cancels an import that is running. */
  close(refocus?: boolean): void;
  open(): void;
  /** Shows the stored link again when the dialog is open and no import runs (after 기록 지우기, another tab, …). */
  refresh(): void;
};
```

`CONNECT_TEXTS` (이 문구 그대로):

| 키 | 문구 |
|---|---|
| `title` | `음악 플랫폼 연동` |
| `note` | `다른 서비스에서 들은 기록을 가져와 추천에 반영해요. 지금은 ListenBrainz만 연결할 수 있어요.` |
| `listLabel` | `연동할 플랫폼` |
| `soon` | `준비 중` |
| `unsupported` | `이 서버에서는 쓸 수 없어요` |
| `off` / `on` | `연결 안 됨` / `연결됨` |
| `about` | `ListenBrainz에 공개된 최근 들은 기록 300번에서 노래를 찾아, 최근 것부터 최대 100번을 가져와요. 사용자 이름은 ListenBrainz에만 전달되고, 가져온 기록은 이 컴퓨터에만 저장돼요. ListenBrainz에는 아무것도 올리지 않아요.` |
| `label` | `ListenBrainz 사용자 이름` |
| `import` | `들은 기록 가져오기` |
| `working` | `ListenBrainz에서 들은 기록을 받고 노래를 찾고 있어요.` |
| `workingLong` | `조금 더 걸리고 있어요. 30초 안에 끝나요.` |
| `progress` | `가져오는 중` (진행 막대의 `aria-label`) |
| `cancel` | `취소` |
| `cancelled` | `가져오기를 취소했어요.` |
| `userLabel` | `연결한 사용자: ` (뒤에 `<strong>`으로 이름) |
| `when(ms)` | `` `마지막으로 가져온 때: ${new Date(ms).toLocaleString('ko-KR', { dateStyle: 'long', timeStyle: 'short' })}` `` |
| `again` | `다시 가져오기` |
| `disconnect` | `연동 해제` |
| `confirm(n)` | `` `연동을 해제하면 사용자 이름과 가져온 기록 ${n}번이 지워져요. 직접 들은 기록은 그대로예요.` `` |
| `confirmNo` / `confirmYes` | `취소` / `해제` |
| `disconnected` | `ListenBrainz 연동을 해제했어요. 가져온 기록을 지웠어요.` |
| `close` | `닫기` |

DOM 구조(`h()`만 쓴다. 문자열은 항상 텍스트 노드):

```
dialog.dialog.connect [aria-labelledby=connect-title aria-describedby=connect-text]
  h2#connect-title                         title
  p#connect-text.connect-note              note
  ul.platforms [aria-label=listLabel]
    li > button.platform.platform-option [type=button aria-expanded aria-controls=connect-lb]   (ListenBrainz, importListens가 있을 때)
         span.platform-mark[aria-hidden] "LB" · span.platform-name "ListenBrainz" · span.platform-state off|on
    li.platform[aria-disabled=true] × 9     span.platform-mark · span.platform-name · span.platform-soon "준비 중" · span.platform-why <why>
  section#connect-lb.connect-lb [hidden aria-labelledby=connect-lb-title]
    h3#connect-lb-title "ListenBrainz"
    div.connect-form                        (연결 전)
      p#connect-lb-about.field-note          about
      div.field: label[for=connect-lb-user] label · input#connect-lb-user · p#connect-lb-problem.field-error[role=alert]
      div.connect-actions: button.primary  import
    div.connect-status [hidden]             (연결 후)
      p.connect-user                         userLabel + strong(user)
      p.connect-result                       resultMessage
      p.connect-when.field-note              when(importedAt)  (importedAt null이면 hidden)
      p#connect-lb-again-problem.field-error[role=alert]
      div.connect-actions: button.secondary again · button.secondary.connect-danger disconnect
      div.connect-confirm [hidden]: p.connect-confirm-text confirm(n) · button.secondary confirmNo · button.primary confirmYes
    div.connect-progress [hidden]: progress[aria-label=progress] (value 없음) · p.connect-progress-text working · button.secondary cancel
  p#connect-live.sr-only [role=status aria-live=polite]
  div.dialog-buttons.connect-buttons: button.secondary close
```

동작(함수 단위):

- `render()`: `const current = options.link()`. 타일 상태 글자(`on`/`off`), `form.hidden = current !== null`, `status.hidden = current === null`. 연결 후면 사용자 이름(`strong`의 `textContent`), `resultMessage(current)`, `when`(없으면 `hidden`), 확인 문구 `confirm(current.listens.length)`를 쓴다. 확인 칸은 닫는다. 진행 칸은 `importing`일 때만 보인다.
- `toggleSection(open: boolean)`: `section.hidden = !open`, 타일 `aria-expanded`.
- 타일 클릭: 닫혀 있으면 열고 `render()` 뒤 초점을 입력 칸(연결 전) 또는 `다시 가져오기`(연결 후)로. 열려 있으면 닫는다(초점은 타일에 남는다).
- `say(text)`: `#connect-live`에 넣는다. 같은 문구면 끝에 `\u00a0`을 붙인다(app.ts의 `announce`와 같은 방식).
- 가져오기 시작(`start(user, from: 'form' | 'status')`):
  1. `importing = new AbortController()`. 가져오기 버튼, 다시 가져오기, 연동 해제를 `disabled`, 입력 칸 `readOnly = true`. 진행 칸 보이기, 문구 `working`, 초점 `취소`.
  2. 8000ms 타이머로 문구를 `workingLong`으로 바꾼다.
  3. `const response = await options.importListens!({ platform: 'listenbrainz', user }, mine.signal)`.
  4. 성공: 타이머 해제, `importing = null`, 버튼들 다시 켜기, `readOnly = false`, 진행 칸 숨기기, `const next = linkFrom(user, response, Date.now())`, `options.onImported(next, response.songs)`, `render()`, `say(resultMessage(next))`, 초점 `다시 가져오기`.
  5. 실패: `isAbort(error)`이거나 이미 취소된 요청이면 아무것도 하지 않는다. 아니면 4와 같이 되돌린 뒤 `render()`, `toApiError(error).message`를 `from === 'form'`이면 `#connect-lb-problem`(+ 입력 칸 `aria-invalid="true"`, 초점 입력 칸), 아니면 `#connect-lb-again-problem`(초점 `다시 가져오기`)에 쓴다.
  6. 요청마다 자기 컨트롤러를 기억해(`if (importing !== mine) return;`) 늦게 온 답을 버린다.
- `들은 기록 가져오기` 클릭과 입력 칸 Enter: `userProblem(input.value)`가 있으면 오류 줄에 쓰고 `aria-invalid`, 초점 입력 칸, 요청 없음. 없으면 `start(cleanUser(input.value)!, 'form')`.
- `다시 가져오기`: 오류 줄을 비우고 `start(options.link()!.user, 'status')`.
- `cancelImport(announce: boolean)`: `importing?.abort(); importing = null;` 타이머 해제, 버튼과 입력 칸 되돌리기, 진행 칸 숨기기, `render()`. `announce`면 `say(cancelled)`, 초점은 입력 칸(연결 전) 또는 `다시 가져오기`.
- `취소`(진행 칸): `cancelImport(true)`.
- `연동 해제` → 확인 칸 보이기, 초점 확인 칸의 `취소`. 확인 칸의 `취소` → 숨기고 초점 `연동 해제`. `해제` → `options.onDisconnect()`, 입력 칸 비우기, `render()`, `say(disconnected)`, 초점 ListenBrainz 타일.
- `close(refocus = true)`: 열려 있지 않으면 끝. 가져오는 중이면 `cancelImport(false)`. 지금 코드처럼 닫고, `refocus`면 `returnTo()?.focus()`.
- `open()`: 이미 열렸으면 끝. `render()`, `toggleSection(options.link() !== null)`, `showModal()`(없으면 `open` 속성), 초점은 ListenBrainz 버튼(없으면 `닫기`).
- `refresh()`: 닫혀 있거나 `importing`이면 끝. 아니면 `render()`.
- 키: Escape → `close()`. Tab → 4.3의 감김 처리: 늘 `preventDefault()`하고, `el.querySelectorAll('button, input')` 중 `!disabled`이고 `!closest('[hidden]')`인 것의 목록에서 다음(Shift면 이전, 끝에서 감김)에 직접 `focus()`한다(jsdom은 Tab으로 초점을 옮기지 않으므로 직접 옮겨야 테스트가 된다). `cancel` 이벤트와 바깥 누르기(지금 코드의 `getBoundingClientRect` 처리)는 그대로 `close()`.
- `ul.platforms`의 `mousedown`: `if (!(e.target as Element).closest('button')) e.preventDefault();`.
- `importListens`가 없으면 ListenBrainz도 회색 `li`(`why` = `unsupported`)로 그리고, `section`은 만들기만 하고 쓰지 않는다.

### 5.10 `src/ui/connect.css` (OWNED, 더하기만)

```css
/* ListenBrainz is a real control: shown in full, like a chosen platform in platform-menu.css. */
.connect .platform-option {
  padding: 12px 4px 10px;
  color: inherit;
  background: none;
  border: 2px solid transparent;
  border-radius: 14px;
  font: inherit;
  opacity: 1;
  filter: none;
  cursor: pointer;
}
.connect .platform-option:hover { background: var(--fill); }
.connect .platform-option[aria-expanded="true"] { background: var(--accent-pale); border-color: var(--accent-strong); }
.platforms > li:has(> .platform-option) { display: contents; }
.platform-state { padding: 0 6px; color: var(--muted); background: var(--fill); border-radius: 6px; font-size: 11px; }
.platform-why { max-width: 100%; color: var(--muted); font-size: 11px; line-height: 1.3; }

.connect-lb { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--hair); }
.connect-lb h3 { margin-bottom: 8px; font-size: 17px; }
.connect-lb .field { margin-top: 12px; }
.connect-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.connect-user strong { font-weight: 600; overflow-wrap: anywhere; }
.connect-result { margin-top: 8px; }
.connect-danger { color: var(--accent-strong); }
.connect-confirm { margin-top: 12px; padding: 12px; background: var(--fill); border-radius: 12px; }
.connect-confirm .secondary, .connect-confirm .primary { margin-top: 8px; margin-right: 8px; }
.connect-progress { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 16px; }
.connect-progress progress { width: 100%; height: 6px; accent-color: var(--accent-strong); }
.connect-progress-text { flex: 1; color: var(--muted); font-size: 14px; }

@media (max-width: 560px) {
  .connect-actions .primary, .connect-actions .secondary { flex: 1 1 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .connect-progress progress { animation: none; }
}
```

`.dialog.connect`의 `max-height`와 `overflow-y: auto`는 이미 있다. 칸이 펼쳐져도 창 안에서 스크롤된다.

### 5.11 `src/ui/app.ts` (SHARED, 이 줄들만. 고치기 직전에 다시 읽는다)

1. import:
   - `import type { Api, ApiError, PoolResponse } from '../api/types';`에 `SongBrief`를 더한다.
   - `import { emptied, listensOf, type Link } from './listens';`를 더한다.
2. `let { profile, history, settings, feedback } = loaded;` **바로 아래**:
```ts
  /** The connected platform and its imported listens (docs/impl/D-platform-connect.md); null when not connected. */
  let link: Link | null = loaded.link ?? null;
  /** Every listen that counts: the imported ones (oldest first), then the ones pressed here. At most 100. */
  const counted = () => listensOf(history, link);
```
   그리고 `let basis = history;` → `let basis = counted();`
3. `createSearch`의 `noteFor`:
```ts
    noteFor: (id) => {
      const heard = counted();
      return isRecommended(id) ? '추천 중' : id === heard.at(-1) ? '방금 들은 곡' : heard.includes(id) ? '들음' : '';
    },
```
4. `const connect = createConnectDialog(() => menu.toggle);` →
```ts
  const connect = createConnectDialog({
    returnTo: () => menu.toggle,
    importListens: api.importListens ? (request, signal) => api.importListens!(request, signal) : undefined,
    link: () => link,
    onImported: (next, songs) => changeLink(next, songs),
    onDisconnect: () => changeLink(null),
  });
```
5. `requestPool`: `history: [...history]` → `history: counted()` (같은 객체의 다른 항목은 그대로).
6. 파일 안의 모든 `basis = history;`(boot, refreshQuietly, finishSignup, settleListen, listenFailed 두 곳, storage 이벤트)를 `basis = counted();`로 바꾼다. `setHistory`의 `basis = next;`도 `basis = counted();`로 바꾼다.
7. `forget()`: `history = [];` 아래에 `link = null;`.
8. `clearHistory()`를 이렇게 바꾼다(문구와 되돌리기 방식은 그대로):
```ts
  function clearHistory(): void {
    const adjusted = hasFeedback(feedback);
    const imported = (link?.listens.length ?? 0) > 0;
    if (!history.length && !adjusted && !imported) return showNotice('지울 기록이 없어요.', '닫기');
    const before = { history, feedback, link };
    feedback = NO_FEEDBACK;
    // The connection stays; only its imported listens go, like the listens pressed here.
    if (link) link = emptied(link);
    setHistory([]);
    offerUndo(adjusted ? TEXTS.clearedAll : TEXTS.cleared, () => {
      feedback = { /* 지금 코드 그대로 */ };
      // The imported listens come back only while the same account is still connected.
      if (link && before.link && link.platform === before.link.platform && link.user === before.link.user) link = before.link;
      setHistory(history.reduce(appendListen, before.history));
      announce(`기록을 되돌렸어요. ${summary()}`);
    });
    announce(`${adjusted ? TEXTS.clearedAll : TEXTS.cleared} 5초 안에 되돌릴 수 있어요.`);
  }
```
9. `setHistory` 함수 **바로 아래**에 새 함수:
```ts
  /** After an import or a disconnect: the listens that count changed, so the results and the pool follow. */
  function changeLink(next: Link | null, songs: SongBrief[] = []): void {
    for (const brief of songs) if (!known.has(brief.id)) remember(brief);
    const before = JSON.stringify(counted());
    link = next;
    persist();
    if (!profile || !recommender) return;
    if (JSON.stringify(counted()) === before) {
      render(null);
      return;
    }
    unconfirmed = [];
    basis = counted();
    resetView();
    recalculate();
    render('adjust');
    void refreshQuietly();
  }
```
10. `render()`: `menu.update(profile.name, history.length);` → `menu.update(profile.name, counted().length);` 그리고 그 아래 줄에 `connect.refresh();`.
11. `persist()`: `save(storage, { profile, history, settings, feedback })` → `save(storage, { profile, history, settings, feedback, link })`.
12. storage 이벤트 처리:
```ts
    const changed = isFirst || JSON.stringify([tasteOf(profile!), counted()]) !== JSON.stringify([tasteOf(latest.profile), listensOf(latest.history, latest.link)]);
    ({ profile, history, settings, feedback } = latest);
    link = latest.link ?? null;
    basis = counted();
```
13. 다른 줄(`listen`, `takeBack`, `settleListen`의 `history.at(-1)` 등)은 바꾸지 않는다. 직접 누른 기록만 다루는 곳이다.

### 5.12 `src/ui/menu.ts` (SHARED, 1줄)

`'이름, 취향, 들은 기록, 계산 조절 값이 모두 지워지고 되돌릴 수 없어요.'` →
`'이름, 취향, 들은 기록(가져온 기록 포함), 연동한 사용자 이름, 계산 조절 값이 모두 지워지고 되돌릴 수 없어요.'`
(지금 이 문구를 확인하는 테스트는 없다. 바꾼 뒤 `grep -rn '계산 조절 값이 모두' test`로 다시 확인한다.)

### 5.13 추천에 미치는 영향 (구현할 것 없음, 문서에 적을 것)

- 가져온 기록은 `basis`와 노래 모음 요청의 `history`에 들어간다. 계산은 직접 들은 기록과 똑같이 한다(최근일수록 무겁게, `DECAY`).
- 순서는 "가져온 기록(시각 순) → 직접 들은 기록". 서버 모음은 최근 서로 다른 30곡만 쓰므로, 직접 들은 곡이 30곡을 넘으면 가져온 기록은 모음에 거의 영향이 없다. 가입 직후처럼 직접 들은 곡이 적을 때 가장 크게 반영된다.
- 직접 들은 곡이 없으면 그래프의 `방금 들은 곡`은 가져온 기록의 마지막 곡이다.
- 가져온 곡도 그래프에서는 `전에 들은 곡`으로 보인다(따로 표시하지 않는다).

---

## 6. 개인정보 (설계 문서 8장에 넣을 글)

설계 문서 `docs/2026-12-26-live-catalog-design.md` 8장 첫 항목 **아래에** 이 항목을 더한다:

> - **음악 플랫폼 연동(15장)을 쓴 경우에만** 사용자가 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달된다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻는다(사용자 이름은 보내지 않는다). 사용자 이름은 이 브라우저의 `tune:v3`(`link`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않는다. 가져온 기록(노래 id와 들은 시각)은 이 브라우저에만 저장되며 이 컴퓨터를 떠나지 않는다(노래 모음 요청에 노래 id로만 들어간다). **ListenBrainz에는 아무것도 올리지 않는다**(제출 API를 부르지 않는다). `연동 해제`나 `프로필 삭제`는 사용자 이름과 가져온 기록을 지우고, `기록 지우기`는 가져온 기록도 지운다. 토큰과 API 키는 받지도 저장하지도 않는다.

---

## 7. 저장 형식 (설계 문서 7.5에 넣을 글)

```ts
{ version: 3, profile, history, settings, feedback,
  link?: {                                // 연동했을 때만 있다
    platform: 'listenbrainz', user: string,
    listens: { id: string, at: number }[],  // 오래된 것부터, 최대 100, 같은 곡 연속은 한 번
    importedAt: number | null,              // 기록 지우기 뒤에는 null
    found: number, missed: number, scanned: number, degraded: boolean } }
```

- `history`는 이 앱에서 **직접** 누른 기록이다(출처 "직접"). `link.listens`가 **가져온** 기록이다(출처 "가져옴"). 계산과 모음 요청에는 `listensOf(history, link)`(가져온 것 → 직접, 최근 100번)를 쓴다.
- `link`가 없거나 읽을 수 없으면 연동하지 않은 것으로 읽는다. 손상으로 보지 않는다. `version`은 3 그대로다.

---

## 8. 서버 주소 (설계 문서 5.3에 넣을 글)

```ts
// POST /api/connect/listenbrainz/import   { user: string }  → 200 ImportResponse (src/api/types.ts)
//   이 컴퓨터(127.0.0.1, ::1)에서만. 다른 곳은 403 local_only. 다른 플랫폼은 404 unknown_platform.
//   user: NFC·앞뒤 공백 제거 후 1–64자, 제어 문자와 / \ 없음. 아니면 400 bad_user. 다른 항목이 있으면 400 unknown_field.
//   오류: 404 user_not_found, 403 private, 429 busy(한 번에 하나), 503 rate_limited | unavailable | timeout (4.5의 문구)
//   서버는 사용자 이름과 기록을 저장하지 않는다. 시간 제한 30초. 외부 요청: LB 1번, Labs 최대 2번, LB 노래 정보 최대 몇 번(100개씩)
```

맞추는 규칙(설계 문서 15장에 넣는다):

1. ListenBrainz가 준 노래 id(`mbid_mapping.recording_mbid`, 없으면 `additional_info.recording_mbid`)를 노래 정보(④)로 확인한다. 정보가 있으면(모르는 id가 아니면) 그 곡이다.
2. id가 없거나 모르는 id면, 저장소에서 `plainTitle(제목)`과 `plain(주 가수)`가 같은 노래를 찾는다.
3. 그래도 없으면 최근 곡부터 100곡까지 Labs `acr-lookup`에 50곡씩 묻는다.
4. 이름으로 찾은 곡도 노래 정보를 받아 확인한다. 못 받은 곡은 찾지 못한 곡이다.
5. 최근 기록부터 노래를 찾은 기록 100번이 될 때까지를 "살펴본 범위"로 한다. `found` = 그 안에서 찾은 서로 다른 노래 수, `missed` = 그 안에서 못 찾은 서로 다른 곡(제목 + 주 가수) 수.
6. 2–4단계의 외부 요청이 실패하거나 시간이 다 되면 그때까지 찾은 것으로 답하고 `degraded: true`.

---

## 9. 테스트

모든 서버 테스트 파일은 첫 줄에 `// @vitest-environment node`, 둘째 줄에 `import './server-setup.ts';`(실제 네트워크 차단). 사용자 이름은 `test-listener`, `<b>x</b>` 같은 가짜만.

### 9.1 `test/server-connect.test.ts` (새)

**준비(파일 안에 직접 만든다. `server-world.ts`는 고치지 않는다):**

```ts
import { createClock, createFakeFetch, gapsOf, jsonReply, htmlReply, statusReply } from './server-helpers.ts';
import { addSong, createWorld, handlerOf, sid } from './server-world.ts';
// LB 기록 한 줄
const row = (sec: number, title: string, artist: string, mbid?: string, where: 'mapping' | 'info' = 'mapping') => ({
  listened_at: sec, track_metadata: { track_name: title, artist_name: artist,
    ...(mbid && where === 'mapping' ? { mbid_mapping: { recording_mbid: mbid } } : {}),
    ...(mbid && where === 'info' ? { additional_info: { recording_mbid: mbid } } : {}) } });
function setupConnect() {
  const world = createWorld();
  const clock = createClock();
  const lb = { listens: new Map<string, unknown[]>(), reply: null as Response | null,
               acr: new Map<string, string>() /* `${artist.toLowerCase()}\u0000${title.toLowerCase()}` → id */, acrDown: false };
  const base = handlerOf(world);
  const net = createFakeFetch(clock, (call) => {
    if (world.down) return statusReply(503);
    if (world.stall.some((part) => call.url.includes(part))) return 'hang';
    const m = /\/1\/user\/([^/]+)\/listens/.exec(call.url);
    if (m) {
      if (lb.reply) return lb.reply.clone();
      const rows = lb.listens.get(decodeURIComponent(m[1]!));
      return rows ? jsonReply({ payload: { count: rows.length, listens: rows } }) : jsonReply({ code: 404, error: 'Cannot find user' }, 404);
    }
    if (call.url.includes('/acr-lookup/')) {
      if (lb.acrDown) return statusReply(503);
      return jsonReply((call.body as { artist_credit_name: string; recording_name: string }[]).flatMap((r, index) => {
        const id = lb.acr.get(`${r.artist_credit_name.toLowerCase()}\u0000${r.recording_name.toLowerCase()}`);
        return id ? [{ index, recording_mbid: id, recording_name: r.recording_name, artist_credit_name: r.artist_credit_name }] : [];
      }));
    }
    return base(call);
  });
  const logs: string[] = [];
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep, log: (line) => logs.push(line) });
  const db = openDb();
  const catalog = createCatalog({ db, upstream, now: clock.now });
  const service = createConnectService({ catalog, upstream });
  return { world, clock, lb, db, catalog, upstream, service, calls: net.calls, logs };
}
const run = (t: ReturnType<typeof setupConnect>, user = 'test-listener', signal = new AbortController().signal) =>
  t.clock.until(t.service.importListens('listenbrainz', user, signal));
```

**테스트 (이름과 확인할 것):**

| 이름 | 확인 |
|---|---|
| `parseListens reads the mapping id, then additional_info, and skips broken rows` | `parseListens`에 mapping id 행, info id 행, id 없는 행, `listened_at` 없음, 제목 빈 행을 넣으면 앞의 셋만, `at = 초 × 1000`, 최신순 |
| `parseListens throws on an answer without payload.listens` | `UpstreamError` |
| `matches by the id ListenBrainz gives and returns the listens oldest first` | world에 노래 3곡(`addSong`), 기록 4줄(그중 같은 곡 연속 2번). 결과 `listens`가 시각 오름차순, 연속 중복 하나로, `found` 3, `missed` 0, `scanned` 4, `songs` 3개(이름 포함), `degraded` false |
| `asks for 300 listens in one request with the user name encoded` | 기록 요청 1번, 주소에 `count=300`. 사용자 이름 `a b`(`lb.listens`의 키도 `a b`)로 부르면 주소에 `/user/a%20b/listens` |
| `falls back to the store by plain title and main artist` | 먼저 `addSong(world, 5, 2)` 후 `await t.clock.until(t.catalog.loadSongs([sid(5)], 'user'))`로 저장. id 없는 기록 `Song 5 (Remastered)` / `Artist 2 feat. X` → `sid(5)`. acr 요청 0번 |
| `looks the rest up by name, 50 at a time, and checks them with ④` | id 없고 저장소에도 없는 곡 60개(모두 world와 `lb.acr`에 있음) → acr 요청 2번(본문 50, 10행), 메타데이터 요청이 그 id들을 묻고, 결과 찾음 |
| `an id the metadata service does not know falls back to the name` | mapping id가 `known: false`인 노래, `lb.acr`에 다른 id → 그 다른 id로 맞춤 |
| `counts the tracks it could not find within the window` | 찾는 곡 A, B(id 있음)와 못 찾는 곡 X(두 번, 사이에 다른 곡), Y, Z(id 없음, 저장소·`lb.acr`에 없음) → `found` 2, `missed` 3 |
| `keeps the latest 100 matched listens and counts misses only inside them` | 찾는 곡 10개를 번갈아(연속 중복 없이) 150줄 + 가장 오래된 쪽에 못 찾는 곡 10줄 → `listens.length` 100, `missed` 0, `scanned` 160 |
| `an empty history answers with nothing and asks nothing else` | 기록 0줄 → 모두 0, 외부 요청은 기록 1번뿐 |
| `an unknown user is user_not_found (404)` | `ConnectError`, status 404, code `user_not_found` |
| `401 and 403 are private` | `lb.reply = jsonReply({}, 401)` → 403 `private` |
| `a bot block or lasting 429 is rate_limited` | `lb.reply = htmlReply()` → 503 `rate_limited`. 429(재시도 다 실패)도 `rate_limited` |
| `a service that is down is unavailable` | `world.down = true` → 503 `unavailable` |
| `a deadline before the listens arrive is timeout` | `createConnectService({ catalog, upstream, deadline: () => AbortSignal.abort() })` → 503 `timeout` |
| `when the name lookup fails the matched listens still come, degraded` | `lb.acrDown = true`, id 있는 곡 2 + 이름만 있는 곡 1 → 2곡, `degraded` true |
| `one import at a time` | 첫 요청을 기다리게(`world.stall = ['/listens']`) 하고 둘째 → 429 `busy`. 첫 요청 취소 뒤 셋째는 진행된다 |
| `keeps 1.1 s between requests to api.listenbrainz.org` | `gapsOf(calls, 'api.listenbrainz.org')` 모두 ≥ 1100 |
| `never writes the user name into logs or messages` | 사용자 이름 `test-listener`로 성공 1번, 없는 사용자 1번. `logs.join()`과 오류 `message`에 `test-listener`가 없다 |

**주소 테스트(같은 파일, 아래 `describe`):** `test/server-routes.test.ts`의 `call()` 함수를 복사해 쓴다(그 파일은 고치지 않는다). `setup({ genreSeeds: {}, auto: true })`(server-world)로 catalog를 만들고, `connect`에는 가짜 서비스를 넣는다:

```ts
const fake: ConnectService & { users: string[] } = { users: [], async importListens(_p, user) {
  fake.users.push(user);
  if (user === 'nobody') throw new ConnectError(404, 'user_not_found', CONNECT_MESSAGES.userNotFound);
  return { listens: [{ id: sid(1), at: 1000 }], songs: [{ id: sid(1), title: 'Song 1', artist: 'Artist 1' }], found: 1, missed: 0, scanned: 1, degraded: false };
} };
```

| 이름 | 확인 |
|---|---|
| `imports for a good user name, trimmed and NFC` | `POST /api/connect/listenbrainz/import {"user":"  test-listener "}` → 200, 본문 모양, `fake.users` 마지막이 `test-listener` |
| `refuses bad names` | `""`, `"a/b"`, `"a\\b"`, 65자, `"a\u0007"`, 숫자 → 400 `bad_user` |
| `refuses extra fields` | `{"user":"x","name":"y"}` → 400 `unknown_field` |
| `unknown platform is 404 and GET is 405` | `/api/connect/spotify/import` → 404 `unknown_platform`; GET → 405 |
| `passes the service's error on` | `nobody` → 404 `user_not_found`, 메시지 그대로 |
| `answers only this computer` | `server-cache.test.ts` 463행처럼 가짜 `req`(`socket.remoteAddress: '192.168.0.5'`)로 → 403 `local_only` |
| `needs JSON` | `Content-Type: text/plain` → 415 |

### 9.2 `test/ui-listens.test.ts` (새, jsdom 아님 — 첫 줄 없음)

| 이름 | 확인 |
|---|---|
| `listensOf puts imported listens before direct ones, once in a row, the latest 100` | `listensOf([c, d], link([a, b]))` = `[a, b, c, d]`; `listensOf([b], link([a, b]))` = `[a, b]`; 가져온 80 + 직접 50 → 길이 100이고 마지막 50이 직접 |
| `listensOf without a link is the direct history` | `null`, `undefined` |
| `cleanLink reads a good link and drops what it cannot use` | 잘못된 id, `at` 0·음수·문자열 행은 빠짐, 시각 순 정렬, 연속 중복 하나, 101개 → 100개 |
| `cleanLink is null for another platform, a bad user or garbage` | `'lastfm'`, `user: ''`, `user: 'a/b'`, `[]`, `'x'`, `null` |
| `cleanLink keeps the user but no listens after 기록 지우기` | `importedAt: null` → `listens` [] |
| `userProblem says what is wrong` | 빈 칸·공백 → `사용자 이름을 입력해 주세요.`, 65자 → `사용자 이름은 64자까지예요.`, `a/b` → `사용자 이름에 쓸 수 없는 글자가 있어요.`, `test-listener` → null |
| `tune:v3 without a link loads as before` | `load()`에 `{ version: 3, profile, history: [a], settings: {} }` → 결과에 `link` 키가 없다, `status: 'ok'`, history 그대로 |
| `a damaged link does not damage the rest` | `link: 'oops'` → `status: 'ok'`, `link` 없음, profile과 history 그대로 |
| `save writes the link only when there is one` | `save(…, { …, link: null })` → JSON에 `link` 키 없음; 링크가 있으면 그대로 저장되고 `load()`로 같은 값 |
| `an older version (v2) never has a link` | v2 데이터에 `link`를 넣어도 읽기 결과에 없다 |

`load`/`save`는 `test/ui-storage.test.ts`의 `box()` 같은 메모리 저장소로 시험한다(그 파일의 함수를 복사해 쓰고, 그 파일은 고치지 않는다).

### 9.3 `test/ui-client-connect.test.ts` (새)

`test/ui-client.test.ts`의 `client()` 함수를 복사해 쓴다.

| 이름 | 확인 |
|---|---|
| `posts the user to the platform's import address` | 주소 `/api/connect/listenbrainz/import`, 방법 POST, 본문 `{"user":"test-listener"}`(platform은 본문에 없음) |
| `checks the shape of the answer` | 잘못된 id, `found: -1`, `degraded` 없음 → `bad_response` |
| `passes the server's error on` | 404 `{error:{code:'user_not_found',message:'…'}}` → 같은 code와 message |
| `waits twice the usual time` | 가짜 시계, `client(…, 100)`: 150ms에는 아직, 200ms 넘으면 `timeout` |

### 9.4 `test/ui-connect.test.ts` (다시 쓰기)

지금 파일의 머리(`vi.mock` 부분, `dialog`, `openConnect`)는 그대로 둔다. 가짜 Api에 메서드를 붙이는 도우미:

```ts
function withImport(api = fakeApi()) {
  const calls: { request: ImportRequest; signal: AbortSignal; resolve: (r: ImportResponse) => void; reject: (e: unknown) => void }[] = [];
  api.importListens = (request, signal) => new Promise((resolve, reject) => {
    calls.push({ request, signal, resolve, reject });
    signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')));
  });
  return { api, calls };
}
const answer = (ids: string[], extra: Partial<ImportResponse> = {}): ImportResponse => ({
  listens: ids.map((id, i) => ({ id, at: 1_700_000_000_000 + i * 1000 })),
  songs: ids.map((id) => ({ id, title: `곡 ${id.slice(-2)}`, artist: '가수' })), found: new Set(ids).size, missed: 0, scanned: ids.length, degraded: false, ...extra });
```

시작은 `save({ history })` 뒤 `start(true, api)`(ui-stub의 함수들).

| 이름 | 확인 |
|---|---|
| `sits right after 내 취향 보기 and focuses the ListenBrainz tile` | 메뉴 순서, 제목, `#connect-text`가 새 `note`, 초점이 ListenBrainz 버튼 |
| `shows ListenBrainz as the only control and nine tiles with a reason` | 타일 이름 순서(4.2), `준비 중` 타일 9개는 `aria-disabled`, 버튼·링크·`tabindex`·`img` 없음, 각 `why` 문구, 눌러도 `fetch`와 api 호출 없음 |
| `without importListens ListenBrainz is 준비 중 too` | `fakeApi()` 그대로 → 10개 모두 회색, 버튼은 `닫기`뿐 |
| `pressing the tile opens the section and sends nothing` | `aria-expanded` true, 입력 칸에 초점, `calls` 0 |
| `an empty or bad name is refused before asking` | 빈 칸 → `사용자 이름을 입력해 주세요.`, `aria-invalid`, `calls` 0; `a/b` → 글자 오류 |
| `imports, shows the result and saves the link` | 이름 입력 → 버튼 → `calls[0].request` = `{ platform: 'listenbrainz', user: 'test-listener' }`; 진행 칸 보임, 버튼 `disabled`, 초점 `취소`; `answer([S.s05, S.s06, S.s05], { missed: 2 })`로 답 → 결과 `2곡 가져왔어요, 2곡은 찾지 못했어요.`, `#connect-live` 같은 문구, `연결한 사용자: test-listener`, 초점 `다시 가져오기`, `stored().link.user`와 `listens` |
| `imported listens go first into the pool request and the menu count` | 직접 기록 `[S.s02]`로 시작 → `answer([S.s05, S.s06])`로 가져온 뒤 마지막 pool 요청의 `history`가 `[S.s05, S.s06, S.s02]`, 메뉴 숫자 3 |
| `the user name is shown as text` | 이름 `<b>x</b>` → `strong.textContent`가 그대로, `strong` 안에 `b` 요소 없음 |
| `says when it takes long` | 가짜 타이머, 8초 뒤 `조금 더 걸리고 있어요. 30초 안에 끝나요.` |
| `shows each error under the field and keeps nothing` | `reject({ code: 'user_not_found', message: '…' })` → 그 문구, 입력 칸 초점, `stored().link` 없음; `offline` 객체(ui-stub)도 같은 방식 |
| `cancel, Escape and closing abort the import` | `취소` → `calls[0].signal.aborted`, `가져오기를 취소했어요.`, 저장 없음; 다시 시작 후 Escape → 창 닫힘, abort; 늦게 온 답(`resolve`)은 무시 |
| `re-import replaces the listens; a failure keeps the old ones` | 두 번째 `다시 가져오기`가 다른 id로 답 → 저장된 `listens`가 새 것만; 셋째 실패 → 오류 줄, 저장 그대로 |
| `disconnect asks first, then forgets the user and the listens` | `연동 해제` → 확인 문구에 `N번`, `취소`면 그대로; `해제` → `stored().link` 없음, 마지막 pool 요청에 가져온 id 없음, 초점 ListenBrainz 타일, `ListenBrainz 연동을 해제했어요. 가져온 기록을 지웠어요.` |
| `opens expanded when connected` | 저장된 `link`로 시작 → 창 열면 칸 펼침, `연결됨` |
| `기록 지우기 clears imported listens too, and 되돌리기 brings them back` | 메뉴 `기록 지우기` → `stored().link.listens` [], `importedAt` null, 창에 `가져온 기록이 없어요.`; `되돌리기` → 원래 listens |
| `프로필 삭제 removes the link` | 삭제 후 `localStorage.getItem(STORAGE_KEY)`가 null |
| `Tab stays inside the dialog` | 마지막 컨트롤에서 Tab → 첫 컨트롤, 첫 컨트롤에서 Shift+Tab → 마지막. 숨은 칸의 버튼은 건너뜀 |
| `Escape, 닫기 and the backdrop close it` | 지금 파일의 두 테스트를 그대로 옮긴다(초점이 프로필 버튼으로) |

---

## 10. 문서 갱신

| 문서 | 고칠 곳 |
|---|---|
| `README.md` | ① 주요 기능 표 끝에 한 줄: `\| 음악 플랫폼 연동 \| ListenBrainz 사용자 이름으로 공개된 들은 기록을 가져와 추천에 반영합니다(최근 100번). 다른 플랫폼은 준비 중입니다 \|` ② 개인정보의 둘째 항목 끝에 `연동하면 ListenBrainz 사용자 이름이 ListenBrainz에만 전달됩니다.`를 붙인다(00-overview 규칙 9의 예외: 개인정보 문장이 틀리게 되므로) |
| `docs/user-guide.md` | ① `## 미리듣기` 절 **뒤에** `## 음악 플랫폼 연동` 절: 4.1 흐름, 4.2 표(이유 포함), 4.6 결과 문구, 5.13 추천 영향, 오류 표 요약 ② "인터넷이 필요한 때와 밖으로 나가는 정보"에 6장의 내용을 한 항목으로 ③ `## 저장` 첫 항목에 `연동 정보(사용자 이름과 가져온 기록)`를 더함, `기록 지우기`·`프로필 삭제`가 연동 기록을 어떻게 하는지 한 줄 |
| `docs/2026-12-26-live-catalog-design.md` | ① 2.1 표: Last.fm 줄을 `제외 \| 2026-12 약관상 API에 유료 Pro 계정이 필요하고 임시 저장만 허락한다`로, ListenBrainz 줄 아래 `ListenBrainz 사용자 기록 \| 연동에만 사용 \| 15장` 추가 ② 4장 끝에 `연동은 새 표를 만들지 않는다. 사용자 이름과 가져온 기록은 브라우저에만 있다(7.5, 15장).` ③ 5.3에 8장의 주소 블록 ④ 7.5에 7장의 저장 형식과 설명 ⑤ 8장에 6장의 항목 ⑥ 맨 끝에 `## 15. 음악 플랫폼 연동` 절: 1장 결정 표, 2장 확인 표(출처), 8장 맞추는 규칙, 5.13 추천 영향 |
| `docs/backlog.md` | ① 맨 위 문단과 6번 줄: `음악 플랫폼 연동 (ListenBrainz 구현됨, 나머지 준비 중)` ② 6절 제목을 `(ListenBrainz 구현됨)`으로, "지금 있는 것"을 새 상태로, 플랫폼 표를 2장 표로 바꾸고 확인일 적기 ③ 남은 일: Last.fm(사용자가 Pro 계정과 키를 가진 경우만, 약관의 임시 저장 조건 검토 필요), Spotify·Apple Music(유료 계정·심사), 더 많은 기록(전체 기록 내보내기 파일 가져오기)은 후보로 |
| `docs/2026-12-26-work-log.md` | 새 절 `## D. 음악 플랫폼 연동 (2026-12-26)`: 바꾼 파일, 결정(1장 표 요약), 확인 결과(테스트 수, 실제 확인한 시간과 개수만), 다르게 한 점, 남은 것 |

문서에 실제 사용자의 노래 제목이나 사용자 이름을 적지 않는다.

---

## 11. 확인 방법

```bash
cd /Users/jiwonhan/git/tune
npx vitest run test/server-connect.test.ts test/ui-listens.test.ts test/ui-client-connect.test.ts test/ui-connect.test.ts
npm test            # 전체(약 15초). 42 + 3 = 45개 파일 모두 통과
npx tsc --noEmit
npm run build
```

**실제 서버 확인(선택, 1분 안쪽, 요청 3~8번):**

```bash
D=$(mktemp -d)
PORT=5404 DATA_DIR="$D" node --disable-warning=ExperimentalWarning server/index.ts --dev > "$D/server.log" 2>&1 &
echo $! > "$D/pid"; sleep 4
# 없는 사용자 → 404 user_not_found
curl -s -m 45 -X POST -H 'Content-Type: application/json' -d '{"user":"zz-no-such-user-q9x7"}' http://127.0.0.1:5404/api/connect/listenbrainz/import
# 잘 알려진 공개 계정(ListenBrainz를 만든 사람의 공개 계정 "rob") 한 번만. 개수만 출력한다
curl -s -m 45 -X POST -H 'Content-Type: application/json' -d '{"user":"rob"}' http://127.0.0.1:5404/api/connect/listenbrainz/import \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log(r.error??{listens:r.listens.length,found:r.found,missed:r.missed,scanned:r.scanned,degraded:r.degraded})})'
grep -c 'rob\|zz-no-such' "$D/server.log"   # 0이어야 한다 (사용자 이름이 로그에 없음)
kill "$(cat "$D/pid")"; rm -rf "$D"
```

- 위 공개 계정 말고 다른 실제 사용자 이름은 쓰지 않는다. 두 번 넘게 부르지 않는다.
- 브라우저 확인(선택): 같은 방식으로 5404를 띄워 `http://127.0.0.1:5404`에서 가입 → `연동하기` → 없는 사용자 이름으로 오류 문구 확인 → 키보드만으로 창 안 이동 확인. 끝나면 그 pid를 끈다.
- 결과(걸린 시간, 개수)는 작업 로그에 적는다. 노래 제목은 적지 않는다.

---

## 12. 하지 말 것

- git commit, push, branch, PR.
- Last.fm, Spotify, Apple Music, Deezer 등 다른 플랫폼 연결 코드. `LASTFM_API_KEY` 등 키 읽기. OAuth, 콜백 주소, 토큰 저장.
- 화면 긁기, 비공식 API, `lb-radio`·`stats`·`top-recordings-for-artist` 호출, ListenBrainz `metadata/lookup`(토큰 필요), **ListenBrainz에 기록 제출**(`submit-listens` 등 쓰기 API).
- 사용자 이름을 서버에 저장하거나, `console.log`·`console.error`·오류 메시지·URL 쿼리(우리 서버 주소)에 넣기. 사용자 이름은 요청 본문으로만 보낸다.
- `SCHEMA_VERSION` 변경, `server/db.ts` 변경, 새 SQLite 표.
- `server/upstream.ts`의 간격·재시도·차단 감지 바꾸기(5.3의 `status` 두 곳만). `HOST_GAP_MS`에 새 호스트 넣기(기본 1.1초면 된다).
- `MAX_HISTORY`(100)나 `PoolRequest`의 한도 바꾸기. 가져온 기록 자동 동기화(주기적 가져오기).
- `connect.css`의 기존 규칙 지우기(`platform-menu`가 쓴다). 로고·브랜드 색.
- `test/server-world.ts`, `test/ui-stub.ts`, `test/server-routes.test.ts`, `test/ui-storage.test.ts`, `test/ui-client.test.ts` 고치기(필요한 함수는 복사해서 쓴다).
- 5173 포트 쓰기, 남이 띄운 서버 끄기, 1분 넘는 명령.
