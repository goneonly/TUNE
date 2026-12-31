# 전체 노래 실시간 추천 설계

작성일: 2026-12-26 · 대상: 이 문서를 읽고 바로 구현할 AI 에이전트

**목표:** 지금은 미리 저장한 149곡(`src/data/songs.json`)으로만 추천한다. 이를 MusicBrainz와 ListenBrainz API에서 노래를 불러와, **등록된 어떤 노래든 검색하고 듣고 추천받는** 시스템으로 바꾼다.

**핵심 방법:** 전체 노래를 한꺼번에 받지 않는다. 사용자의 취향과 들은 곡 **주변의 노래 최대 150곡("노래 모음", pool)을 그때그때 모아** 기존 추천 계산과 그래프에 넣는다. 노래를 들을 때마다 모음이 그 노래 쪽으로 옮겨 간다.

## 0. 구현하는 에이전트에게

1. **먼저 읽을 것:** `README.md`, `docs/2026-12-25-tune-design.md`(계산), `docs/2026-12-25-onboarding-taste-design.md`(가입과 취향), `src/core/types.ts`. 서로 다르면 가장 최근 문서(이 문서)를 따른다.
2. **시작 조건:** `src/ui/signup.ts`와 `src/core/taste.ts`가 있어야 한다. 없으면 가입 기능이 아직 적용되지 않은 것이므로 멈추고 사용자에게 알린다. `npm test`와 `npm run build`가 통과하는 상태에서 시작한다.
3. **11장의 순서대로** 진행한다. 단계마다 적힌 확인을 통과한 뒤 다음으로 넘어간다.
4. 여기 적힌 상수, 주소, 형식은 2026-12-26에 실제로 호출하거나 실험해 정했다. 이유 없이 바꾸지 않는다. 실제 응답이 문서와 다르면 추측하지 말고, 달라진 점을 보고한다.
5. **하지 말 것**
   - git 커밋, 푸시, PR 생성. 사용자가 직접 한다.
   - "Verifying your browser" 같은 **자동 접속 차단을 우회하는 것**(2.3). User-Agent를 브라우저처럼 꾸미는 것도 포함한다.
   - 요청 속도 제한(5.1)을 완화하거나 여러 요청으로 나누어 피하는 것.
   - 이메일 등 개인정보를 코드, 로그, 요청 헤더에 넣는 것.
   - 자동 테스트에서 실제 API를 부르는 것. 실제 호출은 `npm run smoke`에서만 한다.
   - 런타임 의존성 추가. 개발 의존성은 `@types/node`만 추가한다.

## 1. 범위

**한다**
- MusicBrainz에 등록된 노래와 가수를 검색하고, 고르면 들은 곡으로 기록하고, 그 주변으로 그래프와 추천을 만든다.
- 가입할 때 데이터에 없던 가수도 검색해 고를 수 있다.
- 한 번 받은 정보는 컴퓨터에 저장해 다음부터 빠르게 쓴다. 인터넷이 끊겨도 저장된 노래로 동작한다.

**하지 않는다:** 노래 재생, 앨범 표지, 실제 계정과 로그인, 인터넷 공개 배포, 여러 사용자, 상업적 이용(태그 라이선스가 CC BY-NC-SA 3.0이다).

**바뀌지 않는다:** 추천 공식(6장의 두 가지 수정 제외), 그래프 모양과 조작, 점수 내역 5단계, 슬라이더, 옛 공식 비교, 디자인.

## 2. 사용할 API

### 2.1 고른 것과 고르지 않은 것

| 서비스 | 결정 | 이유 |
|---|---|---|
| ListenBrainz Labs | **사용** | 키 없이 "함께 들은 노래"를 준다. 추천의 핵심 데이터 |
| ListenBrainz API | **사용** | 태그, 발매일, 가수, 청취 수를 묶음으로 준다 |
| MusicBrainz API | **제한적으로 사용** | 가수 검색과 가수별 노래. 자주 503을 내므로 재시도가 필수 |
| [Spotify](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security) | 제외 | 개발 모드에 Premium이 필요하고 사용자가 5명까지다. [검색 결과도 10개까지](https://developer.spotify.com/documentation/web-api/references/changes/february-2026) |
| [Deezer](https://developers.deezer.com/termsofuse) | 제외 | 약관이 데이터베이스 구축과 AI에 쓰는 것을 금지한다 |
| Last.fm | 제외 | 2026-12 약관상 API에 유료 Pro 계정이 필요하고 임시 저장만 허락한다 |
| ListenBrainz 사용자 기록 | 연동에만 사용 | 17장 |
| iTunes Search | 제외 | 유사곡 데이터가 없다. 한국 스토어에서 `밤편지` 검색 결과가 0개였다 |

### 2.2 호출할 주소

모든 요청에 `User-Agent: tune/0.2`를 넣는다. 환경변수 `CONTACT`가 있으면 ` (값)`을 붙인다.

```
LABS = https://labs.api.listenbrainz.org
LB   = https://api.listenbrainz.org/1
MB   = https://musicbrainz.org/ws/2
```

**① 노래 검색** — `POST LABS/recording-search/json`, 본문 `[{"query":"supernova aespa"}]`
→ `[{ recording_mbid, recording_name, artist_credit_name, release_name, … }]`, **최대 10개**. 없으면 `[]`.

**② 함께 들은 노래** — `POST LABS/similar-recordings/json`
본문 `[{"recording_mbids":["<id>"],"algorithm":"session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30"}]`
→ `[{ recording_mbid, recording_name, artist_credit_name, score, reference_mbid, … }]`, 약 100개까지. 데이터가 없거나 모르는 id면 `[]`. **반드시 한 곡씩** 부른다. 여러 곡을 묶으면 오류 없이 행이 빠진다.

**③ 비슷한 가수** — `POST LABS/similar-artists/json`
본문 `[{"artist_mbids":["<id>"],"algorithm":"session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30"}]`
→ `[{ artist_mbid, name, score, … }]`, 최대 100개, 점수 내림차순.

**④ 노래 정보** — `POST LB/metadata/recording/`, 본문 `{"recording_mbids":[…100개 이하],"inc":"tag artist release"}`
→ id를 키로 하는 객체. **모르는 id는 키가 없다.** 쓰는 값:
```
recording.name, recording.first_release_date ("2022-12-19", 없을 수 있음)
artist.name (전체 표기), artist.artists[] = { artist_mbid, name, area }
tag.recording[], tag.artist[] = { tag, count, genre_mbid? }
tag.release_group[] = { tag, count, genre_mbid? }   앨범(발매 그룹)의 태그
recording.rels[] = { artist_mbid, artist_name, type, instrument? }   참여 가수 (vocal·instrument·performer만 쓴다)
```

**⑤ 청취 수** — `POST LB/popularity/recording`, 본문 `{"recording_mbids":[…1000개 이하]}`. 빈 배열은 400이다.
→ `[{ recording_mbid, total_listen_count, total_user_count }]`, 모르면 값이 null.

**⑥ 가수 검색** — `GET MB/artist?fmt=json&limit=5&query=<검색어>`
→ `{ artists: [{ id, name, score, country, tags }] }`. 별명도 찾는다(`아이유` → IU, `실리카겔` → Silica Gel).

**⑦ 가수의 노래** — `GET MB/recording?fmt=json&limit=100&query=<아래>`
```
arid:<가수 id> AND status:official AND primarytype:(album OR single OR ep) AND NOT secondarytype:(live OR remix OR compilation)
```
→ `{ count, recordings: [{ id, title, "artist-credit": [{ name, artist: { id, name } }] }] }`. 인기순이 아니므로 ⑤로 청취 수를 받아 정렬한다. 결과가 0개면 `arid:<가수 id>`만으로 다시 부른다.

### 2.3 쓰면 안 되는 주소

`LB/stats/user/<이름>/recordings`는 2026-12-26에 다시 확인하니 JSON이 와서 연동한 리캡에만 쓴다(19장). 막히면 그 주소만 10분 쉬고 우회하지 않는다. `LB/lb-radio/*`, 그 밖의 `LB/stats/*`, `LB/popularity/top-recordings-for-artist/*`는 문서에는 있지만, 부르면 상태 200과 함께 **"Verifying your browser" HTML**이 온다. 자동 접속을 막는 것이므로 쓰지 않는다. 가수의 인기곡은 ⑦+⑤로 대신한다.

### 2.4 측정한 사실 (설계의 근거)

| 사실 | 설계에 준 영향 |
|---|---|
| MusicBrainz는 요청의 절반쯤을 503으로 거절했다. 1–4번 재시도하면 대부분 됐다 | 입력 중 노래 검색에 쓰지 않는다. 항상 재시도한다 |
| Labs 검색은 `제목 + 가수`를 잘 찾지만(0.3–1.1초), `아이유`처럼 가수만 넣거나 `creep`처럼 흔한 제목만 넣으면 못 찾는다 | 저장된 노래, Labs, 가수 검색을 합치고 청취 수로 정렬한다 |
| 샘플에 없던 APT., Supernova, Karma Police로도 약 3–5초 만에 88–150곡 모음과 추천이 나왔다 | 필요할 때 모으는 방식이 가능하다 |
| 비아이돌 한국 노래 9곡 모두 유사곡 0개. 태그는 가수 태그 1개가 대부분. 앨범 태그와 참여 가수는 ④ 응답에 이미 있었다 | 앨범 태그·참여 가수·가수 관계 선 ('비아이돌 한국 노래의 근거' 장) |
| 샘플 149곡 안에서 가상 사용자 120명으로 실험: 유사곡 목록을 들은 곡 것만 받아도 추천 5곡 중 62%가 전부 받았을 때와 같다. 10개 더 받으면 68%, 30개 더 받아도 68%다 | 먼저 보여주고, 나머지는 뒤에서 10개까지만 더 받는다 |
| 일부만 받은 상태에서는 원래 정규화보다 **청취 수로 나누는 것**이 안정적이다(68% 대 64%). 추천곡의 인기도도 오르지 않았다 | 6.1 |
| 가수당 제한이 없으면 5곡 중 3–4곡이 한 가수였다. 3곡으로 제한하니 5곡의 가수가 모두 달랐다 | 가수당 3곡 |
| 한국 노래 12곡 중 "함께 들은" 데이터가 있는 것은 4곡이었다(아이돌 노래와 APT., Love wins all) | 없는 노래는 가수를 거쳐 잇는다(5.4의 다리 놓기) |

## 3. 구조

```
브라우저                                 내 컴퓨터의 서버 (Node 24, 프로세스 1개)
┌──────────────────────────┐            ┌─────────────────────────────────┐
│ src/ui   화면            │  /api/*    │ routes → pool, search           │
│ src/core 추천 계산       │ ─────────▶ │        → catalog ─ SQLite       │
│ src/api  서버 호출       │ ◀───────── │        → sources ─ upstream ────┼─▶ ListenBrainz
└──────────────────────────┘  노래 모음 └─────────────────────────────────┘   MusicBrainz
```

- **추천 계산은 계속 브라우저에서** 한다. 서버는 노래를 모으기만 한다. 슬라이더와 비교는 서버를 부르지 않는다.
- **서버가 필요한 까닭:** 탭이 여러 개여도 속도 제한을 지키고, 받은 정보를 함께 저장해 쓰고, 규정에 맞는 User-Agent를 보내기 위해서다.
- 서버는 `127.0.0.1`에서만 연다. 개발 중에는 같은 프로세스가 Vite를 미들웨어로 실행하므로 명령 하나로 끝난다.
- 서버 코드는 Node 24의 타입 제거 기능으로 `.ts`를 바로 실행한다. `enum`, `namespace`, 생성자 매개변수 속성은 쓸 수 없다.

### 3.1 파일

| 파일 | 역할 |
|---|---|
| `server/index.ts` | HTTP 서버, Vite 연결 또는 `dist` 제공 |
| `server/config.ts` | 5장의 모든 상수 |
| `server/upstream.ts` | 외부 요청: 속도 제한, 우선순위, 재시도, 차단 감지 |
| `server/sources.ts` | 2.2의 ①–⑦을 함수로. 응답 형식 검사 |
| `server/db.ts` | SQLite 열기, 표 만들기, 읽기/쓰기 |
| `server/catalog.ts` | "저장된 것이 있으면 쓰고 없으면 받기" |
| `server/pool.ts` | 노래 모음 만들기 (5.4) |
| `server/search.ts` | 검색 (5.5) |
| `server/routes.ts` | 주소 연결, 입력 검사 |
| `server/data/bootstrap.json` | 처음부터 들어 있는 노래 (4.2). 저장소에 포함한다 |
| `scripts/build-bootstrap.ts` | 위 파일 생성 |
| `scripts/smoke.ts` | 실제 API로 하는 1분짜리 점검 |
| `src/api/types.ts` | 서버와 화면이 함께 쓰는 형식 |
| `src/api/client.ts` | 화면에서 서버를 부르는 함수 |
| `src/data/artist-ids.json` | 가수 이름 → id. 예전 프로필을 옮길 때만 쓴다 (7.5) |

`src/data/songs.json`은 `test/fixtures/songs.json`으로 옮긴다. 화면 코드가 더는 불러오지 않아야 한다. `scripts/collect.mjs`의 출력 경로도 함께 바꾼다. `scripts/select.mjs`의 `chooseTags`, `plain`, `plainTitle`, `mainArtist`, `regionOf`는 서버가 그대로 가져다 쓴다.

### 3.2 설정 변경

```jsonc
// package.json
"engines": { "node": ">=24" },
"scripts": {
  "dev": "node --disable-warning=ExperimentalWarning server/index.ts --dev",
  "start": "node --disable-warning=ExperimentalWarning server/index.ts",
  "build": "tsc --noEmit && vite build",
  "test": "vitest run",
  "typecheck": "tsc --noEmit",
  "collect": "node scripts/collect.mjs",
  "bootstrap": "node scripts/build-bootstrap.ts",
  "smoke": "node --disable-warning=ExperimentalWarning scripts/smoke.ts"
}
// tsconfig.json: 추가
"allowImportingTsExtensions": true, "erasableSyntaxOnly": true, "types": ["vite/client", "node"]
"include": ["src", "test", "server", "scripts/*.ts", "vite.config.ts"]
// .gitignore: 추가
.data/
```

`preview`는 없앤다. Node가 `src/core`를 직접 읽을 수 있도록 `src/core/*.ts` 안의 상대 경로 import를 모두 `'./graph'` → `'./graph.ts'` 형태로 바꾼다. Vite와 Node 양쪽에서 동작하는 것을 확인했다.

### 3.3 서버 시작 코드 (동작 확인됨)

```ts
import http from 'node:http';
const server = http.createServer();
if (process.argv.includes('--dev')) {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ appType: 'spa', server: { middlewareMode: true, hmr: { server } } });
  server.on('request', (req, res) => req.url?.startsWith('/api/') ? handleApi(req, res) : vite.middlewares(req, res));
} else {
  server.on('request', (req, res) => req.url?.startsWith('/api/') ? handleApi(req, res) : serveStatic(req, res)); // dist/
}
server.listen(Number(process.env.PORT ?? 5173), '127.0.0.1');
```

- `serveStatic`은 경로를 정리한 뒤 `dist/` 밖이면 404를 준다. `dist/`가 없으면 `npm run build`를 먼저 하라고 출력하고 끝낸다.
- 포트가 이미 쓰이면 `포트 5173을 이미 쓰고 있어요. 다른 창에서 실행 중인지 확인하거나 PORT=5174 npm run dev로 실행하세요.`를 출력하고 끝낸다.
- 주소 검사(`..`, `//`, `\`, `%2e` `%2f` `%5c`)는 **쿼리를 뺀 경로**에만 한다. 검색어에는 `AC/DC`, `a\b`, `</script>`가 들어갈 수 있다. (`/api/search?q=AC%2FDC`가 404였던 오류의 수정. 정적 파일의 `dist/` 밖 검사는 그대로다.)
- `Host`가 `localhost` 또는 `127.0.0.1`(포트 무관)이 아니면 403. `POST`는 `Content-Type: application/json`이 아니면 415, 본문이 64KB를 넘으면 413.
- `SIGINT`, `SIGTERM`에서 새 요청을 멈추고 DB를 닫는다.

## 4. 저장

### 4.1 SQLite (`.data/catalog.db`)

Node에 들어 있는 `node:sqlite`의 `DatabaseSync`를 쓴다. 테스트는 `:memory:`를 쓴다. 모든 값은 바인딩으로 넣는다. 시각은 epoch 밀리초다.

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = OFF;
PRAGMA auto_vacuum = INCREMENTAL;   -- 다시 만들 때 설정(VACUUM 한 번). 지운 뒤 incremental_vacuum으로 파일이 줄어든다 (4.3)
PRAGMA user_version = 6;            -- 다르면 표를 모두 지우고 다시 만든다. 캐시라서 잃어도 된다. 열이나 표를 바꾸면 반드시 올린다

CREATE TABLE songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,             -- 전체 표기: "ROSÉ & Bruno Mars"
  search TEXT NOT NULL,             -- plain(title) || ' ' || plain(artist)
  release_date TEXT,                -- 없으면 ④ release.year ("2017")
  album TEXT,                       -- ④ release.name, 모르면 NULL. Song.album으로 나간다
  cover_release TEXT,               -- ④ release.caa_release_mbid: Cover Art Archive에 표지가 있는 발매 (server/covers.ts)
  cover_id INTEGER,                 -- ④ release.caa_id: 그 표지 그림의 번호
  release_group TEXT,               -- ④ release.release_group_mbid: 표지가 없을 때 release-group/<id>/front 로 한 번 더 찾는다
  length_ms INTEGER,                -- ④ recording.length (ms). Song.lengthMs로 나간다
  cover_missing_at INTEGER,         -- 표지 보관소가 "없다"고 답한 때. 7일 동안 다시 묻지 않고 Song.cover를 빼 둔다
  region TEXT,                      -- 'KR' | 'OTHER'
  tags TEXT,                        -- JSON {"recording":[{tag,count,genre_mbid}],"artist":[...],"release_group":[...]}
  performers TEXT,                  -- JSON: 연주나 노래로 참여한 가수 id, 최대 4 (④ recording.rels). NULL: 모름
  meta_at INTEGER,                  -- NULL: 이름만 아는 노래
  meta_missing INTEGER NOT NULL DEFAULT 0,  -- 1: 서비스가 모르는 id
  listens INTEGER, listens_at INTEGER,
  used_at INTEGER                   -- 마지막으로 읽은 때 (4.3). 읽을 때마다 쓰지 않고 1분마다 모아서 쓴다
) STRICT;
CREATE INDEX songs_by_use ON songs(used_at);
CREATE TABLE artists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  search TEXT NOT NULL,             -- plain(name) || ' ' || plain(한국어 이름)
  genres TEXT,                      -- JSON GenreId[], 맞는 순서
  top_at INTEGER, similar_at INTEGER
) STRICT;
CREATE TABLE song_artists (song_id TEXT, artist_id TEXT, position INTEGER, PRIMARY KEY (song_id, artist_id)) STRICT;
CREATE INDEX song_artists_by_artist ON song_artists(artist_id);
CREATE TABLE similar_songs (song_id TEXT, other_id TEXT, score INTEGER, PRIMARY KEY (song_id, other_id)) STRICT;
CREATE TABLE similar_lists (song_id TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL, size INTEGER NOT NULL) STRICT;
CREATE TABLE similar_artists (artist_id TEXT, other_id TEXT, score INTEGER, PRIMARY KEY (artist_id, other_id)) STRICT;
-- ①과 ⑥의 외부 응답 (4.3). key = sha256(mode + NUL + NFKC 소문자·공백 하나로 바꾼 검색어): 검색어 자체는 저장하지 않는다
CREATE TABLE search_cache (key TEXT PRIMARY KEY, mode TEXT NOT NULL, hits TEXT NOT NULL, fetched_at INTEGER NOT NULL) STRICT;
-- server/preview.ts가 따로 만드는 표 (13장): previews(song_id, preview_url, track_url, fetched_at)
```

- ②의 응답에 노래와 가수 이름이 들어 있으므로, 목록을 받을 때 `songs`에 이름만 아는 행도 넣는다. 이미 정보가 있는 행은 덮어쓰지 않는다. 쓸수록 검색할 수 있는 노래가 늘어난다.
- 목록 하나는 트랜잭션 하나로 저장한다. 기존 행을 지우고 새로 넣는다.
- `artists.genres`는 그 가수의 태그(④의 `tag.artist`)로 `src/core/taste.ts`의 `genresOf`를 불러 구한다. `genresOf`를 export한다. 넘기는 벡터는 태그마다 `1 + ln(count)`이고, 빈 벡터면 `[]`다.
- **유효 기간:** 유사곡 30일(빈 목록은 7일), 노래 정보 90일(모르는 id는 7일), 청취 수 30일, 가수의 노래와 비슷한 가수 30일, 외부 검색 응답 1일, 미리듣기 30일("없음" 7일), 표지 "없음" 7일. 지난 것을 어떻게 쓰는지는 4.3.

### 4.3 캐시 용량과 정책 (`server/cache.ts`)

| 항목 | 값 | 바꾸는 법 |
|---|---|---|
| SQLite 상한 | 500MB (`CACHE.dbMb`) | 환경변수 `CACHE_DB_MB` |
| 표지 폴더 상한 | 1GB (`CACHE.coversMb`) | 환경변수 `CACHE_COVERS_MB` |
| 넘었을 때 줄이는 목표 | 상한의 90% (`keepRatio`) | |
| 지우지 않는 최근 사용 | 1시간 (`recentMs`) | |
| 점검 주기 | 1분 (`checkMs`): 접근 시각 쓰기, 크기 점검, 오래된 검색 응답(7일) 지우기 | |

- **크기:** SQLite는 `(page_count − freelist_count) × page_size`(표와 색인이 실제로 쓰는 바이트), 표지는 폴더의 `<id>-<size>.jpg` 크기 합(처음 한 번 읽고 이후 더하고 뺀다).
- **SQLite가 넘으면** 가장 오래 쓰지 않은 노래부터 500곡씩 지운다. 순서는 `COALESCE(used_at, meta_at, listens_at, 0)`(이름만 아는 행이 먼저). **지우지 않는 것:** 기본 노래(`bootstrap.json`의 노래와 장르 시작곡), 1시간 안에 쓰거나 받은 노래. 노래와 함께 그 노래의 유사곡 목록(`similar_lists`, `similar_songs`의 그 노래 행), `song_artists`, 미리듣기 행이 지워지고, 그 노래의 가수는 `top_at`을 비운다(다음에 노래를 다시 받게). 노래가 하나도 남지 않은 그 가수는 비슷한 가수 목록과 함께 지운다. 다른 노래의 목록에 든 id는 그대로 둔다(그 노래가 필요하면 ④로 다시 받는다). 지운 뒤 `PRAGMA incremental_vacuum`과 WAL 체크포인트로 파일을 줄인다. 기본 노래와 최근 노래만 남아 줄일 수 없으면 로그에 적고 멈춘다.
- **표지 폴더가 넘으면** 파일 수정 시각이 오래된 것부터 지운다. 파일을 줄 때 수정 시각을 지금으로 바꾼다(1시간에 한 번까지). 지운 표지는 다음에 다시 받는다.
- **지워도 결과는 같다:** 지운 정보는 필요할 때 다시 받는다. 받지 못하면 그 노래가 없는 것과 같다(외부 실패와 같은 처리).
- **오래된 정보 (stale-while-revalidate):** `user` 요청은 오래된 정보가 있으면 기다리지 않고 그것으로 답하고, 같은 것의 새로 받기를 뒤에서(`background`, 같은 것은 한 번만) 한다. 대상: 유사곡 목록, 노래 정보, 청취 수, 가수의 노래, 비슷한 가수, 미리듣기 주소. **기다리는 경우:** 아무것도 없을 때, 모르는 id("없음"은 그새 생겼을 수 있다), 발매 정보(앨범·표지·발매 그룹)가 하나도 없는 노래 정보(4.2의 기본 노래 일부), 미리듣기 "없음". 어차피 보내는 묶음(④ 100개, ⑤ 1000개)에 자리가 남으면 오래된 것도 같이 묻는다. `background` 요청(노래 모음이 넘겨 준 목록 등)은 그 자체가 새로 받기라서 기다린다.
- **동시에 같은 것을 받지 않기:** 같은 주소·본문은 `upstream.ts`가 합친다(5.1). 묶음 요청(④, ⑤)은 본문이 달라 합쳐지지 않으므로 `catalog.ts`가 id마다 진행 중인 요청을 기억해, 이미 받는 중인 id는 그 요청을 기다린다. 단 `user`는 `background` 요청을 기다리지 않고 직접 묻는다(뒤 순서라 늦을 수 있다). 기다린 요청이 취소되거나 실패해 정보가 없으면 직접 한 번 더 묻는다. 미리듣기와 표지는 노래(와 크기)마다 하나만 받는다.
- **외부 검색 응답:** `mode=songs`(①)와 `mode=artists`(⑥)의 응답을 검색어별로 1일 저장한다(`TTL.search`). 가수 검색은 걸러내기 전 응답 전체를 저장하고 거르기는 매번 한다. 1일이 지나면 다시 묻고, 묻지 못하면 예전 응답을 쓴다. 실패는 저장하지 않는다. 저장된 응답으로 답할 때도 노래 이름은 `songs`에 다시 넣는다(지워졌을 수 있으므로).
- **적중률:** 영역(lists, songs, listens, artistSongs, similarArtists, search, previews, covers)마다 `hit`(새 정보), `stale`(오래된 정보로 바로 답함), `miss`(받을 때까지 기다림), `refresh`(뒤에서 새로 받기 시작)를 센다. `hitRate = (hit + stale) / (hit + stale + miss)`. 서버 시작과 끝에 한 줄로 로그를 남기고(`캐시: DB 5.5MB/500.0MB (노래 1950곡, …), 표지 …, 적중률 …`), `GET /api/cache-stats`(5.3)로 볼 수 있다. 서버를 다시 띄우면 0부터 센다.

### 4.2 처음부터 들어 있는 노래 (`bootstrap.json`)

첫 화면을 빨리 띄우고, 인터넷이 없어도 동작하게 한다. `scripts/build-bootstrap.ts`가 네트워크 없이 `test/fixtures/songs.json`과 `.cache/`(유사곡 목록 231개, 노래 정보 약 1,950개)로 만든다. `.cache/`가 없으면 `npm run collect`를 먼저 하라고 알리고 끝낸다.

```ts
interface Bootstrap {
  version: 1; collectedAt: string;
  songs: { id; title; artist; artists: { id; name }[]; region; releaseDate; performers?; tags: { recording: RawTag[]; artist: RawTag[]; release_group? } }[];
  lists: Record<SongId, [otherId: string, score: number][]>;
  genreSeeds: Record<GenreId, SongId[]>;
}
```

- `lists`: 149곡 중 `.cache/similar`에 있는 것. `songs`: 149곡과, 목록에 나오면서 `.cache/metadata`에 정보가 있는 노래.
- `genreSeeds`: 장르마다 최대 8곡. 149곡 중 그 장르에 속하고(`genresOf`) 유사곡이 20개 이상인 노래를 장르 적합도 순서로, 가수당 1곡씩 고른다. 부족하면 유사곡 20개 미만인 노래로 채운다. **모든 장르에 1곡 이상** 있어야 하고, 아니면 실패한다.
- 서버를 시작할 때 `songs` 표가 비어 있으면 넣는다. `collectedAt`을 받은 시각으로 쓴다. 청취 수는 비워 두고 뒤에서 받는다.
- 같은 스크립트가 `src/data/artist-ids.json`(`{ "IU": "b9545342-…" }`)도 만든다. 키는 `mainArtist(artist)`다.

연동은 새 표를 만들지 않는다. 사용자 이름과 가져온 기록은 브라우저에만 있다(7.5, 17장).

## 5. 서버 동작

### 5.0 상수 (`server/config.ts`)

| 이름 | 값 | 뜻 |
|---|---|---|
| `MIN_GAP_MS` | 1100 | 같은 호스트로 보내는 요청 시작 간격 |
| `TIMEOUT_MS` | 10000 | 요청 하나의 제한 시간 |
| `TRIES` / `TRIES_BACKGROUND` | 5 / 3 | 최대 시도 횟수 |
| `BLOCK_PAUSE_MS` | 600000 | 차단을 만난 호스트를 쉬게 하는 시간 |
| `POOL_SIZE` | 150 | 모음의 최대 노래 수. 그래프 배치를 검증한 크기 |
| `PER_ARTIST` | 3 | 모음에 넣는 가수당 노래 수 |
| `HISTORY_IN_POOL` / `HISTORY_SEEDS` | 30 / 12 | 모음에 넣는 최근 들은 곡 / 유사곡을 찾는 최근 들은 곡 (모두 중복 제거) |
| `SONGS_PER_LIKED_ARTIST` | 3 | 고른 가수마다 넣는 노래 |
| `SEEDS_PER_GENRE` | 3 | 고른 장르마다 넣는 노래 |
| `SYNC_LISTS` | 6 | 응답 전에 새로 받는 유사곡 목록 수 |
| `EXPAND` / `EXPAND_WEIGHT` | 10 / 0.3 | 한 단계 더 넓힐 노래 수 / 그 비중 |
| `EXPAND_SYNC` / `EXPAND_PHASE_MS` | 4 / 8000 | 넓힐 노래 중 응답 전에 목록을 받는 수(r이 큰 순서) / 그 목록을 기다리는 시간(요청 시작부터) |
| `NEIGHBOURS_KEPT` | 40 | 최근 들은 곡의 이웃 중 취향 노래보다 먼저 모음에 넣는 수 |
| `BRIDGE_ARTISTS` / `BRIDGE_WEIGHT` | 3 / 0.5 | 유사곡이 없는 노래를 이을 때 쓰는 비슷한 가수 수 / 비중 |
| `POOL_DEADLINE_MS` | 12000 | 모음 응답의 제한 시간 |
| `UNKNOWN_LISTENS` | 1000 | 청취 수를 모를 때 쓰는 값 |
| `MAX_PERFORMERS` / `BRIDGE_PERFORMERS` | 4 / 2 | 노래마다 저장하는 참여 가수 수 / 다리 놓기가 노래를 찾는 참여 가수 수 |
| `BRIDGE_ARTIST_CANDIDATES` / `GENRE_MATCH_BONUS` | 6 / 1 | 다리 놓기가 저장된 노래 유무를 보기 전에 줄 세우는 비슷한 가수 수 / 장르가 같은 가수의 순위 배율(1 + 이 값) |
| `THIN_TAGS` | 3 | 자기 태그가 이보다 적은 노래는 앨범 태그도 합친다 |
| `RELATIONS_PER_SONG` | 6 | 모음 응답에서 노래마다 보내는 가수 관계 수 |
| `DECAY` | 0.86 | 들은 곡의 영향 감소. 슬라이더와 무관하게 고정한다. 슬라이더를 움직여도 모음은 바뀌지 않는다 |

### 5.1 외부 요청 (`upstream.ts`)

```ts
type Priority = 'user' | 'background';
class UpstreamError extends Error { kind: 'busy' | 'blocked' | 'timeout' | 'network' | 'bad-response' | 'aborted' }
function createUpstream(options: { fetch?; now?; sleep? }): {
  request(url: string, options: { body?: unknown; priority: Priority; signal?: AbortSignal }): Promise<unknown>;
  close(): void;
}
```

- **호스트마다 줄을 하나씩** 둔다. 시작 간격은 `MIN_GAP_MS` 이상이고, 재시도도 줄을 다시 선다. `user`가 `background`보다 항상 먼저다. 기다리는 중에 `signal`이 취소되면 보내지 않고 줄에서 뺀다.
- **같은 요청**(주소와 본문이 같은 것)이 진행 중이면 새로 보내지 않고 결과를 함께 쓴다. 한쪽이 취소해도 다른 쪽이 기다리면 계속한다. `user`가 합류하면 우선순위를 올린다.
- **재시도:** 429, 500 이상, 시간 초과, 연결 실패. 기다리는 시간은 `Retry-After`(초), 없으면 `MIN_GAP_MS`에 시도마다 1초씩 더한 값이다. 다른 4xx는 바로 `bad-response`다. `X-RateLimit-Remaining`이 0이면 `X-RateLimit-Reset-In`초 동안 그 호스트를 쉰다.
- **차단 감지:** 상태가 200이어도 `Content-Type`이 JSON이 아니거나 본문이 `<`로 시작하면 `blocked`다. 재시도하지 않고 그 호스트를 `BLOCK_PAUSE_MS` 동안 쉬게 한다. 그동안의 요청은 즉시 `blocked`로 실패시키고 저장된 정보만 쓴다.
- 로그는 호스트, 상태, 걸린 시간만 한 줄로 남긴다. 검색어와 id는 남기지 않는다.

### 5.2 저장된 것 먼저 (`catalog.ts`)

```ts
interface Catalog {
  similar(id, priority, signal?): Promise<{ id: string; score: number }[]>;   // ②
  cachedSimilar(id): { id; score }[] | null;                                   // 네트워크 없음. 오래된 것도 준다
  loadSongs(ids, priority, signal?): Promise<void>;                            // ④, 없는 것만 100개씩
  loadListens(ids, priority, signal?): Promise<void>;                          // ⑤, 없는 것만 1000개씩
  topSongs(artistId, count, priority, signal?): Promise<string[]>;             // ⑦ + ⑤
  similarArtists(artistId, priority, signal?): Promise<string[]>;              // ③
}
```

- `topSongs`: 저장된 그 가수의 노래가 `count`곡 이상이면 바로 청취 수 순서로 주고, `top_at`이 비었거나 지났으면 새로 받기를 뒤에서 한다. 부족하면 받는다. 같은 제목(`plainTitle`)은 청취 수가 가장 많은 하나만 남긴다. ⑦의 노래는 이름과 `song_artists`까지 저장한다.
- 실패하면 오래된 정보, 그것도 없으면 오류를 던진다. 부르는 쪽이 처리한다.
- 오래된 정보는 `user` 요청에 바로 주고 뒤에서 새로 받는다. 기다리는 경우와 동시 요청 합치기는 4.3.

### 5.3 주소

형식은 `src/api/types.ts`에 둔다. 오류는 모두 `{ "error": { "code": string, "message": string } }`이고, `message`는 화면에 그대로 보여줄 수 있는 한국어다.

```ts
interface SongBrief { id: string; title: string; artist: string }
interface ArtistBrief { id: string; name: string; genres: GenreId[] }

// GET /api/search?q=<1–100자>&mode=local|songs|artists
interface SearchResponse { songs: SongBrief[]; artists: ArtistBrief[]; evidence?: Evidence }  // evidence: 20장

// GET /api/artists?genres=jazz:2,kpop:1&small=bebop,cool%20jazz&limit=<1–120, 기본 60>   가입 화면의 추천 가수 (small: 고른 세부 장르, 31장)
// GET /api/artists/<id>/similar                                   가입 화면의 연관 가수 (최대 24팀, 29장)
// GET /api/artists/<id>/songs                                     가수의 인기곡 10곡 (SongBrief[])
interface ArtistsResponse { artists: ArtistBrief[]; fitting?: number }  // fitting: 앞에서 몇 팀이 고른 세부 장르에 맞춰 왔는지. 세부 장르가 있을 때만

// POST /api/warm  { artists: string[] }   → 202. 고른 가수의 노래를 미리 받아 둔다
// POST /api/pool
// genre: 고른 추천 카테고리(18장). 종합이면 키를 보내지 않는다
interface PoolRequest { taste: Taste; history: string[]; removed?: string[]; genre?: GenreId }  // history: 오래된 것부터, 최대 100개. removed: 추천에서 뺀 노래 id, 최대 200개(없으면 키를 보내지 않는다)
interface PoolResponse {
  songs: Song[];                       // 6.2의 Song
  edges: CoListen[];                   // 두 노래 모두 songs에 있는 것만
  relations?: Relation[];              // 가수 관계(같은 가수·참여한 가수·비슷한 가수). 서버는 늘 보낸다
  listenCounts: Record<string, number>;// 모든 노래. 1 이상
  missing: string[];                   // 정보를 찾지 못한 들은 곡
  pendingArtists: string[];            // 아직 노래를 찾는 중인 고른 가수
  degraded: boolean;                   // 외부 서비스 문제로 저장된 정보만 썼다
  removed?: SongBrief[];               // 요청의 removed 가운데 서버가 이름을 아는 노래('뺀 곡' 목록용, 외부에 묻지 않는다). 없으면 키가 없다
  genre?: GenreSongs;                  // genre를 보냈을 때만. 그 장르의 노래를 더한 것(18장). 나머지 값은 보내지 않았을 때와 같다
}
```

- **앨범 표지 (`server/covers.ts`):** `GET /api/cover/<songId>?size=250|500`(기본 250) → 그림 바이트(`image/jpeg` 등 보관소가 보낸 형식), `Cache-Control: max-age=604800`. 서버가 `https://coverartarchive.org/release/<cover_release>/<cover_id>-<size>.jpg`를 묻고(없으면 또는 404면 `release-group/<release_group>/front-<size>`), archive.org로 넘겨주는 리다이렉트를 따라간다(https, `coverartarchive.org`·`*.archive.org`만, 5번까지). 호스트마다 300ms 간격, 10초 제한, 5MB 이하, `image/*`이고 앞 바이트가 그림일 때만 받는다. 받은 그림은 `DATA_DIR/covers/<songId>-<size>.jpg`에 두고, "없음"은 7일 동안 `songs.cover_missing_at`에 둔다. 표지가 없거나 모르는 노래는 404 `no_cover`, 잘못된 id는 400 `bad_id`, 크기는 400 `bad_size`, 보관소를 묻지 못하거나 그림이 아닌 답이면 503 `unavailable`. `Song.cover`와 `SongBrief.cover`는 표지를 물을 수 있을 때만 `true`로 붙고(없으면 빠진다), `Song.lengthMs`는 길이를 알 때만 붙는다.
- id는 모두 `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`로 검사하고, 아니면 400이다. 모르는 장르와 시대, 1과 2가 아닌 강도, `MAX_ARTISTS`(12)를 넘는 가수도 400이다. `removed`는 목록이 아니면 400 `bad_removed`, 200개를 넘으면 400 `too_many_removed`, 중복은 첫 것만 남긴다.
- **이름과 태어난 해는 서버에 보내지 않는다.** `Taste`에 없는 필드가 있으면 400으로 거절한다.
- 브라우저가 연결을 끊으면 그 요청의 `signal`을 취소한다.
- **캐시 상태 (`server/cache.ts`):** `GET /api/cache-stats` → `{ db: { bytes, capBytes, evictedSongs, evictedArtists, songs, songsWithInfo, lists, listRows, artists, searches, previews }, covers: { files, bytes, capBytes, evicted } | null, counts: { <영역>: { hit, stale, miss, refresh, hitRate } }, since }`. 연결한 쪽 주소가 `127.0.0.1`·`::1`일 때만 답하고, 아니면 403 `local_only`(Host 검사도 그대로). 화면은 부르지 않는다(점검용).

- **음악 플랫폼 연동 (`server/connect.ts`, 17장):**

```ts
// POST /api/connect/listenbrainz/import   { user: string }  → 200 ImportResponse (src/api/types.ts)
//   이 컴퓨터(127.0.0.1, ::1)에서만. 다른 곳은 403 local_only. 다른 플랫폼은 404 unknown_platform.
//   user: NFC·앞뒤 공백 제거 후 1–64자, 제어 문자와 / \ 없음. 아니면 400 bad_user. 다른 항목이 있으면 400 unknown_field.
//   오류: 404 user_not_found, 403 private, 429 busy(한 번에 하나), 503 rate_limited | unavailable | timeout (4.5의 문구)
//   서버는 사용자 이름과 기록을 저장하지 않는다. 시간 제한 30초. 외부 요청: LB 1번, Labs 최대 2번, LB 노래 정보 최대 몇 번(100개씩)
```

- **연동한 리캡 (`server/platform-recap.ts`, 19장):**

```ts
// POST /api/connect/listenbrainz/recap   { user, period: 'month' | 'year' | 'all' }  → 200 RecapAnswer (src/api/types.ts)
//   { done: false, step, counted } 이면 화면이 바로 다시 묻는다(한 번에 최대 약 1초). { done: true, recap } 이면 끝.
//   검사와 오류는 import와 같고, 기간이 다르면 400 bad_period. 8초 동안 아무도 묻지 않으면 세기를 멈춘다. 90초 제한.
```

### 5.4 노래 모음 만들기 (`pool.ts`)

```ts
function buildPool(request: PoolRequest, catalog: Catalog, deadline: AbortSignal): Promise<PoolResponse>
```

**1단계. 출발 노래와 비중**
- `heard`: 최근 것부터 중복을 뺀 들은 곡 `HISTORY_IN_POOL`개. 이 중 앞의 `HISTORY_SEEDS`개가 출발 노래다. 비중 `w_q = Σ elapsed^(-DECAY)`(마지막 곡의 `elapsed`가 1).
- `liked`: 고른 가수마다 `topSongs(id, SONGS_PER_LIKED_ARTIST)`. 기다리는 중이거나 실패한 가수는 `pendingArtists`에 넣고 뒤에서 계속 받는다.
- `genre`: 고른 장르마다 `genreSeeds`에서 `SEEDS_PER_GENRE`곡. 고른 시대의 노래가 먼저다.
- 취향 비중 `t`: 들은 곡이 없으면 1, 있으면 계산 코드와 같은 `max(0.2, (n+1)^(-DECAY) / ((n+1)^(-DECAY) + Σw))`. 고른 가수의 강도와 장르의 강도를 모두 더해 1이 되게 나누고, 각 몫을 그 노래들에 똑같이 나눈다. 여기에 `t`를 곱한다. 들은 곡의 비중은 합이 `1 − t`가 되게 한다. 한 노래가 여러 번 나오면 더한다.

**2단계. 출발 노래의 유사곡.** 저장된 목록은 모두 쓴다. 없는 것은 비중이 큰 순서로 `SYNC_LISTS`개까지 `user` 우선순위로 받고, 나머지는 `background`로 넘긴다.

**3단계. 다리 놓기.** 목록이 비어 있는 출발 노래 `s`(비중 `w`)는 다음 노래에 비중 `BRIDGE_WEIGHT·w`를 똑같이 나눈다.
1. 같은 가수의 `topSongs` 3곡
2. `s`의 참여 가수(④ `recording.rels`, 크레딧 가수 제외) 앞의 `BRIDGE_PERFORMERS`팀의 `topSongs` 2곡씩. 저장된 노래가 있는 가수가 먼저다.
3. `similarArtists`를 점수 ÷ 최고 점수로 줄 세우되 `s`의 장르(가수 장르, 없으면 노래·앨범·가수 태그에서 구한 장르)와 같은 장르의 가수는 2배로 센다. 앞 `BRIDGE_ARTIST_CANDIDATES`(6)팀 중 저장된 노래가 있는 가수를 먼저 두어 `BRIDGE_ARTISTS`팀의 `topSongs` 2곡씩.
4. 위를 합쳐 3곡보다 적으면, `s`의 가수 장르(`artists.genres`)의 `genreSeeds` 5곡

이 노래들과 `s`는 함께 들은 데이터가 없으므로 함께 들은 선은 만들지 않는다. 대신 7단계 뒤에 가수 관계를 보낸다('비아이돌 한국 노래의 근거' 장).

**4단계. 후보 점수.** 목록에 나온 모든 노래의 청취 수를 `loadListens`로 받는다. `L(x)`는 청취 수(없거나 0이면 `UNKNOWN_LISTENS`)다.

```
strength(a, b) = score(a, b) / √(L(a) · L(b))
r(b) += w_a · strength(a, b) / max_x strength(a, x)          모든 출발 노래 a에 대해
r(b) += 다리 놓기 비중
넓힐 노래 X = 출발 노래가 아닌 것 중 r이 큰 EXPAND개
r(b) += EXPAND_WEIGHT · r₀(a) · strength(a, b) / max_x strength(a, x)   저장된 목록이 있는 a ∈ X
        (r₀은 X를 고를 때의 값. 더하는 순서가 결과를 바꾸지 않는다)
목록이 없는 a ∈ X는 background로 넘긴다
```

목록마다 최댓값으로 나누므로, 인기 없는 노래의 목록이 전체를 차지하지 않는다.

**5단계. 고르기.** 순서대로 넣고 `POOL_SIZE`에서 멈춘다. 요청의 `removed`는 이웃·넓히기·후보에서 뺀다(들은 곡·고른 가수·장르 곡은 그대로).
1. `heard` 전부 → `liked` 전부 → `genre` 전부. 가수당 제한을 적용하지 않지만 개수에는 센다.
2. 나머지는 `r` 내림차순, 같으면 id 순서. 가수당 `PER_ARTIST`곡까지.
3. `plainTitle(제목) + plain(첫 가수)`가 같은 노래는 먼저 들어간 하나만 남긴다. 단, 들은 곡은 빼지 않는다.

첫 가수는 `song_artists`의 0번이고, 아직 모르면 `mainArtist(artist)`다.

**6단계. 정보 채우기.** `loadSongs`로 고른 노래의 정보를 받는다. 받지 못한 노래는 뺀다. 들은 곡이면 `missing`에 넣는다. 태그는 `chooseTags`로 모음 전체를 놓고 고른다. `chooseTags`와 `regionOf`는 ④의 응답 모양을 받으므로, DB의 행을 `{ tag: { recording, artist }, artist: { artists: [{ artist_mbid, name, area }] } }`로 되돌려 넘긴다. `region`은 저장할 때 `regionOf`로 구해 둔다. 자기 태그가 `THIN_TAGS`(3)개 미만이면 앨범 태그를 합친다.

**7단계. 선.** 저장된 목록 중 양쪽이 모음에 있는 것을 `CoListen`(`source < target`)으로 만든다. 같은 쌍은 하나만 남기고, 점수가 다르면 큰 것을 쓴다.

**가수 관계.** 모음 안의 두 노래 중 하나라도 `edges`에 나오지 않으면(함께 들은 선이 없으면) 가수 관계를 `PoolResponse.relations`로 보낸다(`source < target`, 세기 0 초과 1 이하). 노래마다 가장 센 `RELATIONS_PER_SONG`개를 남기고, 한쪽이라도 남기면 그 쌍을 보낸다. 종류와 계산은 이 문서의 '비아이돌 한국 노래의 근거' 장.

**제한 시간.** `POOL_DEADLINE_MS`가 지나면 기다리던 요청을 취소하고 그때까지 저장된 정보로 3–7단계를 마친다. 외부 요청이 실패했거나 시간이 다 되어 정보가 빠졌으면 `degraded: true`다. **저장된 정보만으로도 항상 200으로 답한다.** 단, 결과가 0곡이면 503 `no_songs`("지금은 노래를 불러올 수 없어요. 잠시 뒤에 다시 시도해 주세요.")다.

같은 저장 상태와 같은 입력이면 결과가 항상 같아야 한다.

**2026-12-26 보정 (첫 청취가 다음 청취와 달라 보이던 문제).**
- 들은 곡의 목록 요청(최근 곡부터 `SYNC_LISTS`개까지)은 요청을 받자마자, 고른 가수의 노래를 기다리기 *전에* 보낸다. 가수 노래를 기다리는 `SEARCH_PHASE_MS` 동안 들은 곡의 목록이 밀리지 않는다.
- 가장 최근에 들은 곡의 목록을 제한 시간 안에 받지 못하면 `degraded: true`다. (목록이 비어 있는 것은 정상이며 `degraded`가 아니다.)
- 4단계의 넓힐 노래 `EXPAND` 중 목록이 없는 앞의 `EXPAND_SYNC`개는 응답 전에 받는다. 이웃끼리의 선이 처음부터 있어야, 몇 초 뒤 뒤에서 목록이 도착한 다음 모음과 같은 추천이 나온다. 이 목록을 기다리는 동안 이웃 노래의 정보(④)도 함께 받는다(서로 다른 호스트). `EXPAND_PHASE_MS`가 지나면 기다리지 않고, 요청은 계속된다.
- 5단계: 들은 곡 다음, 고른 가수와 장르 노래보다 **먼저**, 들은 곡들의 이웃(들은 곡의 목록과 다리 놓기에서 온 r) 중 앞의 `NEIGHBOURS_KEPT`곡을 넣는다. 취향에서 온 노래가 150곡을 채워도 이웃 40곡은 빠지지 않는다.
- 후보(이웃 포함)에서는 변형 노래(커버, 리믹스, 매시업, 노래방, 연주곡, 라이브, `vs.`, `version`, `edit`, `mix` 등 — `server/variants.ts`)와 `[unknown]` 등 가수 이름이 특수 항목인 노래를 뺀다. 들은 곡, 고른 가수의 노래, 장르 대표곡은 그대로 넣는다. 다리 놓기에서도 이런 가수는 쓰지 않는다.

**뒤에서 받기.** 응답한 뒤 `background`로 ① 넘긴 목록, ② 추천될 가능성이 큰 노래(`r` 상위 `EXPAND`곡)의 목록을 받는다. 사용자가 그 노래를 누르면 바로 쓸 수 있다. 모음 하나가 넘기는 요청은 최대 16개이고, 새 모음 요청이 오면 아직 보내지 않은 이전 것은 버린다. `warm`과 `pendingArtists`의 가수 요청은 버리지 않는다. 받은 정보는 **다음 행동부터** 반영한다. 보고 있는 그래프를 저절로 바꾸지 않는다.

### 5.5 검색 (`search.ts`)

| 방식 | 하는 일 | 예상 시간 |
|---|---|---|
| `local` | `songs.search`, `artists.search`에 모든 단어가 들어 있는 것. `LIKE ? ESCAPE '\'` | 50ms 이하 |
| `songs` | `local`의 노래 + ①의 최대 10곡 → ⑤로 청취 수 | 1–3초 |
| `artists` | `local`의 가수 + ⑥의 `score ≥ 70`인 가수 | 1–6초(503 재시도) |

- 노래 순서: 제목이 검색어와 같음 → 제목 또는 가수가 검색어로 시작 → 모든 단어가 제목이나 가수에 있음 → 나머지. 같은 등급 안에서는 청취 수가 많은 순서. 같은 노래(5.4의 중복 기준)는 하나만, 최대 8곡.
- 가수는 최대 3팀. 한국어 이름은 `src/ui/aliases.ts`의 `KOREAN_NAMES`를 `src/core/aliases.ts`로 옮겨 함께 쓴다.
- 외부 서비스가 실패하면 `local` 결과를 200으로 준다.
- **2026-12-26 보정.**
  - 기호, 이모지, 낱자 자모(`ㅁ`)만 있는 검색어는 모든 방식에서 빈 목록을 200으로 준다. `songs`와 `artists`는 글자(문자와 숫자)가 2개 이상이거나, 1개이면 한글 음절·한자·가나일 때만 외부 서비스에 묻는다. 그 밖에는 외부 요청 없이 빈 목록이다. `local`은 글자 1개도 찾는다.
  - 노래 순서: ① 검색어의 모든 단어가 제목이나 가수에 있는 것 → ② 변형 노래(커버, 리믹스 등. 검색어 자체에 그 단어가 있으면 변형이 아니다)는 뒤로 → ③ 제목에 없는 검색어 단어가 가수에 있는 것 먼저(`제목 가수`로 찾으면 그 가수의 노래가 처음) → ④ 제목이 같음(`(...)`, `- ...`, `feat.`를 뺀 제목 포함) → 제목이 검색어로 시작 → ⑤ 청취 수. `KOREAN_NAMES`의 한국어 가수 이름도 가수 이름으로 센다.
  - 검색어의 낱말(또는 두 낱말)이 `KOREAN_NAMES`의 한국어 가수 이름이면 외부 노래·가수 검색에는 영어 이름으로 바꿔 묻는다(`아이유 좋은날` → `IU 좋은날`). 저장된 노래는 원래 검색어와 바꾼 검색어 둘 다로 찾는다.
  - 가수 이름이 `[unknown]`, `[no artist]`, `[anonymous]`, `Various Artists` 등인 가수는 가수 검색과 `/api/artists`에 나오지 않는다. 그 가수의 노래 행은 그대로 둔다.
- `/api/artists`: 저장된 노래가 1곡 이상인 가수 중 `artists.genres`에 고른 장르가 있는 가수. 맞는 장르의 강도 합이 큰 순서, 그다음 그 가수 노래들의 청취 수 합, 이름 순서. `limit`보다 적으면 나머지 가수로 채운다. 장르를 두 개 이상 고르면 장르마다 줄을 세워 번갈아 뽑는다(정말 좋아요는 한 차례에 2팀, 강도 → `GENRES` 순서). 여러 장르에 맞는 가수는 한 번만.

## 6. 계산 코드 변경 (`src/core`)

추천 공식은 그대로다. 아래 두 가지만 바꾼다. 떨어진 묶음을 태그로 잇는 7단계(기존 문서 5.1)와 장르 적합도 0.2 기준(취향 문서 4장)도 이미 들어 있으니 유지한다. 기존 테스트의 숫자 예시는 모두 그대로 통과해야 한다.

### 6.1 청취 수로 정규화

모음에서는 일부 노래만 유사곡 목록이 있다. 목록이 없는 노래는 점수 합이 작게 나와 연결이 부풀려지므로, 합 대신 청취 수를 쓴다.

```ts
// types.ts
interface Dataset { nodes: Song[]; edges: CoListen[]; listenCounts?: Record<string, number>; meta?: … }

// graph.ts, Step 1
const totals = rawScores.map((row, a) => {
  if (row.size === 0) return 0;                       // 함께 들은 데이터 없음: 지금과 같다
  const listens = dataset.listenCounts?.[ids[a]!];
  return listens !== undefined ? Math.max(1, listens) : [...row.values()].reduce((sum, x) => sum + x, 0);
});
```

`listenCounts`가 없으면 결과가 지금과 완전히 같다. 95번째 백분위수로 나누는 2단계가 뒤따르므로 값의 크기 차이는 문제가 되지 않는다.

### 6.2 가수를 id로 구분

이름이 같은 다른 가수가 있으므로 id로 구분한다.

```ts
interface Song {
  id; title; artist; region; releaseDate; tagOnly; tags;   // 지금과 같다. isSeed는 없앤다
  artists: { id: string; name: string }[];                 // 첫 번째가 주 가수. 1개 이상
}
interface Taste { genres; artists: Record<ArtistId, Strength>; eras }   // 키가 이름에서 id로 바뀐다
interface TasteSong { …; reasons: { genres; artist: string | null; era } }  // artist는 화면에 보여줄 이름
```

- `taste.ts`: 가수당 제한은 `artists[0].id`로 센다. `liked`는 `artists` 중 고른 가수의 가장 큰 강도이고, `reasons.artist`는 그 가수의 이름이다. 그래서 IU를 고르면 IU가 피처링한 노래도 취향 곡이 될 수 있다. "가수마다 1곡 먼저" 단계는 고른 가수 id마다 센다.
- `Recommender.artists()`, `ArtistOption`, `listArtists`는 없앤다. 가수 목록은 서버가 준다.
- `test/ui-layout.test.ts`, `core-taste.test.ts`, `core-real-data.test.ts`는 `rec.artists()`로 가수를 뽑는다. 테스트 자료의 `artists`에서 직접 뽑도록 바꾼다. `test/data.test.ts`의 `isSeed` 확인은 없앤다.
- 테스트 자료 `test/fixtures/songs.json`에 `artists`를 넣는다. `build-bootstrap.ts`가 `.cache/metadata`로 채운다.

`mainArtist(이름)`은 옛 프로필을 옮길 때(7.5)와 서버에서만 쓴다.

## 7. 화면 변경 (`src/ui`)

### 7.1 상태와 흐름 (`app.ts`)

`startApp(root, recommender)`를 `startApp(root, api: Api)`로 바꾼다. 테스트는 가짜 `Api`를 넣는다.

```ts
interface Api {
  search(q: string, mode: 'local' | 'songs' | 'artists', signal: AbortSignal): Promise<SearchResponse>;
  artists(genres: Taste['genres'], signal: AbortSignal): Promise<ArtistsResponse>;
  artistSongs(id: string, signal: AbortSignal): Promise<SongBrief[]>;
  warm(artists: string[]): void;                                   // 실패해도 무시한다
  pool(request: PoolRequest, signal: AbortSignal): Promise<PoolResponse>;
}
```

- `recommender: Recommender | null`: 마지막 모음으로 만든 것. 모음이 올 때마다 `createRecommender({ nodes, edges, listenCounts })`로 새로 만든다.
- `known: Map<string, SongBrief>`: 지금까지 본 모든 노래. 지우지 않는다. 사라지는 애니메이션 중인 노래의 이름이 여기서 나온다. `song(id)`는 `known`에서 찾고, 없으면 `{ id, title: '알 수 없는 노래', artist: '' }`를 준다.
- **모음을 새로 받는 때:** 앱 시작, 가입 완료, 취향 변경, 노래 듣기, 기록 지우기와 되돌리기, 다른 탭의 변경.
- **받지 않는 때:** 슬라이더, 비교, 점수 내역. 지금 모음으로 바로 다시 계산한다.

```
refreshPool(이유):
  이전 요청을 취소한다. 번호를 매겨 가장 최근 요청의 결과만 쓴다.
  불러오는 중 표시를 켠다 (7.2).
  성공 → known에 더하기 → recommender 교체 → recalculate → render → 결과 안내
  실패 → 7.3
```

`history`에는 모음에 없는 id도 그대로 남는다. `cleanHistory(history, recommender.songs)`는 계산할 때만 거른다. 그래서 최근 30곡보다 오래된 기록은 저장되지만 계산에는 쓰이지 않는다. README에 적는다.

### 7.2 노래를 들을 때

1. 바로 기록하고 저장한다. 여러 곡을 이어서 누를 수 있고, 누른 순서대로 모두 기록한다. 추천은 아직 바꾸지 않는다. 결과가 두 번 바뀌면 헷갈리기 때문이다.
2. 마지막으로 누른 뒤 0.5초(`PRESS_QUIET_MS`) 조용하면 누른 노래 전체로 요청을 **한 번** 보낸다. 그래프 위쪽 가운데에 작은 알림을 띄운다: `'Supernova' 주변의 노래를 찾고 있어요`(여러 곡이면 가장 최근 곡 이름에 `외 2곡`). 요청 뒤 0.3초 안에 끝나면 띄우지 않는다. 누른 노드는 **모두, 누른 즉시** 테두리가 천천히 깜빡인다(움직임 줄이기 설정이면 진한 테두리만). 추천 목록은 `aria-busy="true"`로 두고 흐리게 한다.
3. 결과가 오면 기다리던 노래 전체에 한 번만 적용하고, 지금의 `listen` 애니메이션으로 한 번에 바꾼다.
4. 8초가 지나면 `조금 더 걸리고 있어요`로 바꾼다. 기다리는 동안에도 다른 노래를 누를 수 있다. 앞 요청은 취소하고 기록은 모두 남기며 0.5초를 다시 센다. 이미 기다리는 노래를 다시 누르면 아무 일도 없다.
5. 상태는 둘뿐이다: `base`(답을 받은 기록)와 `pending`(누르고 기다리는 노래). 저장하고 보내는 기록은 `base + pending`, 화면의 계산은 `base`만 쓴다. 답이 오면 `settle()`이 `pending` 전체를 한 번에 `base`로 옮기거나 뺀다.

빨간 노래를 누르면 지금처럼 점수 내역이 나온다. 이때는 아무것도 받지 않는다.

### 7.3 실패했을 때

| 상황 | 동작 |
|---|---|
| 누른 노래가 지금 모음에 있다 | 지금 모음으로 계산한다. 알림: `새 노래를 불러오지 못해 지금 있는 노래로 추천했어요.` + `다시 시도` |
| 누른 노래가 모음에 없다 | 그 기록을 되돌린다. 알림: `'제목'을 불러오지 못했어요.` + `다시 시도` |
| `degraded: true` | 결과를 쓴다. 추천 목록 아래에 `저장된 노래만으로 추천했어요.`를 작게 적는다 |
| 여러 곡을 눌렀는데 받지 못했다 | 지금 모음에 있는 곡은 남기고 없는 곡만 되돌린다. 알림에 곡 수와 제목을 적고, `다시 시도`는 되돌린 곡을 모두 (기록의 끝에) 다시 기록한다 |
| `missing`에 방금 들은 곡이 있다 | 그 곡만 되돌리고(여러 곡이면 곡 수와 제목을 알린다) `이 노래는 정보가 없어 추천에 쓸 수 없어요.` |
| 앱을 열 때 서버가 없다 | 화면 전체에 `노래를 불러올 수 없어요. 서버가 실행 중인지 확인해 주세요.` + `다시 시도` |

방금 들은 노래에 유사곡도 태그도 없으면(그래프에서 나와만 이어진다) 알림: `이 노래는 아직 이어지는 데이터가 없어요. 다른 노래를 더 들으면 추천에 반영돼요.`

### 7.4 검색 (`search.ts`)

- 입력하면 80ms 뒤 `local`, 400ms 뒤 `songs`와 `artists`를 함께 부른다. 입력이 바뀌면 이전 요청은 모두 취소한다. 한글 조합 중에도 검색하되, Enter와 방향키는 지금처럼 입력기에 맡긴다.
- `songs`와 `artists`는 검색어가 2자 이상일 때만 부른다. 한글, 한자, 가나는 1자부터다.
- 결과 창에는 가수 최대 3팀과 노래 최대 8곡이 나온다. 무엇이 먼저인지는 검색 판정(20장)이 정한다. 가수는 `가수`라고 표시한다. 가수를 고르면 창이 그 가수의 인기곡 10곡으로 바뀌고, 입력 칸에 가수 이름이 남는다.
- 늦게 온 결과가 **이미 강조된 항목을 바꾸지 않는다.** 강조된 항목은 id로 기억하고 새 목록에서 같은 항목을 찾는다. 목록에서 사라졌으면 첫 항목으로 간다. Enter를 누르는 순간 보이던 항목이 선택된다.
- 상태 글: 찾는 중 `찾고 있어요`, 모두 끝났는데 없으면 `찾는 노래가 없어요. 가수 이름을 함께 입력해 보세요.`

지금의 `searchSongs`는 없앤다.

### 7.5 가입과 프로필 (`signup.ts`, `profile.ts`, `storage.ts`)

- 가수 단계는 `api.artists(genres)`로 채운다. 검색은 `api.search(q, 'local')`과 `'artists'`의 가수를 쓴다. 불러오는 동안 회색 원 12개를 보여준다. 실패하면 `가수를 불러오지 못했어요` + `다시 시도`를 보여주고, 이 단계는 필수가 아니므로 넘어갈 수 있다.
- 가수를 고를 때마다 `api.warm([id])`를 부른다.
- 가입을 마치면 `나만의 그래프를 만들고 있어요` 화면을 보여준다. `pendingArtists`가 비거나 20초가 지날 때까지 3초마다 다시 받는다. 끝까지 찾지 못한 가수가 있으면 그래프를 보여준 뒤 `'이름'의 노래를 찾지 못했어요.`라고 알린다.
- 안내 글을 바꾼다: `이름과 태어난 해는 이 브라우저에만 저장돼요. 고른 가수와 들은 노래, 검색어는 노래를 찾기 위해 ListenBrainz와 MusicBrainz에 전달돼요.`

저장 형식은 `tune:v3`이다(이름을 바꾸기 전에 쓰던 `music-rec-graph:v3`가 있으면 읽어서 새 이름으로 옮긴다).

```ts
{ version: 3,
  profile: { name, birthYear, genres, artists: Record<ArtistId, Strength>, artistNames: Record<ArtistId, string>, eras },
  history: string[],      // 노래 id. 최대 100개
  settings }
```

음악 플랫폼 연동(17장)을 쓰면 `link`가 더해진다. 연동하지 않았으면 키 자체가 없다.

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

- **v2 → v3:** 가수 이름을 `artist-ids.json`으로 id로 바꾼다. 없는 이름은 뺀다. 기록과 설정은 그대로다. **v1 → v3:** 지금처럼 기록과 설정만 가져온다. 성공적으로 저장한 뒤 예전 키를 지운다.
- `load`는 더는 아는 노래인지 확인하지 않고 id 형식만 확인한다. `artistNames`에 이름이 없는 가수는 뺀다.

### 7.6 그래프 (`tree.ts`, `select.ts`, `layout.ts`)

- 모음이 바뀌면 새 노드와 사라지는 노드가 많아진다. 남는 노드는 제자리에서 옮겨 가고, 새 노드는 부모에서 자라나고, 없어진 노드는 흐려진다. 노드를 id로 구분하는 지금 방식을 유지한다.
- 사라지는 노드는 누를 수 없고 키보드로도 갈 수 없어야 한다.
- 배치의 보장(선 교차 없음, 관계없는 노드를 지나지 않음, 겹침 없음)은 **새 모음으로 다시 측정한다**(9.2). 노래는 최대 150곡이고, 나에게서 바로 뻗는 가지는 최대 54개다(취향 24 + 들은 곡 30).
- **처음 화면과 마우스 (구현 메모):** 처음에, 그리고 듣기가 아닌 이유로 그래프가 바뀔 때(가입, 공식 바꾸기, 기록 지우기, 창 크기) 나를 가운데에 두고 가로·세로 75%만 보인다(확대 1/0.75). **듣기로 바뀔 때는 확대 비율을 유지한다**(실패해서 되돌릴 때도, `update(…, 'zoom')`): 따라가는 중이면(75%나 `전체 보기`) 그대로 따라가고, 사용자가 정한 비율이면 방금 들은 곡을 화면의 같은 자리에 두되(이동 한계 안에서) 보이지 않던 곡이면 안쪽으로 들인다. 버튼 확대가 진행 중이면 목표 비율로 끝난다. 사용자가 마지막으로 정한 상태는 `wish`에 있고, 곡을 보여 주려고 화면을 옮긴 것이나 누르면서 5px 안으로 흔들린 것은 여기에 들어가지 않는다. 마우스(pointerType `mouse`)일 때만, 사용자가 확대·끌기·`+`/`−`를 쓰기 전까지 화면이 포인터 위치에 비례해 약 0.15초 동안 부드럽게 따라간다(`tx = (1 − k)·x`). `전체 보기`는 100%를 보여 주고 따라가기를 다시 켠다(100%에서는 움직일 것이 없다). 포인터 주변 140px에는 어안 렌즈(왜곡 2.5, 크기 최대 2.2배)가 걸리고, 선과 판정(눌림, 호버)은 그려진 위치를 쓴다. 렌즈 안의 제목은 가까운 순으로 최대 10개, 겹치면 뺀다. 키보드를 쓰면 마우스가 다시 움직일 때까지 렌즈는 꺼진다. 구현은 `src/ui/lens.ts`와 `tree.ts`. 마우스가 렌즈 안에서 0.1px/ms 아래로 느려지면 렌즈와 화면 따라가기를 멈추고, 멈춘 자리에서 48px을 넘거나 1px/ms보다 빨라지면 다시 따라간다(빠른 움직임의 넘침 방지).
- **노래로 곧장 가기 (구현 메모, 2026-12-27):** 화면 따라가기와 렌즈가 가는 동안 노래를 밀어내서, 노래가 있던 자리에 멈춰도 그 노래가 없었다. 지금은 ① 화면은 마우스가 멈추고 150ms(`FOLLOW_AFTER_MS`) 뒤에만 따라간다. 비율을 바꾸는 이동은 기다리지 않는다. ② 움직이기 시작할 때 노래가 그려진 자리를 적어 두고(`reach`), 50ms 멈추면(`rest`) 마우스 자리에 있던 노래가 다시 그 자리에 그려지도록 렌즈 중심을 옮긴다(`lensFor`). 0.5초 넘게 움직였고 마우스 아래에 노래가 있으면, 보면서 고쳐 간 것이므로 그 노래를 둔다. 80ms보다 짧은 멈춤은 같은 움직임으로 본다. 확대하거나 장면이 바뀌면 적어 둔 자리는 버린다.
- **렌즈의 제목 (구현 메모, 2026-12-27):** 확대하는 동안 렌즈 제목을 다시 놓지 않아 옛 자리에 남았고, 보통 제목과 겹쳐 두 번 보였다. 이제 노래를 그릴 때마다(`place`) 함께 놓는다.
- **추천 곡의 제목 (구현 메모, 2026-12-27):** 자리가 없으면 104px, 72px로 줄여 본다. 그래도 없으면 작은 회색 노래 옆도 쓴다(`labels.ts`). 노래 둘레에 두는 여유 때문에 회색 노래가 큰 노래로 여겨져 자리가 있어도 빠지던 것이다.
- **로고 (구현 메모):** `h1` 안의 버튼 하나(`TUNE, 그래프를 가운데로`)가 `tree.goHome()`을 부른다. `wish`까지 처음 상태(75%, 따라가기)로 돌리고 진행 중인 확대를 멈춘 뒤, 따라가기와 같은 방식으로 미끄러진다. 마우스는 그래프 위에서 다시 움직일 때까지 없는 것으로 본다. 장면과 추천은 다시 만들지 않는다. 좁은 화면이면 페이지를 맨 위로 올린다.
- **`전체 보기`의 마우스 (구현 메모):** 목표 확대가 1이면(`isWhole()`) 렌즈를 끄고, 1에 도착하면 마우스 아래 노래 하나만 커진다(`grownCard()`, 크기는 `src/ui/hover.ts`: 지름 `max(20, d + min(0.3d, 12))` px, 0.12초). 그 노래는 맨 위에 그린다. 판정은 쉬는 크기로 재되 지금 커진 노래가 3px 유리하다(`HOVER_HOLD`): 가려진 옆 노래에도 닿을 수 있고 경계에서 깜빡이지 않는다. 터치, 키보드, 끌기, 장면이 바뀌는 동안에는 커지지 않는다. 움직임 줄이기면 바로 커진다.
- **장르별 배치 (구현 메모):** `buildScene(…, genres)`가 노래의 주 장르를 `layoutTree`의 `kind`(`GENRE_CIRCLE` 안의 자리)로 넘긴다. ① 가지를 고정된 장르 원의 순서로 놓고, 안쪽 가지는 그 장르가 있는 쪽에 둔다(`orderByKind`). ② 다른 장르끼리는 2배로 밀고 같은 장르끼리는 0.7배로 민다. ③ 같은 장르의 가운데로 약하게(0.05) 당긴다. 교차나 겹침이 남으면 세 번째 시도부터 ②③을 절반, 다섯 번째부터 0으로 낮춘다. 보장이 먼저다. 세로 화면은 벽이 0.7칸부터 밀고 9번까지 시도한다. 장르를 주지 않으면 가로 화면의 배치는 예전과 같다. 측정: `test/ui-genre-layout.test.ts`.
- **휴대폰 배치 (구현 메모):** 세로 ≥ 가로인 화면에서는 `layout.ts`가 너비 보정(FLAT 0.72)을 쓰지 않고, 잎이 16개보다 많은 노래는 잎의 선 길이를 차례로 ×1, ×1.8, ×2.6으로 돌려 세 겹으로 놓는다. 가로가 긴 화면은 그대로. 측정은 `test/ui-layout-phone.test.ts`.

## 8. 개인정보와 출처

- 이 장의 "이 서버"는 집에서는 내 컴퓨터, 배포하면 인터넷의 서버다(28장). 배포한 서버도 취향, 기록, 검색어, 접속 주소를 저장하거나 로그에 남기지 않는다. 접속 주소는 요청 수를 세는 동안만 메모리에 둔다.
- 화면이 이 서버에 보내는 것은 취향, 들은 노래 id, 추천에서 뺀 노래 id(최대 200개), 지금 고른 추천 카테고리(장르 하나)다. 뺀 노래 id와 카테고리는 외부 서비스로 나가지 않는다.
- 밖으로 나가는 것은 **검색어, 노래 id, 가수 id**뿐이다. 이름, 태어난 해, 고른 장르와 시대, 추천 결과, 여러 노래를 한 사람과 묶는 식별자는 보내지 않는다. 들은 기록을 ListenBrainz에 등록하지 않는다.
- **음악 플랫폼 연동(17장)을 쓴 경우에만** 사용자가 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달된다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻는다(사용자 이름은 보내지 않는다). 사용자 이름은 이 브라우저의 `tune:v3`(`link`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않는다. 가져온 기록(노래 id와 들은 시각)은 이 브라우저에만 저장되며 이 컴퓨터를 떠나지 않는다(노래 모음 요청에 노래 id로만 들어간다). **ListenBrainz에는 아무것도 올리지 않는다**(제출 API를 부르지 않는다). `연동 해제`나 `프로필 삭제`는 사용자 이름과 가져온 기록을 지우고, `기록 지우기`는 가져온 기록도 지운다. 토큰과 API 키는 받지도 저장하지도 않는다. 연동한 상태에서 `리캡 보기`를 열면 같은 사용자 이름으로 ListenBrainz의 통계(없으면 들은 기록 최대 10,000번)를 받는다. 서버는 세는 동안만 메모리에 두고 저장하지 않는다. 브라우저에는 순위와 숫자만 `tune:recap`에 최대 30일 두며, `연동 해제`·`기록 지우기`·`프로필 삭제`가 지운다.
- 출처 표시는 라이선스 때문에 꼭 있어야 한다. 패널 맨 아래에 있던 것을 프로필 메뉴의 마지막 항목 `자세히`로 옮겼다(2026-12-27): `함께 들은 데이터: ListenBrainz`, `태그: MusicBrainz (CC BY-NC-SA 3.0)`, `앨범 표지: Cover Art Archive`, `미리듣기: iTunes`(미리듣기가 있을 때)를 한 줄씩. `menu.ts`의 화면이 메뉴 위에 겹치고 메뉴는 자리를 지키므로(`visibility: hidden`) 창 크기가 같다. 메뉴는 `role="menu"`, 이 화면은 `role="dialog"`이고 방향키는 화면을 스크롤한다.
- 앨범 표지는 **브라우저가 아니라 이 서버가** Cover Art Archive(archive.org)에서 받는다. 나가는 것은 발매(또는 발매 그룹) id와 User-Agent뿐이고, 받은 그림은 디스크에 두어 같은 노래는 다시 묻지 않는다. 브라우저는 `/api/cover/…`만 부른다.
- README에 적을 것: 인터넷이 필요한 때, 전달되는 정보, `.data/`를 지우면 받은 노래가 초기화된다는 것(기록과 프로필은 브라우저에 남는다), `index.html`을 직접 여는 방식은 더는 되지 않는다는 것.

## 9. 테스트

### 9.1 자동 테스트 (네트워크 없음)

전역 `fetch`를 막아, 실수로 실제 API를 부르면 실패하게 한다. 시간은 가짜 시계로 흐르게 한다.

| 파일 | 확인할 것 |
|---|---|
| `server-upstream` | 같은 호스트 간격 1.1초 이상, 다른 호스트는 동시에, `user` 먼저, 같은 요청 합치기, 503 두 번 뒤 성공, `Retry-After`, HTML 응답은 재시도 없이 `blocked`이고 10분 쉼, 취소하면 보내지 않음 |
| `server-db` | 표 만들기, 버전이 다르면 다시 만들기, 이름만 아는 행이 정보를 덮어쓰지 않음, `%`와 `_`가 든 검색어 |
| `server-catalog` | 있으면 부르지 않음, 유효 기간, 실패하면 오래된 정보, 100개와 1000개 묶음, 모르는 id 기억 |
| `server-cache` | 4.3 전부: 상한과 환경변수, 버전 5와 incremental vacuum, 접근 시각, 오래 안 쓴 것부터 지우기(기본·최근 노래 제외), 지운 뒤 다시 받아 모음이 같음, 파일이 줄어듦, 검색 응답 1일·정규화·실패 시 예전 응답·검색어 미저장, 오래된 정보 바로 답하고 뒤에서 한 번만 새로 받기, `user`가 뒤 새로 받기보다 먼저, 같은 id 동시 요청 합치기, 표지 폴더 상한, `/api/cache-stats`는 이 컴퓨터만 |
| `server-pool` | 5.4의 모든 단계. 작은 가짜 자료로 `r`을 손으로 계산한 예 1개, 비중 합 1, 가수당 3곡, 중복 제거, 들은 곡은 항상 포함, 유사곡 없는 노래의 다리 놓기, 제한 시간, 외부가 모두 실패해도 bootstrap으로 응답, 같은 입력에 같은 결과 |
| `server-routes` | 잘못된 id, 이름이 든 요청 거절, 큰 본문, 다른 Host, `../` 경로 |
| `core-listens` | `listenCounts`가 없으면 결과가 이전과 같음, 있으면 손으로 계산한 값, 이름이 같고 id가 다른 두 가수 |
| `ui-*` | 가짜 `Api`로: 늦게 온 이전 응답 무시, 7.2와 7.3의 모든 경우, 검색 순서와 강조 유지, 가입 대기, v1과 v2에서 v3로 옮기기 |

실제 응답 예시는 `test/fixtures/api/`에 주소마다 하나씩 저장해 `sources.ts`의 테스트에 쓴다. `scripts/smoke.ts --record`로 만든다. 노래는 Supernova(aespa)와 밤편지(IU)를 쓴다.

### 9.2 배치 측정

`scripts/smoke.ts --record`가 저장한 모음 6개(9.3의 6가지)로 1280×800, 1920×1080, 390×844에서 두 공식 모두 측정한다. 선 교차, 관계없는 노드를 지나는 선, 노드 겹침이 0이어야 한다.

### 9.3 실제 API 점검 (`npm run smoke`, 1분 안팎)

DB는 임시 폴더에 새로 만든다. 아래를 차례로 하고 걸린 시간, 모음 크기, 추천 5곡을 출력한다. 추천이 5곡이 아니면 실패다.

1. 취향만: 재즈 / 2. 취향만: K-pop + 가수 IU / 3. `Supernova` 듣기 / 4. `Karma Police` 듣기 / 5. `밤편지` 듣기(유사곡 없음) / 6. `NO PAIN`(Silica Gel) 듣기(유사곡 없고 비슷한 가수도 적음)

외부 서비스가 멈춰 있으면 실패가 아니라 `확인하지 못함`으로 출력한다.

### 9.4 실제 브라우저 확인

설치된 Chrome으로 실제 서버를 열어 확인하고 화면을 직접 본다: 가입 전체, 샘플에 없던 노래 검색하고 듣기, 기다리는 동안 다른 노래 누르기, 서버를 끈 채 누르기, 다시 켜고 `다시 시도`, 새로고침, 두 탭, 휴대폰 크기, 키보드만으로 조작. 끝나면 직접 켠 서버를 끈다.

## 10. 완료 기준

1. 샘플 149곡에 없던 노래(예: Supernova, Karma Police, Despacito)를 검색해 듣고, 그 노래 주변의 새로운 추천 5곡을 받는다.
2. 처음 듣는 노래는 보통 8초 안에, 이미 받아 둔 노래는 1초 안에 결과가 나온다. 12초를 넘지 않는다. 기다리는 동안 무엇을 하는지 보인다.
3. 유사곡 데이터가 없는 한국 노래(밤편지, NO PAIN)를 들어도 추천 5곡이 나온다.
4. 모음에 가수당 노래가 3곡을 넘지 않는다. 들은 곡, 고른 가수, 장르 출발 노래 때문에 넘는 것은 괜찮다.
5. 샘플에 없던 가수를 가입할 때 검색해 고르면 그 가수의 노래가 취향 가지에 나온다.
6. 같은 호스트로 1초에 1번보다 자주 요청하지 않는다. 탭 3개에서 동시에 눌러도 같다.
7. 인터넷을 끊어도 저장된 노래로 추천이 나오고, 오류 대신 이해할 수 있는 안내가 나온다.
8. 이름, 태어난 해, 장르가 외부 요청에 들어 있지 않다. 기록한 요청 전체에서 확인한다.
9. 예전 버전의 기록과 프로필이 새 버전으로 이어진다.
10. 기존 두 문서의 완료 기준 중 이 문서가 바꾸지 않은 것을 모두 지킨다.
11. `npm test`, `npm run build`, `npm run smoke`가 통과한다.

## 11. 작업 순서

| 단계 | 할 일 | 넘어가기 전 확인 |
|---|---|---|
| 1 | 3.2의 설정, `src/core` import 확장자, `KOREAN_NAMES` 이동 | 기존 테스트와 빌드 통과. `node -e "import('./src/core/index.ts')"` 성공 |
| 2 | 6장 계산 변경, 테스트 자료 이동과 `artists` 추가 | 계산 테스트 통과. 화면 테스트는 7단계까지 깨져 있어도 된다 |
| 3 | `upstream.ts`, `sources.ts` | `server-upstream` 통과 |
| 4 | `db.ts`, `build-bootstrap.ts`, `catalog.ts` | `npm run bootstrap` 성공, 관련 테스트 통과 |
| 5 | `pool.ts`, `search.ts`, `routes.ts`, `index.ts` | 서버 테스트 통과, `npm run smoke` 6가지 모두 추천 5곡 |
| 6 | `src/api`, 저장 v3 | 저장 테스트 통과 |
| 7 | 7장 화면 변경 | 전체 테스트, 타입 검사, 빌드 통과 |
| 8 | 9.2 측정, 9.4 브라우저 확인, README 갱신 | 10장의 기준을 하나씩 확인 |

여러 에이전트가 나눈다면 1–2단계를 먼저 한 명이 끝낸 뒤, 3–5(서버)와 6–7(화면)을 나눈다. 둘 사이의 약속은 `src/api/types.ts`이므로 이 파일을 먼저 확정한다.

**보고할 것:** 10장의 기준별 결과와 측정값, 문서와 다르게 한 점과 이유, 확인하지 못한 것.

## 12. 알려진 한계

- **아이돌이 아닌 한국 노래는 함께 들은 데이터가 거의 없다.** 태그·앨범 태그·같은 가수·참여 가수·비슷한 가수로 잇는다('비아이돌 한국 노래의 근거' 장). 비슷한 가수 목록은 인기 가수 쪽으로 쏠려 있다.
- `creep`처럼 흔한 제목만 검색하면 원하는 노래가 바로 나오지 않을 수 있다. 가수 이름을 함께 넣으면 나온다.
- 가수의 노래는 100곡까지만 살펴보므로 가장 유명한 노래가 빠질 수 있다.
- Labs는 실험용 서비스라 주소가 바뀌거나 없어질 수 있다. `sources.ts`만 고치면 되도록 분리해 둔다.
- 유사곡 API 결과의 라이선스는 확인하지 못했다. 개인적, 비상업적으로만 쓴다.
- **나중에 할 수 있는 것:** 인터넷 없이 모든 노래를 검색하려면 [MusicBrainz 정식 노래 목록](https://metabrainz.org/datasets/derived-dumps)(CC0, 압축 약 2GB, 매달 1일과 15일 갱신)을 받아 `songs` 표에 넣는다. 이번 범위에는 없다.

## 13. 미리듣기

- **주소:** `GET /api/preview/<songId>` → `{ previewUrl: string | null, trackUrl: string | null }`. id 검사는 다른 주소와 같다(400 `bad_id`). 저장소에 없는 노래는 404 `unknown_song`, iTunes를 묻지 못하면 503 `unavailable`.
- **찾기 (`server/preview.ts`):** 저장소의 제목과 첫 가수(`song_artists` 첫 번째, 없으면 `mainArtist(artist)`)로 `https://itunes.apple.com/search?term=<가수 제목>&media=music&entity=song&limit=10&country=US`를 묻는다. 처음에는 KR 상점을 먼저 물으려 했으나, KR 상점은 Search API에 음악이 없다(2026-12-26 측정: `Queen Bohemian Rhapsody`, `아이유` 모두 0건). 그래서 `PREVIEW_COUNTRIES`는 `['US']`이고, 상점을 더 넣으면 앞 상점에 맞는 곡이 없을 때만 차례로 묻는다. US 상점에는 한국 노래도 영어 제목으로 있어, 한글 제목만 아는 노래(예: 밤편지 → Through the Night)는 찾지 못한다. 외부 요청은 5.1의 대기열을 거치며(우선순위 user), `itunes.apple.com`의 간격은 3100ms다(`HOST_GAP_MS`, 1분에 약 20번). iTunes는 JSON을 `text/javascript`로 보내므로 `upstream.ts`는 그 형식도 JSON으로 읽는다.
- **고르기:** 가수는 `plain()`으로 비교하고 `KOREAN_NAMES`의 다른 이름(예: 에스파)도 같다고 본다. `IU & SUGA`처럼 여럿이면 하나라도 맞으면 된다. 제목은 같으면 가장 좋고, `(feat. …)`, `- Remastered` 같은 꼬리는 허락한다. live, remix, mix, karaoke, instrumental, cover, acoustic, a cappella, sped up 같은 말은 원래 제목에 없으면 버린다. previewUrl은 https이고 `*.apple.com`이나 `*.mzstatic.com`일 때만 쓴다.
- **저장:** `previews` 표(`preview.ts`가 `CREATE TABLE IF NOT EXISTS`로 만든다). 미리듣기가 있으면 30일, 없으면 7일 동안 다시 묻지 않는다. 실패는 저장하지 않는다.
- **밖으로 나가는 것:** 서버에서는 노래 제목과 가수 이름만 Apple로 간다. 브라우저는 ▶를 누른 뒤에만 Apple 서버에서 소리 파일을 직접 받는다(브라우저가 이 컴퓨터 밖으로 보내는 유일한 요청). 사용자 정보는 어디에도 보내지 않는다.
- **화면 (`src/ui/preview.ts`, `preview.css`):** 추천 목록의 행과 노래 설명 화면에 둥근 ▶/■ 버튼(`<제목> 10초 미리듣기` / `미리듣기 멈추기`). 누르기 전에는 아무것도 받지 않는다. 누르면 회전 표시 → `HTMLAudioElement`로 처음부터 10초, 0.5초 페이드 인, 1초 페이드 아웃, 고리 진행 표시. 한 번에 한 곡, 다시 누르면 멈춤, 노래가 추천에서 빠지거나 페이지가 가려지면 멈춤. 미리듣기가 없으면 버튼을 `aria-disabled`로 흐리게 하고 제목을 `미리듣기가 없어요`로 바꾼다(초점은 유지). 오류는 패널 아래 한 줄로 알린다. 설명 화면에만 `전체 듣기`(trackUrl, 새 탭, `rel="noopener noreferrer"`). 출처 줄에 `미리듣기: iTunes`.
- **재생 바 (`src/ui/playbar.ts`):** 미리듣기 플레이어의 `onChange`(곡, 불러오는 중/재생 중, 초)를 그대로 보여 준다. ■ 멈추기, 빈 상태의 ▶는 새 공식 1위, ⏮/⏭는 새 공식 목록 순서(끝에서 꺼짐), 일시정지·음량·자동 다음 곡 없음. 미리듣기가 없는 서버면 재생 바를 붙이지 않는다. 휴대폰에서는 페이지 끝 블록이고, 보이는 동안 알림을 그 위로 올린다(`--playbar-lift`).
- **들은 기록이 아니다:** 재생은 기록, 노래 모음 요청, 추천 계산 어느 것도 바꾸지 않는다.
- **테스트:** `test/server-preview.test.ts`(실제 iTunes 답 2개를 기록한 `test/fixtures/itunes/`로 고르기 규칙, 저장, 잘못된 id, 3.1초 간격), `test/ui-preview.test.ts`(한 번에 한 곡, 가짜 시계로 10초 뒤 멈춤, 없을 때 흐려짐, 기록 불변).

## 14. 추천 조정 피드백 (위로·아래로·삭제)

사용자 요청: 추천 5곡의 순서를 오르내리고 삭제할 수 있게 하고, 그 조정을 가중치에 반영한다. 계산은 모두 `src/core/feedback.ts`(순수 함수, 결정적)와 `recommend.ts`에 있다. **서버에는 뺀 곡 id만 보낸다**(모음에서도 뺀다. 옮긴 기록은 보내지 않는다).

- **화면 (`src/ui/panel.ts`, `feedback.css`):** 추천 목록(새 공식, 비교가 아닐 때)의 줄마다 `위로`(▲) · `아래로`(▼) · `삭제`(×) 버튼. 1위의 `위로`, 마지막 줄의 `아래로`는 `aria-disabled`(초점은 유지). 이름표: `'제목' 한 칸 위로`, `'제목' 한 칸 아래로`, `'제목' 추천에서 빼기`. 누르면 바로 다시 계산하고 그래프는 `adjust`로 움직이며, 초점은 옮겨진 곡의 같은 버튼에 남는다(빠진 곡이면 그 자리의 다음 줄). 삭제하면 아래 알림 `'제목' 추천에서 뺐어요.`(제목이 영어일 수 있어 뒤에 조사를 붙이지 않는다, app.ts TEXTS) + `되돌리기`가 5초 동안 보인다. **최종 선택 카드에는 조작을 두지 않는다**(카드는 흘러가는 감상 화면이고, 목록과 같은 곡을 보여 주므로 한 곳에서만 고친다).
- **저장 (`storage.ts`):** `tune:v3`에 `feedback: { removed: SongId[], moves: { id, from, to, at, other, after }[] }`를 더한다. `from`/`to`는 그때의 순위(1~5), `other`는 자리를 바꾼 곡, `at`은 시각(ms, 기록용; 계산에는 순서만 쓴다), `after`는 그때 가장 최근에 들은 곡(없으면 null; 아래 고정 규칙). 각각 최근 200개. 없거나 잘못된 값은 빈 피드백으로 읽는다(예전 데이터 호환). `기록 지우기`는 피드백도 함께 지우고 `되돌리기`는 둘 다 되살린다(새 출발이라는 뜻이 같고, 메뉴가 늘지 않는다). `프로필 삭제`는 전부 지우고, `취향 다시 고르기`는 피드백을 남긴다. 삭제한 곡을 직접 들으면(그래프에서 누르면) 그 곡은 삭제 목록에서 빠진다.
- **쌍 비교:** `위로`로 X가 Y를 넘은 것과 `아래로`로 Y가 X 밑으로 간 것은 같은 기록 "X가 Y보다 좋다"(승자 X, 패자 Y)다. 바로 앞 기록을 정확히 되돌리는 조작(같은 두 곡, 반대 방향)은 새 기록을 더하지 않고 앞 기록을 지운다.
- **계산:** 기록마다 최근도 `e^(-d)`(`e`는 같은 목록에서 가장 최근이 1, `d`는 들은 곡과 같은 설정값)를 쓴다.
  - 삭제 1건의 무게 `r = 0.3·e^(-d)`, 순서 조정 1건의 무게 `m = 0.25·e^(-d)`. `raw = Σr + Σm`.
  - **피드백 비중** `f = 0.2 · raw / (raw + 1)` — 늘 20% 미만이다(상한).
  - **취향 벡터:** `profile' = max(0, (1 − f)·profile + f·D)`, `D = (Σ m·unit(승자) − Σ r·unit(삭제곡)) / raw`. 음수는 0으로 자른다. 삭제한 곡과 태그가 비슷한 곡은 덜, 올린 곡과 비슷한 곡은 더 나온다.
  - **출발점:** 승자들이 작은 출발점(`@feedback`)이 된다(승자별 출발 비율은 받은 `m`의 비율). 이 걷기 점수 `W`는 Pixie 결합(√)이 아니라 **선형으로** 섞는다: `V'(b) = (1 − s)·V(b) + s·W(b)`, `s = f · Σm / raw`. √ 결합은 작은 출발점도 크게 키워서(예: 비중 4%여도 `√(0.04·W)`가 더해져 이웃 곡 점수가 수십 % 오를 수 있다) 상한이 지켜지지 않기 때문이다. **승자 자신은 `W`를 받지 않는다**(`W(승자) = 0`): 승자의 자리는 아래 순서 규칙이 정하고, 이 출발점은 승자 주변 곡을 올리는 데만 쓴다. 그러지 않으면 `위로` 한 번에 두세 칸씩 뛰었다. 이 출발점은 그래프의 나무에는 그리지 않는다.
  - **감점:** 패자의 종합 점수에 `1 − f·(패자로 받은 m의 합)/raw`를 곱한다(최대 20% 감점).
  - **후보:** 삭제한 곡은 후보에서 뺀다(옛 공식 비교에서도). 나무에는 회색 노드로 남는다. 지금 유효한 쌍의 승자는 상위 30곡 밖이어도 후보에 넣는다.
  - **순서 규칙(MMR 안에서):** 유효한 쌍은 기록을 오래된 것부터 읽되 같은 두 곡의 새 기록이 옛 기록을 대신한다. MMR이 한 곡씩 고를 때, 가장 높은 곡이 어떤 쌍의 패자이고 그 승자가 아직 남아 있으면 승자를 먼저 고른다(승자의 승자도 따라가고, 고리는 끊는다). 그래서 패자가 5곡에 들면 승자도 반드시 그 위에 있다.
  - **방금 옮긴 두 곡 고정:** 가장 최근 순서 기록의 `after`가 지금 가장 최근에 들은 곡과 같으면(그 뒤로 들은 곡이 없으면) 승자를 `min(from, to)`위에, 패자를 바로 다음에 놓고, 나머지 자리는 그 둘을 뺀 MMR로 채운다. 그래서 `위로`·`아래로` 한 번은 정확히 한 칸만 움직이고, 가중치 변화는 그 아래 자리나 새로 들어오는 곡으로 보인다. 노래를 하나 더 들으면 고정은 풀리고 쌍(순서 규칙)과 가중치만 남는다. 확인(실제 노래 모음, 2~5위 곡을 하나씩 위로): 고정 없이는 패자가 5곡에서 빠지거나 이웃 곡이 끼어들어 순위 숫자가 그대로인 경우가 있었고, 고정하면 네 경우 모두 정확히 한 칸이었다. 같은 기록이면 늘 같은 결과다.
- **점수 내역:** 피드백이 그 곡의 점수나 순위를 바꿨으면 5단계 아래에 `피드백 반영` 항목을 더한다(`Breakdown.feedback`): 취향 배율 변화(전 → 후), 올린 곡에서 온 몫, 내린 곡 감점, 직접 정한 순서. 두 자리로 보아 바뀐 것이 없으면 항목을 숨긴다. 여러 곡 종합의 출발점 목록에는 `위로 올린 곡`이 함께 나온다.
- **손 계산 예(5.9의 네 곡, [A] 들음, 취향 없음):** B 삭제 → `r = 0.3`, `f = 0.2·0.3/1.3 = 0.0462`, `profile' = (0.9169, −0.0277) → (0.9169, 0)`으로 방향이 같아 C, D 점수는 그대로(V 0.2069, 0.0592), 추천 [C, D], D 점수 `0.7·√(0.0592/0.2069) − 0.3·0.8 = 0.1344`. C를 B 위로 → `m = 0.25`, `f = 0.04`, B ×0.96, `profile' = (0.984, 0.032)`라 D의 배율 1 → 1.065, 순서 [C, B, D].
- **나중에(서버 담당과 함께):** 노래 모음 요청에 삭제한 곡 id를 보내 모음에서 빼고 빈자리를 다른 곡으로 채우기(노래 id만 보내므로 8장 원칙 유지). (완료, 2026-12-26)
- **테스트:** `test/core-feedback.test.ts`(삭제곡 제외, 되돌리기, 결정성, 상한, 손 계산 예), `test/ui-storage.test.ts`(저장·예전 데이터), `test/ui-feedback.test.ts`(버튼, 키보드, 이름표, 되돌리기, 기록 지우기).

## 15. 비아이돌 한국 노래의 근거와 서버 정리 (2026-12-26)

**문제.** 아이돌이 아닌 한국 노래(밤편지, 벚꽃 엔딩, 사건의 지평선 등)는 Labs `similar-recordings`가 0개이고(9곡 모두), 태그도 가수 태그 1개가 대부분이라 그래프에서 떨어져 있었다. 추천 근거가 0이었다.

**측정 (2026-12-26, 요청 사이 1.2초, 개인정보 없음).** 아래는 ④ 응답에 **이미 있었지만 버리던** 것이다.

| 확인한 것 | 결과 |
|---|---|
| ④ `tag.release_group` (앨범 태그) | 사건의 지평선 `k-pop, pop`, 벚꽃 엔딩 `rock, indie rock, folk rock, k-pop`. 없는 곡도 많다 |
| ④ `recording.rels` (참여 가수) | 벚꽃 엔딩: `장범준` 등 6명. 형식 `{ artist_mbid, artist_name, type, instrument? }` |
| Labs `similar-artists` | 인기 가수 쪽으로 쏠린다(버스커 버스커: 채지연 44, BIGBANG 42, IU 39 … 10cm 27). 장르가 같은 가수를 앞으로 당기면 낫다 |
| MB `artist-rels` | 쓰지 않는다(503이 잦고 가수마다 한 번 더 불러야 한다). ④의 `recording.rels`로 대부분 같은 정보를 얻는다 |
| 오프라인 `.cache/metadata` 1958곡 | 앨범 태그 있는 곡 1733, 참여 가수 있는 곡 1031 |

**근거 네 가지 (새 외부 주소 없음).**

| 근거 | 출처 | 들어가는 곳 |
|---|---|---|
| A. 앨범 태그 | ④ `tag.release_group` | 자기 태그가 3개 미만인 노래의 태그에 합친다 → 태그 유사도, 장르 |
| B. 참여 가수 | ④ `recording.rels` (`vocal`·`instrument`·`performer`) | 다리 놓기에 참여 가수 2팀 × 2곡, 가수 관계 `member`. `songs.performers`에 저장 |
| C. 비슷한 가수 순서 보정 | 저장된 ③과 `artists.genres` | 다리 놓기에서 점수 ÷ 최고 점수 × (장르가 같으면 2배) |
| D. 가수 관계 선 | 서버가 모음 안에서 계산 | `PoolResponse.relations` → 그래프 선, MMR 유사도, 점수 내역 |

**가수 관계 (`server/evidence.ts` `buildRelations`).**

| kind | 뜻 | 세기 | 무게 (`RELATION_WEIGHT`) |
|---|---|---|---|
| `artist` | 두 노래에 같은 가수가 크레딧에 있다(피처링 포함) | 1 | 0.6 |
| `member` | 한 노래의 참여 가수가 다른 노래의 크레딧 가수다 | 1 | 0.5 |
| `similar` | 한 노래의 주 가수의 비슷한 가수 목록(③)에 다른 노래의 주 가수가 있다 | 점수 ÷ 그 목록의 최고 점수 | 0.5 |

선의 값 = 무게 × 세기. 한 쌍에 여러 종류가 있으면 값이 큰 하나(같으면 `artist` → `member` → `similar` 순). 노래마다 `RELATIONS_PER_SONG`(6)개만 남기고, 한쪽이라도 남기면 그 쌍을 보낸다.

**그래프 규칙 (`src/core/graph.ts`).** 가수 관계는 **두 노래 중 하나라도 함께 들은 선이 없을 때만** 쓴다. 둘 다 있으면 지금 공식 그대로다(아이돌 노래 추천은 바뀌지 않는다). 그 쌍의 가중치는 `w = max(tagSim, 무게 × 세기)`. 관계 쌍은 후보 쌍(4단계)에 들어가고, 떨어진 묶음 잇기(7단계)에서도 `tagSim > 0`이거나 관계가 있으면 쓴다. MMR의 유사도도 `max(태그 또는 함께 들은 값, 관계 값)`이라 태그 없는 같은 가수 두 곡이 5곡에 함께 들어가지 않는다. 관계가 없으면 모든 결과가 이전과 같다. `Link.relation`, `Breakdown.link.relation`으로 점수 내역에 까닭을 적는다(같은 가수의 노래라서 / 연주나 노래로 참여한 가수의 노래라서 / 비슷한 가수의 노래라서 이어졌어요). 나무에서는 함께 들은 데이터가 없는 선이므로 점선이다.

**손 계산 예 (`test/core-relations.test.ts`).** 노래 A, B(같은 가수), C(다른 가수), D(떨어짐). 관계 A–B artist 1, A–C similar 0.5. 선: A–B `0.6`, A–C `0.5 × 0.5 = 0.25`. 취향 없이 A를 들었을 때 α = 0.25: `V_A = 0.25 / (1 − 0.75²) = 4/7`, `V_B = 0.75 · V_A · 0.6/0.85 = 36/119 ≈ 0.3025`, `V_C = 15/119 ≈ 0.1261`. 추천 [B, C].

**`removed` (뺀 곡).**
- 요청 `PoolRequest.removed?: string[]`, 최대 `MAX_FEEDBACK`(200), 형식은 다른 id와 같다. 뺀 곡이 없으면 키를 보내지 않는다. 중복은 서버가 첫 것만 남긴다.
- 서버는 뺀 곡을 이웃, 넓히기, 후보에서 뺀다. **들은 곡, 고른 가수의 노래, 장르 대표곡은 빼지 않는다**(화면이 어차피 추천에서 뺀다).
- 노래 모음 결과를 저장하는 캐시가 없으므로 `removed`는 어떤 캐시 키에도 들어가지 않는다. 외부 요청 본문에도 들어가지 않는다(외부로 "뺐다"는 사실이 나가지 않는다). 옮긴 기록(`moves`)은 보내지 않는다.
- 화면은 모음을 요청할 때마다 `feedback.removed`의 최근 200개를 함께 보낸다. 빼기 자체는 모음을 다시 받지 않는다. 빼고 5초 안에 다른 노래를 들어 새 모음이 오면, 그 뒤 되돌린 곡은 그 모음에 없을 수 있다. 다음 모음부터 다시 나온다.

**가입 가수 번갈아 뽑기.** 원인은 서버 정렬이었다: "맞는 장르 강도 합 → 청취 수 → 이름"으로 줄을 세우고 `limit`에서 자르면, K-pop 정말 좋아요 2 + 록 좋아요 1에서 K-pop 가수 136팀이 120칸을 다 채웠다(기본 노래 DB로 확인: 처음 24팀 중 록 1팀). 지금은 장르마다 줄을 세워 번갈아 뽑는다(정말 좋아요는 한 차례에 2팀). 화면(`signup.ts`)은 그대로다.

**서버가 채워지는 동안 추천이 조금 바뀜: 고치지 않는다.** 같은 저장 상태와 같은 요청이면 모음은 같다(정렬은 모두 값 → id 순서, 무작위 없음). 바뀌는 것은 저장 상태가 바뀌어서다(뒤에서 받은 유사곡 목록, 청취 수, 가수의 노래, 시간 안에 오지 않은 답). 이것은 추천을 낫게 만드는 새 정보다. 막으려면 모음 결과를 저장하고 새 정보를 무시해야 하는데, 좋아진 추천이 늦게 보이고 언제 버릴지 정하는 규칙이 새로 생긴다. 얻는 것보다 잃는 것이 커서 고치지 않고, "채워지면 멈춘다"를 `test/server-pool.test.ts`의 회귀 테스트로 고정한다.

**기본 노래 데이터.** `npm run bootstrap`으로 다시 만들었다(네트워크 없음, `.cache/` 사용). 바뀐 것은 새 키(`performers`, `tags.release_group`)뿐이다. `SCHEMA_VERSION`은 6이다.

**테스트.** `test/core-relations.test.ts`, `test/server-evidence.test.ts`(가짜 세계의 손 계산), `test/server-removed.test.ts`, `test/server-search.test.ts`(번갈아 뽑기), `test/server-pool.test.ts`(채워지면 멈춘다), `test/ui-client-relations.test.ts`, `test/ui-relation-panel.test.ts`, `test/ui-feedback.test.ts`.

## 16. 리캡과 장르 영역 (2026-12-26)

백로그 4번(리캡)과 5번(장르 그룹 영역). 계산은 `src/core/recap.ts`, `src/core/groups.ts`(DOM 없음), 화면은 `src/ui/recap.ts`, `src/ui/groups.ts`. 서버와 API는 바꾸지 않는다.

### 16.1 리캡 (프로필 메뉴 `리캡 보기`, 모달 창)

| 항목 | 결정 |
|---|---|
| 셈 | 단순 횟수(최근 가중치 없음). 들은 기록은 `cleanHistory`와 같은 정리(연달아 같은 곡은 한 번, 최근 100번). 메뉴의 `들은 기록 N`과 같은 기준 |
| 노래 정보 | 이 탭에서 받은 모음들의 노래를 합친 맵(`heardSongs` = 들은 곡 + 지금 모음). 정보가 없는 들은 곡은 세지 않고 `들은 기록 N번 중 노래 정보가 남아 있는 M번을 셌어요`로 알린다(서버는 최근 들은 서로 다른 30곡만 모음에 넣으므로 새로고침 뒤 오래된 기록은 빠질 수 있다) |
| 가수 | `Song.artists`의 id로 센다. 함께 부른 가수도 한 번씩. 이름이 비었거나 `[unknown]`이면 뺀다. 이름은 가장 최근 들은 곡의 표기 |
| 앨범 | 키 = `앨범 이름(앞뒤 공백 제거, 소문자)` + `\|` + `주 가수 id`. 앨범이 없으면 뺀다 |
| 시대 | `eraOf(releaseDate)`, 라벨은 `ERAS`. 날짜가 없으면 뺀다 |
| 장르 | 곡마다 1을 `genresOf`의 장르에 `genreFit` 비율로 나눈다(`genreShares`와 같은 방식). 장르가 없으면 뺀다 |
| 보여 주는 값 | 가수·노래·앨범은 `N번`, 장르·시대는 비율 `N%`(`percents`, 합 100) |
| 순서 | 횟수 큰 순. 같으면 가수·노래·앨범은 더 최근에 들은 쪽, 장르는 `GENRES` 순, 시대는 `ERAS` 순, 그래도 같으면 키 오름차순. 항목마다 최대 10개 |
| 접근성 | 순서 목록. 화면 낭독기는 `1위 BTS 12번`, `1위 K-pop 42퍼센트` 한 줄만 읽고 보이는 줄은 `aria-hidden` |

손 계산 예(`test/core-recap.test.ts`): 기록 `[a1, a1, b1, ghost, a2, a1, u1, b1]`에서 모르는 곡(`ghost`)을 빼고 연달아 같은 곡을 한 번으로 치면 `[a1, b1, a2, a1, u1, b1]`, 6번(모두 알려졌다고 치면 `total` 7). 노래: b1 2번(마지막 5), a1 2번(마지막 3)이라 `b1, a1, u1, a2`. 가수: Alpha(a1, a2, a1) 3번, Beta(b1, a2, b1) 3번, `[unknown]` 제외, 마지막이 더 최근인 Beta가 위. 시대: 2010년대 3, 90년대 2 → 60%, 40%. 장르: a1 재즈 1 ×2, b1 재즈 .5 + 록 .5 ×2, a2 록 1 → 재즈 3, 록 2 → 60%, 40%.

### 16.1.1 세부 장르 (`src/core/small-genres.ts`)

- **표준:** MusicBrainz 공식 장르 목록(`https://musicbrainz.org/ws/2/genre/all?fmt=txt`, 2,232개, 2026-12-26 확인, 태그·장르 자료는 CC BY-NC-SA 3.0). 필요한 이름 61개만 소스에 적고 실행 중에는 요청하지 않는다.
- **두 단계:** 큰 장르 12개의 id와 이름은 그대로다. 세부 장르는 그 아래에 있고, 큰 장르마다 앱의 실제 노래(태그 있는 2,783곡)에서 15곡 이상 나온 것 중 많은 순으로 최대 6개다. K-pop은 해당하는 세부 장르가 없다. `pop rock`, `indie pop`, `soft rock`은 부모가 둘이다.
- **노래의 세부 장르:** 노래의 주 장르 아래에 있는 태그 중 가장 많이 달린 것. 없으면 큰 장르만 보인다. 색과 영역은 큰 장르의 것을 쓴다.
- **추천:** 고른 세부 장르의 태그를 가입 취향 벡터에 `강도 × 1`만큼 더한다. 아무것도 고르지 않으면 결과가 이전과 똑같다.
- **저장:** 프로필의 `small`(없으면 필드도 없음). `tune:v3`의 버전은 그대로이고, 옛 코드는 이 필드를 무시한다. 서버에는 보내지 않는다.

### 16.2 장르 영역

| 항목 | 결정 |
|---|---|
| 주 장르 | 노래의 `genresOf(vector)[0]`(벡터는 지금 모음의 `vectorsOf`). 장르가 없는 노래와 나(ME)는 넣지 않는다 |
| 묶기 | 장르마다 단일 연결(두 노래 중심 거리가 `link` 이하이면 같은 덩어리, 사슬 포함). `link = clamp(1.4·√(W·H/n), 40, 110)` px(확대 전 좌표). 3곡 이상(`MIN_GROUP`)만 |
| 모양 | 덩어리의 노래마다 반지름 `r = link/2 + 8`인 원. 한 덩어리의 원들은 `opacity .12`인 `<g>` 하나에 불투명 채움으로 그려 덩어리 안 겹침이 진해지지 않는다. 테두리 없음 |
| 색 | 12장르 고정 표(`GROUP_COLORS`): K-pop #0072B2, 팝 #E05AA8, 록 #8C5A2B, 얼터너티브·인디 #7B4FC9, 힙합 #E3C200, R&B·소울 #E06A00, 일렉트로닉·댄스 #00A6B8, 재즈 #2B3A8C, 컨트리·포크 #8A9A2B, 메탈 #4A4F57, 레게 #2E9E4F, 발라드·싱어송라이터 #7FC4F0. 빨강 계열 없음, 이름 글자색은 흰 바탕 4.5:1 이상. 색약 모의에서 가장 가까운 쌍이 9 이상이라 이름을 늘 함께 적는다 |
| 이름 | 덩어리마다 장르 이름 하나(가장 위 원의 위 가장자리에서 14px 아래, 11px 굵게, 흰 테두리). 화면 안으로 당기고, 먼저 놓은(큰 덩어리) 이름과 겹치면 뺀다. `label` 클래스는 쓰지 않는다(누르기 판정이 그 클래스를 본다) |
| 순서 | 큰 덩어리부터(곡 수 내림차순 → `GENRES` 순 → 첫 id) |
| 층 | `<svg>`의 첫 자식(선보다 뒤). `aria-hidden`, `pointer-events: none`. 누르기, 돋보기, 키보드를 막지 않는다 |
| 확대·끌기 | 층 전체에 `translate scale` 하나, 이름은 `scale(1/k)`로 글자 크기 유지 |
| 돋보기 | 영역은 움직이지 않는다 |
| 애니메이션 | 새 장면이 움직이기 시작하면 즉시 숨기고(`data-moving`), `finish()`에서 새 장면의 최종 위치로 다시 계산한 영역을 0.2초에 걸쳐 보인다. 노드 위치는 바뀌지 않는다 |
| 켜기/끄기 | 그래프 아래 `장르 영역` 버튼(`aria-pressed`), 기본 켜짐. 끄면 `tune:groups`에 `"off"`, 켜면 키를 지운다(개인정보 아님, 프로필 삭제와 무관) |
| 범례 | `표시 설명` 팝업에 12장르 색 견본과 한 줄 설명 |

- **테스트:** `test/core-recap.test.ts`(손 계산 예), `test/core-groups.test.ts`(거리 공식, 단일 연결, 3곡, 입력 불변, 150곡 시간), `test/ui-recap.test.ts`, `test/ui-groups.test.ts`(층, 색, 저장, 노드 위치 불변, 앱 연결).

## 17. 음악 플랫폼 연동 (2026-12-26)

구현 지시서: `docs/impl/D-platform-connect.md`. 프로필 메뉴 `연동하기`에서 다른 서비스의 들은 기록을 가져와 추천에 반영한다. 동작하는 것은 ListenBrainz 하나다.

### 17.1 결정

| 항목 | 결정 | 이유 |
|---|---|---|
| 동작하는 연동 | **ListenBrainz 하나** | 공개된 들은 기록을 사용자 이름만으로, 키 없이 받을 수 있다 |
| Last.fm | **준비 중** | 2026-12-26 현재 API 약관이 **유료 Pro 계정**을 요구하고, 데이터는 "임시 저장"만 허락하며, 사용 상한(50MB)과 AI·머신러닝 개발 금지 조항이 있다 |
| ListenBrainz 토큰 | 받지 않는다 | 기록 읽기에는 필요 없다. 저장할 비밀값이 없어야 지우기와 개인정보가 단순하다 |
| 사용자 이름 저장 위치 | 브라우저의 `tune:v3`(`link`)에만 | `프로필 삭제` 한 번으로 모두 지워지고, 서버는 사용자를 기억하지 않는다 |
| 서버 저장 | 새 표 없음, `SCHEMA_VERSION` 그대로 | 서버는 기록을 받아 노래를 맞춘 뒤 돌려주기만 한다. 맞춘 노래 정보는 기존 `songs` 표(캐시)에 들어간다 |
| 읽는 기록 수 | 최근 300번을 한 번의 요청으로 | |
| 가져오는 기록 수 | 노래를 찾은 것 중 최근 100번까지 | 들은 기록 한도가 100(`MAX_HISTORY`)이고, 서버 모음은 최근 30곡만 쓴다 |
| 이름으로 찾기 | 서로 다른 곡 100개까지, Labs `acr-lookup`에 50개씩 | 한 번에 여러 곡을 물을 수 있다 |
| 기록 합치기 | 가져온 기록(시각 순) 다음에 직접 들은 기록, 합쳐서 최근 100번 | 기존 기록에는 시각이 없다. 앱에서 직접 누른 것이 지금의 뜻이므로 더 최근으로 친다 |
| 다시 가져오기 | 이전에 가져온 기록을 통째로 바꾼다 | 중복이 생기지 않는다 |

### 17.2 플랫폼 확인 결과 (확인일 2026-12-26)

| 플랫폼 | 들은 기록 API | 결정 | 출처 |
|---|---|---|---|
| ListenBrainz | `GET /1/user/{이름}/listens?count=N`. 최신순, 기본 25, 최대 1000. 없는 사용자는 404. 토큰 없이 공개 사용자에게 200. 응답 헤더에 `X-RateLimit-*` | **사용** | [API 문서](https://listenbrainz.readthedocs.io/en/latest/users/api/core.html) |
| ListenBrainz Labs `acr-lookup` | `POST labs.api.listenbrainz.org/acr-lookup/json`. 본문 `[{artist_credit_name, recording_name}, …]`. 못 찾은 행은 답에 없다. 키 없음 | **사용**(이름으로 찾기) | [Labs](https://labs.api.listenbrainz.org/acr-lookup) |
| ListenBrainz `metadata/lookup` | `Authorization: Token` 필요 | 쓰지 않음 | [문서](https://listenbrainz.readthedocs.io/en/latest/users/api/metadata.html) |
| Last.fm | `user.getRecentTracks`, `api_key` 필수. 약관상 Pro 계정 필수, 임시 저장만, 50MB 상한, AI·ML 개발 금지 | 준비 중 | [약관](https://www.last.fm/api/tos) |
| Spotify | `GET /v1/me/player/recently-played`(최근 50곡). 2026-02부터 개발 모드는 Premium, 5명까지, 공개하려면 심사 | 준비 중 | [공지](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security) |
| Apple Music | `GET /v1/me/recent/played/tracks`. 유료 개발자 프로그램과 사용자 토큰 필요, 요청당 10개 | 준비 중 | [문서](https://developer.apple.com/documentation/applemusicapi/get-v1-me-recent-played-tracks) |
| YouTube Music | 공식 공개 API 없음(이번에 새로 확인하지 못함) | 준비 중 | — |
| 멜론, 지니, FLO, 벅스 | 공개 개발자 API 문서를 찾지 못함(없다는 공식 발표도 못 찾음) | 준비 중 | — |
| Deezer | OAuth. 2025-06 커뮤니티 공지로 API 이용이 막힘. 약관이 데이터베이스 구축·AI 사용을 금지(2.1) | 준비 중 | [약관](https://developers.deezer.com/termsofuse) |

### 17.3 맞추는 규칙 (`server/connect.ts`)

1. ListenBrainz가 준 노래 id(`mbid_mapping.recording_mbid`, 없으면 `additional_info.recording_mbid`)를 노래 정보(④)로 확인한다. 정보가 있으면(모르는 id가 아니면) 그 곡이다.
2. id가 없거나 모르는 id면, 저장소에서 `plainTitle(제목)`과 `plain(주 가수)`가 같은 노래를 찾는다.
3. 그래도 없으면 최근 곡부터 100곡까지 Labs `acr-lookup`에 50곡씩 묻는다.
4. 이름으로 찾은 곡도 노래 정보를 받아 확인한다. 못 받은 곡은 찾지 못한 곡이다.
5. 최근 기록부터 노래를 찾은 기록 100번이 될 때까지를 "살펴본 범위"로 한다. `found` = 그 안에서 찾은 서로 다른 노래 수, `missed` = 그 안에서 못 찾은 서로 다른 곡(제목 + 주 가수) 수.
6. 2–4단계의 외부 요청이 실패하거나 시간이 다 되면 그때까지 찾은 것으로 답하고 `degraded: true`.

오류: 404 → `user_not_found`, 401·403 → `private`, 한 번에 하나만(`busy`, 429), 차단 페이지·429·5xx가 재시도 뒤에도 계속되면 `rate_limited`, 연결 실패·이해 못 할 답은 `unavailable`, 30초 초과는 `timeout`. 서버 로그에는 호스트, 상태, 시간만 남고 사용자 이름은 없다.

### 17.4 추천에 미치는 영향

- 가져온 기록은 `app.ts`의 `counted()`(가져온 것 → 직접 들은 것, 최근 100번)로 `basis`, 노래 모음 요청의 `history`, 리캡, 메뉴 숫자에 들어간다. 계산은 직접 들은 기록과 똑같이 한다(최근일수록 무겁게, `DECAY`). `history`는 이 앱에서 직접 누른 기록만 뜻한다.
- 서버 모음은 최근 서로 다른 30곡만 쓰므로, 직접 들은 곡이 30곡을 넘으면 가져온 기록은 모음에 거의 영향이 없다. 가입 직후처럼 직접 들은 곡이 적을 때 가장 크게 반영된다.
- 직접 들은 곡이 없으면 `방금 들은 곡`은 가져온 기록의 마지막 곡이다. 가져온 곡도 그래프에서는 `전에 들은 곡`으로 보인다(따로 표시하지 않는다).
- `기록 지우기`는 가져온 기록도 지우고(연결은 남음) `되돌리기`로 돌아온다. 같은 계정이 아직 연결되어 있을 때만 돌아온다. `프로필 삭제`는 연동 정보를 지운다.

### 17.5 테스트

`test/server-connect.test.ts`(맞추기, 오류, 호스트 간격, 로그에 이름 없음, 주소), `test/ui-listens.test.ts`(저장 호환, 합치기), `test/ui-client-connect.test.ts`(주소, 답 검사, 시간 제한 2배), `test/ui-connect.test.ts`(창, 키보드, 가져오기·취소·해제, 기록 지우기·되돌리기).

## 18. 추천 카테고리 (2026-12-26)

구현 지시서: `docs/impl/v2/1-category-recs.md`. 계산은 `src/core/category.ts`와 `recommend(…, genre)`, 화면은 `src/ui/category.ts`, 상태는 `app.ts`의 `category`·`views`·`engine()`.

- **자리 (2026-12-27 변경):** 추천 패널 목록 화면의 맨 위, `추천 5곡` 제목 바로 위. 전에는 헤더 아래에 그래프와 패널을 모두 덮는 한 줄이었다. 까닭, 내 취향, 공식 비교 화면에서는 숨는다. 넘치면 옆으로 밀고 고른 버튼을 가운데로 데려온다(줄만 움직이고 페이지는 그대로). 휴대폰에서는 고른 뒤 목록이 짧아져도 목록 화면의 높이를 유지해 페이지가 튀지 않는다(`panel.hold()`). 기다리는 동안의 `aria-busy`는 목록에만 붙어 줄은 계속 쓸 수 있다.
- **같은 점수, 다른 후보:** 카테고리는 추천 후보만 그 장르(`inGenre`: `genresOf`에 들고 `genreFit ≥ 0.2`)로 거른다. 걷기 점수, 취향 배율, 나무는 `종합`과 같다.
- **줄의 장르:** `listenRecap(basis(), heardSongs).genres`의 순서로 3개, 모자라면 가입 장르(강도 → `GENRES` 순). 답을 기다리는 노래는 답이 온 뒤에 센다. 고른 장르가 빠지면 마지막 자리에 둔다.
- **노래가 모자랄 때:** 모음에서 추천할 수 있는 그 장르의 노래가 `CATEGORY_ENOUGH`(10)곡보다 적으면 `genre`를 넣어 다시 묻는다. `×`로 여러 곡을 빼서 `CATEGORY_LEAST`(5)곡보다 적게 남아도 다시 묻는다(뺀 곡은 오지 않고, `되돌리기`를 하면 앞의 모음으로 돌아간다). 서버는 원래 모음은 그대로 두고 `CATEGORY_WANTED`(12)곡이 되도록 저장된 노래에서 골라 `genre.songs`로 따로 준다(앞에서 고른 노래가 그 모음에서 그 장르로 치이지 않으면 다음 노래로 최대 5번). 150곡을 넘으면 `genre.without`(자리가 남아 들어온 노래)을 뺀다. 화면은 이것을 그 카테고리에만 쓰므로 `종합`은 바뀌지 않는다.
- **새 외부 요청:** 없음(더한 노래의 정보가 없을 때 ④ 한 번). 서버는 모음 답을 저장하지 않으므로 캐시 키는 바뀌지 않는다. 더한 노래는 쓴 시각이 새로워진다.
- **측정 (가상 사용자 80명, 카테고리 1,110번):** 5곡이 안 나온 경우가 6~12% → 0%. 더 물은 경우 13~29%. 서버 계산 22~32ms(중앙값).
- **순위 조정:** `Move.list`에 옮긴 목록을 적는다(`종합`이면 없음). 정확한 자리는 그 목록에서만, 두 곡의 순서는 모든 목록에서 지킨다.

## 19. 연결한 플랫폼의 리캡 (2026-12-26)

구현 지시서: `docs/impl/v2/2-platform-recap.md`. 서버 `server/platform-recap.ts`, 계산 `playedRecap`(`src/core/recap.ts`), 화면 `src/ui/platform-recap.ts`(상태)·`recap-store.ts`(저장)·`recap.ts`(창).

- **셈:** 연결했으면 플랫폼이 준 것만 센다. 연달아 같은 곡도 모두 센다. 제목(`plainTitle`)과 주 가수가 같으면 한 곡이다. 추천 계산과 추천 카테고리는 전처럼 `counted()`를 쓴다.
- **받는 순서:** ① `GET LB/stats/user/<이름>/recordings?range=this_month|this_year|all_time&count=1000`. 기간의 시작이 맞고 7일 안에 계산된 것만 쓴다. 더 오래됐으면 마지막 들은 기록 1개를 보고, 그 뒤로 들은 것이 없을 때만 쓴다. ② 못 쓰면 `GET LB/user/<이름>/listens?count=1000&max_ts=…`를 기간의 시작까지, 최대 10번.
- **막혔을 때:** `upstream.request`의 `area: 'stats'`는 봇 확인 페이지가 와도 통계 주소만 10분 쉬게 한다. 다른 주소의 차단은 전처럼 호스트 전체를 쉬게 한다. 204는 빈 답(null)이다.
- **장르와 시대:** 많이 들은 500곡을 노래 정보(④, 100곡씩)로 찾는다. 노래 모음과 같은 방식(`chooseTags` → `vectorizeTags` → `genresOf`)이고, 저장된 노래는 다시 묻지 않는다.
- **측정 (공개 계정 하나):** 올해 349번 172곡 → 4초, 장르·연도 98.6%. 전체는 통계로 66,555번(1,000곡) 10초, 63%. 통계 없이 10,000번(3,481곡)을 세면 32초, 51%.

## 20. 검색 판정 (2026-12-26)

구현 지시서: `docs/impl/v2/4-search-intent.md`. 근거는 `server/search-intent.ts`, 판정은 `src/core/intent.ts`(서버와 화면이 함께 씀).

- **근거(`Evidence`):** 찾은 노래마다 띄어쓰기를 없앤 검색어가 제목과 같은지(`song`), 가수 이름과 같은지(`artist`), 한쪽 끝이 가수 이름이고 나머지가 제목이나 제목의 앞부분(2자 이상)인지(`both`), 앞부분만 맞는지(`songStart`, `artistStart`)를 본다. 값은 맞는 노래의 청취 수 중 가장 큰 것이다. 커버·리믹스는 `song`에 넣지 않는다.
- **판정:** `both` → 노래+가수. `song`과 `artist`가 함께면 큰 쪽이 먼저. 하나만 있으면 그것. 없으면 앞부분 일치가 큰 쪽. 세 답(`local`, `songs`, `artists`)의 근거는 항목마다 큰 값으로 합친다.
- **순서:** 노래·노래+가수·노래가 큰 쪽 → 노래, 가수. 가수 → 그 가수, 그 가수의 노래, 다른 가수.
- **띄어쓰기 없는 검색어:** 아는 가수 이름이 한쪽 끝에 있으면 둘로 나눠 저장된 노래를 찾는다. 외부에는 3자 이상 한글 이름이거나 저장된 노래로 확인됐을 때만 나눠서 묻는다. 검색 하나의 외부 요청 수는 전과 같다.
- **이름:** `KOREAN_NAMES`에 더해 줄임말과 한글 이름(`방탄`, `블핑`, `라디오헤드` 등)을 `search-intent.ts`에 둔다. 저장된 검색 글에는 넣지 않으므로 DB를 다시 만들지 않는다.
- **한 글자 검색어:** 가수는 이름이 정확히 같은 것만(없으면 그 글자로 시작하는 것), 노래는 그 글자로 시작하는 제목만 찾는다. `ONE_LETTER`(`비`, `딘`, `넬`, `린`, `퀸`)는 같은 영어 이름의 다른 가수가 있어 MusicBrainz id로 정하고, 같은 제목의 노래보다 먼저 둔다. 검색어 전체가 그 글자일 때만이다(`비 오는 날`은 아니다).
- **저장된 이름과 표기가 다른 것:** `혁오`는 가수 이름이 한글, 노래의 표기는 `hyukoh`다. `artistNamesOf`가 두 이름을 모두 본다. 자료에 영어 제목만 있는 노래는 `LATIN_TITLES`에 가수별로 적는다(지금은 `빈지노 아쿠아맨` → `Aqua Man` 하나). 외부 요청 수는 같다.
- **정확도 (정답이 있는 검색어 55개, 실제 서비스):** 첫 줄이 맞은 것 27 → 53. 노래 10→17/18, 가수 13→15/15, 노래+가수 1→16/16, 겹치는 이름 3→5/6. 저장된 노래 검색은 중앙값 3ms → 7ms.

## 21. 연결 강조, 추천 흐름, 소리 물결 (2026-12-27)

`src/ui/focus-links.ts`(강조), `flow.ts`(빛), `ripple.ts`(물결), `fx.css`. 언제 켜고 끄는지는 `tree.ts`의 `relate`·`sendFlow`·`sound`가 정하고, `app.ts`는 `tree.flow(id)`(빨간 노래나 목록의 줄을 누를 때)와 `tree.sound(now)`(미리듣기 상태)만 부른다. 위치, 누르기 판정, 렌즈, 계산은 건드리지 않는다.

- **연결 강조:** 100ms 머물면 svg에 `data-links="on"`, 남는 노래와 선에 `lit`을 붙인다. 프레임마다 하는 일은 없고 옅어지는 것은 CSS(150ms)다. `off`는 돌아오는 150ms 동안만 있다. 장면이 바뀌면 속성을 바로 떼어 장면 애니메이션의 투명도가 늦지 않게 한다. 한 노래에서 바로 옆 노래로 가면 앞의 강조가 다음 것이 정해질 때까지 남고, 그 노래도 지나치면 꺼진다. 마우스와 키보드 중 마지막에 쓴 쪽을 따른다(`byKeys`). 프로그램이 준 포커스, 손가락은 세지 않는다.
- **다른 기능과 함께:** `keepLit(svg, ids)`나 클래스 `keep-lit`이 붙은 노래는 옅어지지 않는다. 누르기 전 미리 보기가 쓴다.
- **추천 흐름:** 1,000ms에 한 곡 더 지날 때마다 75ms, 최대 1,300ms. 매 프레임 노래의 지금 화면 위치를 읽어 그리므로 확대, 끌기, 렌즈를 따라간다. 장면이 움직이는 중에 고르면 멈춘 뒤에 시작한다. 숨은 탭에서는 시간으로 끝낸다.
- **소리 물결:** 재생기의 `playing`은 소리보다 먼저 오므로 `seconds > 0`부터 켠다. 진행 보고(50ms마다)가 300ms 끊기면 끈다. 밖에서 일시정지하거나 불러오다 멈춘 경우다. 고리는 CSS 애니메이션이고 위치만 `place()`에서 맞춘다.
- **층:** 빛과 물결은 선 위, 노래 아래. 모두 `aria-hidden`, `pointer-events: none`.
- **측정 (151곡, 1280×800, 화면 없는 브라우저):** Chrome은 강조를 켰다 껐다 해도, 빛과 물결에서도 프레임 중앙값 16.7ms, 최대 16.8ms. 프레임당 일은 강조 5.5ms(그냥 지나갈 때 3.0ms), 빛 1.1ms, 물결 1.4ms, 쉴 때 0.2ms. WebKit은 중앙값 17ms, 강조 때 300프레임 중 7개가 20ms를 넘었다(최대 28ms). Chrome을 4배 느리게 하면 강조가 옅어지는 동안 프레임이 빠진다(p95 50ms, 그냥 지나갈 때 16.8ms).
- **테스트:** `test/ui-focus-links.test.ts`, `test/ui-fx-app.test.ts`.

## 22. 누르기 전 미리 보기, 장르 영역 누르기, 추천 변화 보기 (2026-12-27)

`추천 변화 보기`는 코드에서 `rewind`(되감기)다. 처음 이름 `되감기`는 처음 써 본 사람이 음악 버튼으로 보아 바꿨다.

파일: `src/ui/preview-effect.{ts,css}`, `src/ui/area-press.{ts,css}`, `src/ui/rewind.{ts,css}`. `tree.ts`, `groups.ts`, `panel.ts`, `category.ts`, `app.ts`에는 부르는 자리만 있다.

- **미리 보기:** 600ms 머물면 `engine().recommend(…, listensOf(appendListen(base, id), link), …, restoreSong(feedback, id), category)`를 한 번 계산해 지금 5곡과 비교한다(`effectOf`). 대상은 `relate()`가 정한 노래 중 누르면 기록될 것뿐이다(검은 노래는 23장부터 빠진다). 답을 기다리는 동안(`owed`), 옛 공식, 되감기에서는 계산하지 않는다. 연결 강조와 함께 쓰도록 `keepLit`으로 해당 노래를 흐리지 않는다. 설명창은 새 순위 원을 덜 가리는 쪽(위·아래)에 놓는다.
- **측정:** 계산과 그리기를 합쳐 Chrome 3~8ms, WebKit 3~11ms(약 150곡, 5번 들음), Node에서 30번 들은 기록이면 중앙값 4.5ms. 기준 30ms보다 짧아 나누거나 저장해 두지 않는다.
- **영역의 자리:** 영역 층은 `pointer-events: none`인 채로 두고 좌표로 찾는다. 이름(4px 여유) → 원 안에서 가장 가까운 노래의 영역. 노래는 12px 안이면 노래가 먼저, 이름 위에서는 3px 안에 닿은 노래만 먼저다. 움직이는 동안과 더블클릭의 두 번째는 세지 않는다.
- **맞추는 화면:** `fitView`는 그래프 안에 보이는 부분만 재고 1~4배, 여백 16px. `wish.at`(그 화면)과 `wish.area`(장르와 노래 id)로 기억한다. 비율만 남기는 규칙(`keepZoom`)을 만나거나 사람이 화면을 움직이면 지워진다. 확대를 그대로 두고 다시 그릴 때(`keepView === true`) 새 장면에서 같은 노래가 가장 많은 영역에 다시 맞춘다(8px, 3% 넘게 다를 때만).
- **되감기:** `seen()`이 `basis()`의 앞 n개를 돌려주고 계산과 장면만 이것을 쓴다. 기록, 저장, 요청, 카테고리 줄의 순서는 계속 지금 것을 쓴다. 상태를 바꾸는 모든 길은 먼저 `leaveRewind()`(바로 뒤에 다시 그릴 때) 또는 `backToNow()`를 부른다. 단계 하나는 계산과 배치를 합쳐 46~111ms이고 대부분 배치다. 줄의 높이는 원래 줄과 같아야 한다(다르면 그래프 크기가 바뀌어 확대가 풀린다).
- **표지:** 되감기를 열 때 이미 받은 표지만 쓰고 그 그림을 들고 있는다. 놓으면 브라우저가 다시 요청할 수 있다. 되감는 동안 서버 요청 0번을 확인했다.
- **휴대폰의 찾는 중 알림:** 그래프 위 알림과 같은 글을 추천 제목 아래(`.panel-line`)에도 둔다. 899px 이하에서만 보이고 `aria-hidden`이라 화면 낭독기는 한 번만 읽는다. 원래 있던 빈틈을 쓰므로 목록이 움직이지 않는다.
- **빗나간 클릭 (처음 써 본 사람의 확인 뒤):** 빈 곳은 모든 노래의 가장자리에서 24px(`AREA_CLEAR`, 작은 노래의 가운데에서 약 28px) 넘게 떨어지고, 마지막 노래를 누른 지 700ms가 지났고, 기다리는 노래가 없을 때만 영역으로 센다. 렌즈가 노래를 밀어내므로 그려진 자리와 렌즈가 없을 때의 자리를 모두 본다. 이름은 늘 눌리지만 이어 누르는 동안에는 12px 안의 노래가 먼저다. 휴대폰 첫 화면에서는 영역의 약 19%, 1280px에서는 약 45%가 누를 수 있는 빈 곳이다.
- **고른 장르의 5곡이 보이게:** 앱이 정한 화면(처음 화면이거나 `wish.fitted`)일 때만 `showSongs`가 5곡과 나를 모두 담는 화면(1~1.33배)으로 옮긴다. 처음 화면에 다 보이면 움직이지 않는다. 사람이 움직이면 `fitted`가 사라지고 다시 건드리지 않는다.
- **`최종 선택`과 뒤로 가기:** `src/ui/back-close.ts`. 열 때 기록 하나를 더하고, 다른 방법으로 닫으면 `history.back()`으로 뺀다. 열린 채 새로고침하면 시작할 때 뺀다. 카드가 회색 무늬였던 까닭은 목록이 받은 250px 표지 대신 500px을 새로 받느라 몇 초가 걸렸기 때문이다. 이제 250px 위에 500px을 얹는다.
- **테스트:** `test/ui-graph-press.test.ts`, `test/ui-back-close.test.ts`.

## 23. 노래 화면과 기록 하나 되돌리기 (2026-12-27)

잘못 누른 곡 하나만 되돌릴 방법이 없던 것을 고쳤다. 파일: `src/ui/history.ts`, `src/ui/offers.ts`, `src/ui/song.css`, `app.ts`(`showSong`, `takeBack`, `takeOut`, `changeListens`), `panel.ts`(노래 화면), `tree.ts`(검은 노래의 설명과 미리 보기 대상).

- **노래 화면:** `showSong(id)`는 이름을 아는(`known`) 어떤 노래든 연다. 추천 곡이면 전과 같은 까닭 화면이고, 까닭을 보려고 연 화면(`asReason`)은 그 곡이 추천에서 빠지면 목록으로 돌아간다. 그 밖의 화면은 추천이 바뀌어도 남고, 그 곡이 추천이 되면 까닭이 나온다.
- **기록은 하나하나가 물건이다:** `base`와 `pending`은 id가 아니라 `Listen` 객체의 목록이다. 같은 곡을 두 번 들으면 객체도 둘이라, 답이 오거나 다른 탭이 바꾼 뒤에도 "이 기록 하나"를 뺄 수 있다. 저장, 서버, 계산에는 `idsOf()`의 id만 간다(최근 100개, 이어진 같은 곡은 하나). 저장 형식은 그대로다.
- **100개 한도:** 100개를 넘긴 오래된 기록은 이 탭의 목록에만 남겨 둔다. 그래서 누르기를 되돌리면 밀려났던 기록이 돌아온다. `기록에서 빼기`는 먼저 100개로 자르므로 밀려난 기록이 되살아나지 않는다.
- **되돌려 넣기(`putBack`):** 빼기 전과 뺀 뒤의 목록을 기억한다. 그 사이에 빠진 것만 원래 자리에 넣고, 그 뒤에 누른 것은 뒤에 두며, 다른 까닭으로 사라진 것(정보가 없는 곡 등)은 되살리지 않는다. `기록 지우기`의 되돌리기도 이것을 쓴다.
- **다른 탭(`adopt`):** 저장된 id 목록과 가장 긴 공통 순서로 맞춰 남은 기록은 같은 객체로 둔다. 같은 곡이 둘이면 앞의 것을 고른다.
- **되돌리기 알림(`offers.ts`):** 듣기와 `기록에서 빼기`의 제안(`waits`)은 새 추천을 찾는 동안(`owed`) 남고, 답이 화면에 나온 때부터 5초를 센다. 시작한 지 30초를 넘기지 않는다. 다른 제안은 5초다. 제안마다 자기 시간이 있고 가장 새것이 보인다. 쓰면 그 앞의 것이 남은 시간만큼 다시 보인다. 할 일이 없어진 제안(다른 탭에서 뺐다, 기록되지 못했다, 뺀 곡을 들었다)은 `valid()`로 건너뛴다. 되돌리기가 아닌 알림은 위에 보였다가 닫으면 제안이 돌아온다. 이어지는 되돌리기가 같은 자리에 오므로 더블클릭의 두 번째와 누르고 있는 키는 세지 않는다. 화면 낭독기에는 한 번만 알린다.
- **노래 모음:** 되돌린 상태를 전에 본 적이 있으면 그때의 모음으로 돌아가고 요청하지 않는다(25장). 처음 보는 상태면 0.5초 뒤 한 번 요청한다. 그래서 이어서 되돌려도 요청은 많아야 하나다.
- **이어지는 데이터가 없는 곡의 안내:** 되돌리기를 가리지 않도록 오류 알림 자리에 함께 보인다.
- **한계:** 듣기 전에 ×로 뺐던 곡이라는 표시(`wasRemoved`)는 저장하지 않는다. 새로고침한 뒤나 다른 탭에서 빼면 다시 뺀 곡이 되지 않는다.
- **테스트:** `test/ui-take-back.test.ts`, `test/ui-category.test.ts`(카테고리), `test/ui-multi-press-verify.test.ts`(누르기, 되돌리기, 빼기, 답, 다른 탭을 섞은 무작위 순서를 간단한 모형과 비교).

## 24. 검색 결과의 두 버튼, 뺀 곡 목록, 기록 지우기 확인 (2026-12-27)

처음 써 본 사람의 확인에서 나온 세 가지. 파일: `src/ui/search.{ts,css}`, `src/ui/removed.{ts,css}`, `src/ui/menu.ts`(`createClearDialog`), `server/pool.ts`(`removed`), `app.ts`.

- **검색 결과의 줄:** `li[role=none]` 안에 `div[role=option]`과 버튼 묶음이 나란히 있다. 선택지(option) 안에는 버튼을 둘 수 없기 때문이다. 버튼 묶음은 `aria-hidden`이고 버튼은 `tabindex=-1`이다. 입력 칸의 설명(`aria-describedby`)이 노래를 고르면 열리는 화면에 같은 버튼이 있다고 알린다.
- **누르기의 뜻:** 줄이나 Enter → `showSong(id)`(기록 없음), `들었어요` → `listen(id)`(추천 중인 곡도 기록), ▶ → 패널과 같은 재생기. 검색으로만 아는 노래는 `meet()`으로 이름을 먼저 기억한다.
- **늦은 답과 누르기:** 줄은 자리마다 다시 쓰므로, 손을 댄 순간(`pointerdown`)의 노래와 뗄 때의 노래가 다르면 그 누르기를 버린다. 다른 노래가 기록되지 않게 하려는 것이다.
- **미리듣기가 멈추는 때:** 추천에 있던 곡이 추천에서 빠질 때만 멈춘다. 추천에 없던 곡(검색 결과)은 새 추천이 와도 끝까지 나온다.
- **뺀 곡의 이름:** 저장된 것은 id뿐이고(`tune:v3`는 그대로), 뺀 곡은 노래 모음에도 없다. 그래서 서버가 `/api/pool`의 답에 이름을 함께 보낸다. 저장 형식을 바꾸지 않고, 이 기능 전에 뺀 곡도 이름이 나온다. 서버가 읽을 때마다 쓴 시각이 바뀌어 캐시 정리에서도 늦게 지워진다. 그래도 모르면 `알 수 없는 노래`로 나오고 되돌릴 수는 있다.
- **다시 추천받기:** 지금 모음에 있는 곡이면 다시 계산만 한다. 없으면 새 모음을 받는다. 같은 곡의 5초 `되돌리기`가 떠 있으면 닫는다. 초점은 그 자리의 다음 곡, 마지막 곡이면 `추천 5곡` 제목으로 간다. 다른 탭에서 빼거나 되돌린 곡은 이름이나 노래가 여기 없을 때만 모음을 새로 받는다.
- **기록 지우기:** `프로필 삭제`와 같은 창(`createQuestion`). 지울 것이 있는 항목만 적는다. 바깥 누르기는 누른 곳과 뗀 곳이 모두 바깥일 때만 취소다. 닫히면 초점은 프로필 버튼으로 간다. 다른 탭에서 프로필을 지우면 창도 닫힌다.
- **테스트:** `test/ui-removed.test.ts`, `test/ui-search.test.ts`(두 버튼), `test/server-removed.test.ts`(이름).

## 25. 같은 상태면 같은 5곡 (2026-12-27)

파일: `src/ui/pool-store.ts`, `app.ts`(`keptPool`, `returnToPool`, `storePool`, `requestPool`), `src/api/client.ts`(`readPool`).

- **원인 (빈 서버로 재현):** 추천은 노래 모음에서 계산하는데, 같은 상태에도 모음이 달랐다. (1) 새로고침과 되돌리기가 매번 서버에 다시 물었고, 서버는 답한 뒤에도 뒤에서 목록을 더 받아 두므로 같은 질문의 답이 달라졌다(두 곡을 들은 뒤 곧바로 새로고침: 150곡 중 24곡이 다르고 선 746개 → 1,015개. `degraded`는 아니었다). (2) ×와 `다시 추천받기`는 화면의 모음에서 다시 계산만 하는데, 새로고침은 뺀 곡을 넣어 물었으므로 질문 자체가 달랐다(8곡이 다름).
- **고친 것:** 모음을 그 상태와 함께 둔다. 상태(`keyOf`)는 취향과 센 기록이다. 뺀 곡은 넣지 않는다. 계산에서 빠지므로 모음에 있어도 되기 때문이다. 대신 `fits()`가 되돌아온 곡이 모음에 있고 뺀 곡의 이름을 아는지 본다. 장르는 상태에 넣지 않고, 장르마다 받은 답을 같은 항목에 함께 둔다.
- **두는 곳:** 메모리에 최근 8개(되돌리기), 브라우저의 `tune:pool`에 지금 상태 하나(새로고침, 다른 탭). 선의 양 끝 id를 자리 번호로 바꿔 213KB인 답이 약 90KB가 된다. 장르 답은 최근 3개까지. IndexedDB 대신 localStorage를 쓴 것은 바로 읽을 수 있어 첫 화면 전에 순서가 섞이지 않고, 크기가 한도(약 5MB)에 비해 작기 때문이다.
- **쓰지 못해도 해가 없다:** 못 쓰거나 못 읽으면 서버에 묻는다. 저장 공간이 차서 `tune:v3`를 못 쓰면 `tune:pool`을 지우고 다시 쓴다. 형식이 바뀌면 `VERSION`을 올린다. 읽은 것은 서버의 답과 같은 검사를 거친다.
- **언제 다시 묻나:** 새로고침하거나 그 상태를 다시 요청할 때, 받은 지 하루(`degraded`이거나 가수의 노래가 덜 왔으면 10분)가 지났을 때만. 보고 있는 동안 저절로 바꾸지 않는다. 부족한 답도 10분 동안은 같은 5곡을 지키는 쪽을 골랐다. 새로 묻다가 실패하면 오래된 것을 쓴다. 이 탭에서 되돌릴 때는 나이를 보지 않는다.
- **지우기:** 저장된 기록과 다른 상태의 모음은 다음에 그릴 때 지운다. 그래서 누른 직후, `기록 지우기`, 연동 해제 뒤에는 남지 않는다. `프로필 삭제`도 지운다. 밖으로 나가는 것은 없다.
- **두 탭:** 같은 상태를 두 탭이 동시에 물으면 먼저 저장한 답을 둘 다 쓴다.
- **남는 차이:** 하루가 지난 뒤의 새로고침, 요청이 실패해 지금 있는 노래로 추천한 상태의 새로고침, 8개보다 오래된 상태로 돌아가기는 다시 묻는다. 새로고침 뒤 리캡과 카테고리 순서는 모음에 있는 노래만 세므로 전처럼 달라질 수 있다.
- **확인:** 서비스가 느려 답에 8~10초 걸리는 빈 서버에서 새로고침이 0.15~0.35초(Chrome, WebKit).
- **테스트:** `test/ui-pool-store.test.ts`(물을 때마다 답이 달라지는 서버), `test/ui-multi-press-verify.test.ts`(무작위 순서에 새로고침 추가).

## 26. 누르는 손 아래의 그래프 (2026-12-27)

`src/ui/hand.ts`(손의 상태), `tree.ts`의 `aimAt`·`lookAround`·`seenAt`, `app.ts`의 `requestPool` 안 `[hold]` 세 줄.

- **새 그래프는 기다린다:** 답이 와도 그래프를 누른 지 800ms(손가락은 움직임이 보이지 않으므로 950ms)가 안 됐거나 마우스가 200ms 안에 그래프 위에서 움직였으면 기다린다. 버튼을 누르고 있거나 끄는 동안에도 기다린다. 길어도 2.5초다. 기다리는 동안 누르면 그 답은 버리고 새로 묻는다(전과 같은 취소). 키보드와 보조 기술의 누르기는 기다리지 않는다.
- **바뀌는 순간의 누르기:** 장면이 바뀌기 직전에 노래가 있던 자리를 적어 둔다(`old`). 손이 바뀌기 전이나 바뀐 뒤 250ms 안에 출발했으면 그때 보였던 노래로 본다. 거기에 노래가 없었으면 누르지 않은 것으로 본다. 그 뒤에 출발했고 노래가 아직 움직이는 중(900ms)이면, 지금 아무것도 없는 자리는 전의 노래로, 전과 지금의 노래가 다른 자리는 누르지 않은 것으로 본다. 잘못 기록하는 것보다 낫다.
- **곧장 가서 바로 누르기:** 멈춘 지 200ms 안에 누르면 렌즈가 아직 노래를 되돌려 놓지 못했을 수 있다. 출발할 때 그 자리에 보였던 노래로 본다.
- **제목:** 제목을 눌렀는데 장르가 바뀐 까닭은 둘이다. 마우스가 다가가면 렌즈 안의 보통 제목이 사라져 빈자리가 됐고, 렌즈가 붙인 제목은 어느 노래의 것인지 찾지 못했다. 지금은 출발할 때 보인 제목과 렌즈의 제목도 그 노래로 본다. 제목은 글자가 덮은 노래보다 먼저다. 글자에 가려지지 않은 노래의 점 위에서는 그 노래가 눌린다(`named`). 렌즈의 제목은 다른 노래의 점을 덮지 않는 자리에만 놓는다. 장르 영역은 노래에서 28px(`AREA_MISS`), 제목에서 10px(`AREA_MISS_NAME`) 안에서는 눌리지 않는다.
- **이름:** 최근에 들은 5곡(`SceneNode.recent`)에 추천 곡 다음으로 제목을 붙인다. 자리가 좁으면 72px로 줄인다. 장르 이름은 노래 제목과 겹치면 자기 영역 안에서 16, 32, 48px 내려가고, 자리가 없으면 숨는다(`groups.avoid`).
- **측정 (세 곡을 400~900ms 간격으로 누르기 30번, 답은 60ms):** 세 곡이 정확히 기록된 경우 Chrome 마우스 2 → 29, 손가락 10 → 30, WebKit은 마우스와 손가락 모두 30(고친 뒤만 쟀다). 남은 하나는 누르려던 점이 다른 노래의 제목에 가려져 제목의 노래가 기록된 것이다. 제목 누르기(1280) 12개 중 1개 → 12개. 이름 없는 들은 곡 48개 중 30개 → 0개(390은 30개 → 3개). 노래 제목 아래에 깔린 장르 이름 10개 → 0개. 한 곡만 누르고 쉬면 새 그래프까지 0.66초 → 0.92초(휴대폰 0.68 → 1.06초).
- **테스트:** `test/ui-hand.test.ts`.

## 27. 고칠 문제 8개 (2026-12-28)

- **소리로 찾기 (`server/search-sound.ts`):** 한글로만 쓴 검색어와 라틴 글자 제목을 소리로 바꿔 차이(0~1)를 잰다. 가수를 함께 썼으면 0.2, 제목만이면 0.08(긴 제목은 0.16)까지 같은 곡으로 본다. 글자로 맞는 노래나 가수가 없을 때만 쓴다. 가수는 있는데 저장된 곡이 맞지 않으면 그 가수의 인기곡을 받아 다시 견준다(`비 깡`). 저장된 9,600곡에서 약 42ms.
- **화면 밖 추천 (`src/ui/off-screen.ts`):** 화면 가운데에서 노래로 가는 선이 가장자리와 만나는 곳에 표시를 두고, 40px 안에 겹치면 가장자리를 따라 민다. `최종 선택` 버튼 자리는 비킨다. `전체 보기`와 움직이는 동안에는 없다. 추천 목록과 같은 정보라 화면 읽기에서는 뺐다.
- **`전체 보기` 유지:** `tree.update()`에서 앞의 화면이 확대 100%였으면 새 장면도 그렇게 둔다. 처음 자라는 장면은 예외다.
- **가까운 두 곡:** 손가락의 두 번째 누르기가 같은 장면의 다른 노래이고 12px 넘게 떨어졌으면 따로 센다. 12px 안은 전처럼 두 번 탭이다.
- **배치 (`layout.ts`):** 처음 세 번은 벽에서 세게 밀고 가망이 없으면 일찍 그만둔다. 그다음은 끝까지 하되 장르끼리 모으는 힘이 없는 각도부터 한다(오래 걸리던 장면은 대부분 거기서 풀렸다). 8번 넘게 했으면 작은 흠이 둘인 배치도 받는다. 가장자리에 10% 넘게 몰린 배치는 다른 각도와 견준다.
- **측정 (옛 공식, 저장된 장면 264개, 390×620·360×667·390×674, Node):**

| | 고치기 전 | 고친 뒤 |
|---|---|---|
| 가장자리 30px 안의 노래(평균) | 5.8% | 2.7% |
| 가장 심한 장면 | 33.8% | 21.1% |
| 0.5초 넘게 걸린 장면 | 18개 | 6개 |
| 가장 오래 걸린 장면 | 1.43초 | 1.14초 |
| 보통(중앙값) | 28ms | 30ms |

- **테스트:** `test/server-search-sound.test.ts`, `test/ui-stage2.test.ts`.

## 28. 인터넷에 배포 (2026-12-28)

순서와 설정은 [deploy.md](deploy.md). 코드는 `server/deploy.ts`에 모았고, 집에서 실행할 때의 동작은 그대로다.

- **켜지는 조건:** `PUBLIC_HOST`나 Railway가 넣어 주는 변수(`RAILWAY_PUBLIC_DOMAIN`, `RAILWAY_PROJECT_ID`)가 있을 때만 `0.0.0.0`에서 듣는다. `--dev`에서는 켜지지 않는다. 정해 둔 이름이 아닌 Host는 403이다. 도메인이 아직 없으면 `/api/health`만 답한다.
- **요청 수 제한:** 사람(`X-Real-IP`, IPv6는 앞 64비트)마다, 그리고 모두 합쳐 한 사람 몫의 10배까지. 넘으면 429와 `Retry-After`. `X-Real-IP`를 꾸며 내도 전체 한도가 막는다(Railway 문서에 덮어쓰는지 적혀 있지 않다).
- **줄 길이 한도 (`MAX_WAITING`):** 외부 호스트마다 사용자 요청 40개, 뒤 요청 300개까지 기다린다. 넘으면 바로 실패해 저장된 노래로 답한다.
- **저장 공간:** 볼륨 자리(`RAILWAY_VOLUME_MOUNT_PATH`)를 쓰고, 상한의 기본값을 DB 150MB와 표지 200MB로 줄인다(0.5GB 볼륨에 맞춤).
- **이 컴퓨터 전용 기능:** `/api/cache-stats`는 배포하면 아무에게도 답하지 않는다. ListenBrainz 가져오기와 리캡은 공개된 기록만 읽으므로 연다.
- **미리듣기:** 켜져 있고 `PREVIEWS=off`로 끈다. 끄면 서버가 `<html data-previews="off">`를 넣어 화면에 재생 버튼과 재생 바가 없다. Apple 조건에 맞춰 재생하는 동안 재생 바에 공식 iTunes Store 배지(30px, 원본 그대로), 그 곡의 스토어 링크(`app=itunes`), `provided courtesy of iTunes`를 보인다. 스토어 페이지가 없는 곡은 미리듣기가 없는 것으로 본다. 899px 이하에서는 재생하는 동안만 재생 바가 화면 아래에 고정된다.
- **보안 헤더:** CSP, HSTS, `Referrer-Policy`, `X-Frame-Options`. 배포했을 때만 붙인다.
- **테스트:** `test/server-deploy.test.ts`.

## 29. 가입 화면의 연관 가수 (2026-12-28)

가수를 처음 `좋아요`로 누르면 연관 가수 4팀이 양옆에 나온다. 사용자가 고른 방식이다.

- **서버:** `GET /api/artists/<id>/similar`. 저장된 비슷한 가수(`similarArtists`)를 점수 순서로 주고, 24팀이 안 되면 같은 장르의 가수를 청취 수 순서로 채운다. 외부 서비스는 2초까지만 기다린다. 늦게 온 답은 저장해 다음에 쓴다. 이름을 모르는 가수는 뺀다.
- **자리(`src/ui/beside.ts`):** 같은 줄의 가까운 자리부터, 모자라면 아랫줄에 놓는다. **누른 가수와 그 윗줄은 움직이지 않는다.** 두 번째 누름이 같은 가수에 닿게 하기 위해서다. 같은 줄의 고른 가수도 그대로 둔다. 밀려난 가수는 아래로 간다. 덜 찬 마지막 줄에서는 가운데 정렬 때문에 반 칸까지 움직일 수 있다.
- **순서 유지:** 화면의 순서를 기억해 두어 해제하거나 `정말 좋아요`로 바꿔도 자리가 바뀌지 않는다. 장르를 바꾸면 처음부터 다시 만든다.
- **잘못 누름 방지:** 자리가 바뀐 뒤 0.4초 동안 자리를 옮긴 가수는 누름을 받지 않는다. 키보드 포커스는 보던 가수를 따라간다.
- **검색:** 검색 결과에서 골라도 옆에 나오고, 검색어를 지우면 고른 가수와 연관 가수가 목록 맨 앞에 남는다.
- 실패하면 조용히 넘어간다. 움직임 줄이기 설정이면 효과 없이 바로 나온다. 화면 낭독기에는 몇 팀이 나왔는지 한 번 알린다.

## 30. 기록 파일, 세부 장르 모음, 작은 개선 (2026-12-29)

규칙과 측정은 [impl/v3](impl/v3/0-overview.md)의 문서 세 개에 있다. 여기에는 결정만 적는다.

| 일 | 결정 |
|---|---|
| 기록 파일 | Spotify, YouTube Music, Apple Music, ListenBrainz가 주는 파일을 **브라우저 안에서만** 읽는다(`src/ui/history-file.ts`, `unzip.ts`). 서버로는 최근의 서로 다른 노래 300곡의 제목과 가수만 보낸다(`POST /api/connect/file/match`). 저장은 `link`에 `platform: 'file'`로, 노래 id와 시각 최근 100번. 옛 판은 이것을 연동 없음으로 읽는다 |
| 파일로 가져온 리캡 | ListenBrainz 리캡이 아니라 이 앱의 기록으로 센다 |
| 세부 장르 모음 | `/api/pool`의 취향에 `small`을 보낸다. 큰 장르의 시작 노래 자리에 세부 장르 노래를 앞에 두고, 큰 장르 전체의 노래도 2곡 이상 남긴다. 기본 노래에서 최대 40곡을 더하고, 추천 5곡에 한 가수는 2곡까지다. 노래가 적으면 그렇다고 적는다. 세부 장르가 없으면 결과가 전과 같다(아래 한 줄만 빼고) |
| 같은 노래 두 번 | 제목이 같고 가수가 이름만 다른 같은 가수(The Wailers, Bob Marley)면 하나로 본다. 다른 가수의 커버는 남긴다 |
| 창을 닫아도 가져오기 | 가져오기는 `취소`를 눌러야만 멈춘다. 파일을 읽어 본 뒤에만 바꿀지 묻는다 |
| 열어 둔 노래 화면 | 새 추천이 와서 그 노래가 5곡에서 빠져도 닫지 않는다 |
| 미리 받기 | 추천 5곡을 누르면 필요할 것을 줄이 빌 때만 가장 낮은 순위로 받는다. 요청 간격 1.1초는 그대로다. 누구든 새 모음을 부르면 멈춘다 |
| `옛 공식`의 멈춤 | 계산을 빠르게 하고 오래 걸리는 장면은 나누어 계산한다. 위치는 전과 같다. 새 그래프가 준비될 때까지 앞 화면이 남는다 |
| 한글로 쓴 영어 제목 | 소리 규칙을 넓혔다. 낱말 목록은 두지 않는다 |

## 31. 가수의 유명한 노래와 세부 장르의 가수 (2026-12-30)

**가수 이름으로 검색하면 유명한 노래 먼저**

- **까닭:** ⑦은 편집 앨범에도 실린 녹음을 빼고 100곡만 준다. 유명한 노래는 대부분 베스트 앨범에 실려 있어 저장소에 아예 없었다(에픽하이의 Fan, Run, Love Love Love, One). 순위 규칙의 문제가 아니었다.
- **`completeArtist`(`server/catalog.ts`):** 검색어가 가수 이름과 똑같거나 그 가수의 인기곡을 열었을 때 부른다. (1) 편집 앨범에 실린 녹음을 한 번 묻는다. (2) 뒤에서 전체 녹음을 받는다. 100곡이 넘으면 녹음 id의 첫 글자로 나눠 묻는다(쪽 번호로 나누면 순서가 매번 달라 빠지는 곡이 생긴다). (3) 청취 수를 받는다.
- 노래 검색은 (1)만, 검색을 시작한 때부터 최대 2초 기다린다(`HITS_WAIT_MS`). 저장된 노래의 첫 답(`local`)은 기다리지 않는다. 어디까지 받았는지는 `artist_parts` 표에 두고, 실패하면 다음에 이어서 받는다. 30일 동안 다시 묻지 않는다.
- **요청 수:** MusicBrainz에 가수마다 2번, 노래가 많으면 최대 18번(1.1초 간격 그대로).
- **유명함의 기준** (2026-12-31에 32장의 식으로 바꿈)**:** ListenBrainz에서 **들은 사람 수**(`fameOf`, 노래 표의 `listeners`). 청취 수로 세우면 열성 팬이 반복해 들은 수록곡이 앞에 온다(방탄소년단의 2.0은 Dynamite보다 청취 수가 많지만 들은 사람은 3분의 1). 청취 수와 같은 답에 들어 있어 새 요청이 아니다. 사람 수를 모르는 노래가 섞이면 청취 수로 세운다. 추천은 전처럼 청취 수를 쓴다. 국내 인기 순위와는 다를 수 있고, 트로트처럼 ListenBrainz에서 거의 듣지 않는 노래는 순서를 믿기 어렵다.
- 추천의 노래 모음이 쓰는 `topSongs`의 질문은 그대로다. 아무도 검색하지 않은 가수는 유명한 노래가 여전히 빠질 수 있다.

**고른 세부 장르의 가수 먼저 (`server/artist-list.ts`)**

- **맞는 정도:** 가수 태그에서 그 장르의 몫 + 그 가수 노래들의 평균 몫(태그 없는 노래 하나를 더해 셈). 0.3을 넘으면 확실히 맞는 가수로 먼저 두고, 그다음에 0.1을 넘고 두 사람 이상이 태그를 단 가수를 둔다. 리믹스·커버·참여만 한 노래는 세지 않는다.
- **순서:** min(1, 맞는 정도) × log10(10 + 청취 수). 세부 장르마다, 그리고 세부 장르를 고르지 않은 큰 장르마다 줄을 세워 번갈아 뽑는다(정말 좋아요는 한 차례에 2팀). 최대 48팀, 그다음은 전과 같은 순서.
- **세부 장르가 없으면 전과 똑같다:** 취향 993가지 × 개수 4가지를 견줘 차이 0.
- 저장된 노래가 적은 서버에서는 맞는 가수가 적은 세부 장르가 있다. 그 뒤는 큰 장르의 순서다.

## 32. 첫 검색부터 유명한 노래, 대표 장르의 가수 먼저 (2026-12-31)

- **까닭:** 31장의 방법은 MusicBrainz가 답해야 한다. 배포한 뒤에도 503이 이어져 `에픽하이`에 유명한 노래가 나오지 않았다.
- **`server/data/famous.json`:** 한국 가수, 사람들이 한글로 찾는 가수(`KOREAN_TO_ENGLISH`), 듣는 사람이 가장 많은 1,000팀의 노래를 유명한 순서로 30곡까지 담는다(1,796팀, 43,490곡, 3.8MB).
- **파일 속 순서:** 받아 둔 기록에서 들은 사람 수 + 40 × (전체에서 유명한 정도, 그 가수의 1위 곡이 1). ListenBrainz의 누적 수는 2005년부터라 초기 앨범 수록곡이 나중의 히트곡보다 앞에 온다(Ed Sheeran의 Drunk가 Shape of You보다 앞). 기록만 쓰면 듣는 사람이 적은 한국 가수의 순서가 흔들린다(에픽하이의 새벽에가 1위). 검색과 가수의 노래 목록은 이 순서를 그대로 쓰고 다시 정렬하지 않는다.
- **확인:** 상위 5곡 중 iTunes(미국) 상위 10곡에 드는 비율. 40은 다른 가수들로 정했고, 처음 보는 가수에서 한국 19팀 0.35 → 0.68, 해외 29팀 0.57 → 0.87.
- **이름:** 악센트 없는 표기(beyonce, bjork)와 한글 이름 약 130개를 더 잇는다. 한 한글 이름이 여러 표기를 가리킬 수 있다(동방신기: 東方神起, Tohoshinki)
- **그 밖의 노래의 유명함(`fame`):** 청취 수 × 들은 사람 수². 사람 수만 쓰면 앨범 앞쪽의 수록곡이 히트곡보다 앞에 온다(Lady Gaga의 Boys Boys Boys가 Bad Romance보다 앞). 청취 수만 쓰면 열성 팬이 반복해 들은 곡이 앞에 온다. 여섯 가지 식을 외국 800팀과 한국 60팀에서 견주니 평균 점수는 거의 같아(0.84~0.85, 0.63~0.67) 개별 가수의 결과를 보고 골랐다 후보는 이미 받아 둔 ListenBrainz 기록에서 뽑고(`ml/famous.py`, 노래 id만 쓰고 사람 정보는 쓰지 않는다), 사람 수와 이름은 ListenBrainz에 묻는다(`scripts/collect-famous.ts`, 몇 분. 이미 아는 제목은 다시 묻지 않는다). 가수 이름과 같은 표기는 빼서 파일을 줄인다(`packFamous`).
- **`server/famous.ts`:** 검색어가 그 가수이거나, 한글 이름이 들어 있거나(`에픽하이 우산`), 라틴 글자 이름과 그 가수의 제목이 함께 있을 때만(`yellow coldplay`) 저장소에 넣는다. `love story`로 밴드 Love를 넣지는 않는다. 찾지 않은 가수의 노래는 넣지 않으므로 다른 사람의 추천과 가입 화면은 그대로다. 찾은 가수는 저장된 노래가 늘어 그 가수가 나오는 추천이 달라질 수 있다(31장과 같다).
- 이 가수들은 2초 기다림(`HITS_WAIT_MS`)도 없다. 나머지 노래는 31장처럼 뒤에서 받는다.
- 한글 이름을 약 120개 더했다(`MORE_NAMES`).
- **가수 고르기의 순서:** 가수의 장르는 그 가수다운 순서로 저장되어 있다. 맞는 정도가 같으면 청취 수를 장르의 자리 제곱으로 나눠 견준다(첫째는 그대로, 둘째는 4분의 1, 셋째는 9분의 1). 블루스의 처음이 노라 존스(네 번째 장르)에서 Muddy Waters로, 일렉트로닉에서 정국(네 번째)이 뒤로 간다. **31장과 달리 세부 장르를 고르지 않아도 순서가 바뀐다.**
- **한계:** 기록을 남긴 사람 가운데 한국 가수를 듣는 사람이 적다. 발라드와 트로트는 들은 사람이 수십~수백 명이라 국내에서 유명한 노래와 다를 수 있다(자우림의 첫 곡이 carnival amour).

## 33. 못 찾던 한국 가수와 일본 가수 (2026-12-31)

- **까닭 (저마다 다르다):** 실리카겔은 제목이 거의 영어라 한국 가수로 세지 않았다. 장범준은 들은 사람 기준(25명)에 못 미쳤다. 이적의 다행이다는 받아 둔 기록에 없었다. 태연의 만약에는 30곡 밖이었다. `비 깡`은 한 글자 이름과 제목을 함께 쓰면 찾지 않았다.
- **파일:** 2,311팀, 50,900곡, 한국 가수의 나머지 노래 10,745곡(`more`), 5.4MB. 32장의 순서 규칙은 그대로다.
  - 한국 가수는 ListenBrainz가 한국 출신으로 적은 가수도 센다. 한국 가수의 기준은 1위 곡을 들은 사람 10명이다.
  - `more`는 가수와 제목을 함께 검색할 때만 쓴다. 가수만 검색한 목록에는 넣지 않는다.
  - 가수의 한글 이름(`names`, 737팀)은 MusicBrainz에서 받는다. 직접 고른 이름이 먼저다.
  - 30곡이 안 되는 한국 가수의 노래는 MusicBrainz에서 채운다. 990팀 가운데 63팀만 했다(MusicBrainz가 자주 503으로 답함).
- **밴드와 그 가수:** `X & The Y`는 X로도 찾는다. 밴드의 1위 곡을 들은 사람이 4배 넘을 때만 밴드의 노래가 앞에 온다(Bob Marley는 그렇고 Tom Petty는 아니다).
- **여러 표기:** 한 가수의 표기는 모두 같게 센다(東方神起, Tohoshinki).
- **악센트:** 파일에 있는 가수는 악센트 없이 써도 찾는다(`blue oyster cult`, `apt rose`). 한 낱말이면 다른 뜻일 수 있어 결과에 더하기만 한다(`rose`).
- **띄어쓰기:** `태연만약에`처럼 붙여 써도 파일에 있는 가수와 제목이면 찾는다.
- **확인:** 바깥 요청을 막고 고치기 전과 견주었다. 고칠 때 쓰지 않은 검색어 131개 가운데 110개는 그대로다. 달라진 것 중 나빠진 것은 한 글자 가수 `별`뿐이었고 고쳤다.
- **한계:** 나훈아, 송가인, 바이브, 이찬원, 브로콜리너마저, `장기하 싸구려 커피`, `허각 언제나`, `한로로 입춘`은 저장된 것만으로는 아직 찾지 못한다. `이브`는 MusicBrainz의 이름 때문에 Yves가 IVE보다 앞에 온다. `and`로 쓴 이름(`florence and the machine`)도 바로 나오지 않는다. 시작 직후 메모리는 약 20~29MB 늘었다.

## 34. 마지막 몇 곡을 기다리지 않기 (2026-12-31)

- **까닭:** 검색한 노래를 들은 뒤 마지막 1~11곡의 정보를 받느라 요청을 한 번 더 보내고, 1.1초 간격 때문에 0.7~1.1초를 더 기다렸다.
- **바꾼 것 (`server/pool.ts` 6단계):** 모음이 가득 찼으면 앨범과 연도만 없는 노래는 그대로 쓰고, 아무것도 모르는 노래는 12곡(`LATE_SONGS`)까지 빼고 답한다. 그 정보는 답한 뒤에 받아 다음 모음에 넣는다. 요청을 새로 늘리지 않는다.
- **그래도 기다리는 때:** 모르는 노래가 들은 곡, 고른 곡, 가까운 40곡 안에 있을 때. 모음이 가득 차지 않았을 때. 받을 목록이 더 없을 때(같은 상태면 같은 5곡이 나오게).
- **측정:** 아래 두 조건 모두 실제 서비스다. 저장된 답으로 되풀이하면 3.2 → 2.4초이고, 정보가 다 모인 뒤의 5곡은 12곡 모두 같았다.

| 조건 | 전 (가운데) | 후 (가운데) |
|---|---|---|
| 가입한 사람이 추천 곡도 들은 뒤 (12곡) | 3.4초 | 2.7초 |
| 빈 저장소에서 서버를 켜자마자, 서로 먼 노래 (5곡) | 7.3초 | 6.3초 |

- **한계:** 이어지는 목록이 없는 노래(에픽하이의 Fan, 우산)는 MusicBrainz를 기다려 8~10초 걸린다. 첫 답에는 앨범이나 표지가 없는 노래가 조금 더 있을 수 있다. 여러 명이 함께 쓸 때는 재지 않았다.
- **해 보고 쓰지 않은 것:** 기다리는 목록을 4개에서 3개로 줄이면 저장된 답으로 1.7초지만, 첫 5곡이 마지막 5곡과 맞는 정도가 3.75 → 3.67곡으로 조금 준다.
