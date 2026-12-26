# C — 취향 시각화: 리캡 Top 10과 장르 그룹 영역

작성일: 2026-12-26. 백로그 4번(리캡)과 5번(장르 그룹 영역)을 구현하는 지시서다. 먼저 [00-overview.md](00-overview.md)를 읽는다. 이 문서의 결정은 모두 확정이다. 고를 것은 없다.

## Sonnet에게

1. **git 쓰기 금지.** commit, push, branch, PR은 하지 않는다. 사용자가 한다.
2. **개인정보 금지.** 이름, 이메일, 태어난 해를 요청, 로그, 코드, 테스트에 넣지 않는다.
3. **외부 서비스 예절.** 요청 간격(호스트당 1.1초, iTunes 3.1초)을 줄이지 않는다. 봇 차단은 우회하지 않는다. 이 작업은 외부 요청을 새로 만들지 않는다.
4. **브랜드 자산 금지.** 로고, 아이콘, 플랫폼 고유 그림을 쓰지 않는다.
5. **명령은 1분 안쪽.** 서버는 포트 **5403**과 임시 `DATA_DIR`로 띄우고, 끝나면 **그 pid만** 끈다. 5173은 건드리지 않는다.
6. **테스트.** 기존 테스트는 모두 통과해야 한다. 새 동작에는 아래 테스트를 더한다.
7. **공유 파일은 작게.** 고치기 직전에 그 파일을 다시 읽는다. 줄 번호가 아니라 이 문서에 적은 **코드 문자열**로 자리를 찾는다. 파일 전체를 다시 쓰지 않는다.
8. 이 문서와 실제 코드가 다르면 코드를 기준으로 가장 작은 변경을 하고, 다른 점을 작업 로그에 적는다.

---

## 1. 범위와 완료 기준

- [ ] `src/core/recap.ts`: 들은 기록으로 가수, 노래, 장르, 시대, 앨범 Top 10을 센다. 손 계산 예 테스트 통과.
- [ ] `src/ui/recap.ts` + `recap.css`: 프로필 메뉴 `리캡 보기`로 여는 창. 항목 5개 전환, 순서 목록, 빈 상태, 휴대폰 배치.
- [ ] `src/core/groups.ts`: 그려진 노래의 주 장르, 단일 연결 묶기(거리 기준), 3곡 이상만.
- [ ] `src/ui/groups.ts` + `groups.css`: 노드와 선 **뒤**의 반투명 영역, 장르 이름, 범례, 켜기/끄기 버튼(기본 켜짐, `tune:groups`에 저장).
- [ ] `src/ui/tree.ts`: 배경 층 하나와 `setGroups` 하나만 더한다.
- [ ] 노드 위치는 바뀌지 않는다(테스트로 확인).
- [ ] `npm test`, `npx tsc --noEmit`, `npm run build` 통과.
- [ ] 실제 브라우저(5403)로 확인하고 화면을 본다. 서버는 끈다.
- [ ] 문서 갱신: user-guide, 설계 문서 새 장, backlog 4·5번 완료, 작업 로그 새 절, README 기능 표 두 줄.

---

## 2. 파일 담당

### 2.1 C 담당 (새 파일, 마음대로 써도 됨)

| 파일 | 내용 |
|---|---|
| `src/core/recap.ts` | 리캡 계산 (DOM 없음) |
| `src/core/groups.ts` | 주 장르와 묶기 계산 (DOM 없음) |
| `src/ui/recap.ts`, `src/ui/recap.css` | 리캡 창 |
| `src/ui/groups.ts`, `src/ui/groups.css` | 영역 그리기, 버튼, 범례 조각, 켜기/끄기 저장 |
| `test/core-recap.test.ts`, `test/core-groups.test.ts`, `test/ui-recap.test.ts`, `test/ui-groups.test.ts` | 새 테스트 |
| `src/core/shares.ts` | `vectorsOf`에 `export` 한 단어만 더함 (C 담당이지만 그 밖은 바꾸지 않음) |

`src/ui/taste-rank.ts`, `src/ui/carousel.ts`는 **바꾸지 않는다.**

### 2.2 공유 파일 (정확히 아래 줄만)

| 파일 | C가 하는 일 | 다른 트랙 |
|---|---|---|
| `src/ui/tree.ts` | import 2줄, 층 1개, `place()` 첫 줄, `update()` 1줄, `finish()` 1줄, 반환 객체에 `setGroups` | A가 배치(`arrange`, 옛 공식 휴대폰)와 조준(`pointermove`, `step`, `cardNear`)을 고친다. 그 부분은 건드리지 않는다 |
| `src/ui/app.ts` | import, 상태 3개, 버튼, 메뉴 한 줄, 창, `install`/`forget`/`render` 몇 줄, `showGroups` 함수, 범례 한 줄 | A, D도 고칠 수 있다. 줄 단위로 더한다 |
| `src/core/index.ts` | export 4줄 더함 | B가 고칠 수 있다 |
| 문서 | 자기 절만 | 모두 |

`src/ui/storage.ts`, `src/ui/menu.ts`, `src/ui/style.css`, `src/core/types.ts`, `src/api/*`, `server/*`는 **고치지 않는다.** (켜기/끄기는 `groups.ts`가 자기 키로 저장하고, 메뉴 항목은 `app.ts`의 배열에 한 줄을 더하며, CSS는 새 파일에 둔다.)

---

## 3. 리캡: 항목별 Top 10 (백로그 4번)

### 3.1 현재 상태

- `src/core/shares.ts:35` `genreShares`: `최종 선택` 아래 `내 음악 취향`. 가입 취향 + 최근 가중치 들은 곡의 장르 비율. `src/ui/taste-rank.ts`가 보여 준다. 리캡과 별개로 그대로 둔다.
- `src/core/shares.ts:15` `function vectorsOf(songs)`: 노래 모음별 태그 벡터 캐시(WeakMap). 지금은 export 안 됨.
- `src/core/history.ts` `cleanHistory(history, known)`: 모르는 id 빼기 → 연달아 같은 곡은 한 번 → 최근 100번.
- `src/core/taste.ts:35` `genresOf(vector)`: 장르 적합도 순(1순위가 맨 앞). `:32` `genreFit`.
- `src/core/genres.ts:22` `ERAS`, `:34` `eraOf(releaseDate)`. 라벨은 한국어(`2010년대`, `70년대 이전`).
- `src/core/types.ts` `Song`: `title`, `artist`(표시 문자열), `artists`(id와 이름, 첫째가 주 가수), `album?`, `releaseDate`, `tags`.
- `src/ui/app.ts` `known` 맵은 `KnownSong`(제목, 가수, 앨범, 날짜)만 있고 가수 id와 태그가 없다. `recommender.songs`는 지금 모음(최대 150곡)뿐이다. 서버는 최근 들은 서로 다른 곡을 **최대 30곡만** 모음에 넣는다(`server/config.ts:14` `HISTORY_IN_POOL = 30`). 그래서 오래된 들은 곡은 정보가 없을 수 있다.
- 프로필 메뉴 배열: `src/ui/app.ts` `const menu = createMenu([` (지금 228행 부근). 테스트가 순서를 본다: `test/ui-connect.test.ts:24`(앞의 두 항목이 `내 취향 보기`, `연동하기`), `test/ui-platform.test.ts:68`(`음악 플랫폼 · …`가 `연동하기` 바로 다음), `test/ui-app.test.ts`(마지막이 `프로필 삭제`).

### 3.2 결정과 이유

| 항목 | 결정 | 이유 |
|---|---|---|
| 셈 | **단순 횟수**(최근 가중치 없음) | 리캡은 "무엇을 얼마나 들었나"의 요약이다. 횟수는 설명이 쉽고 정수로 보인다. 최근 가중치는 추천과 `내 음악 취향`이 이미 쓴다. 보관 자체가 최근 100번이라 오래된 기록은 저절로 빠진다 |
| 들은 기록 | `cleanHistory`와 같은 정리(연달아 같은 곡은 한 번, 최근 100번) | 프로필 메뉴의 `들은 기록 N`과 같은 기준 |
| 노래 정보 | 이 탭에서 받은 모음들의 노래를 합친 맵 `heardSongs`(들은 곡 + 지금 모음) | API를 새로 만들지 않는다(B 담당 파일을 건드리지 않음). 정보가 없는 들은 곡은 세지 않고 `RECAP_TEXTS.partial`("들은 기록 N번 중 노래 정보가 남아 있는 M번을 셌어요")로 정직하게 적는다 |
| 가수 | `Song.artists`의 **id**로 센다. 한 곡에 함께 부른 가수도 한 번씩. 이름이 비었거나 `[unknown]`이면 뺀다. 이름은 가장 최근 들은 곡의 표기 | 백로그 지시(같은 이름의 다른 가수 구별). taste.ts도 함께 부른 가수를 인정한다 |
| 노래 | 노래 id | |
| 앨범 | 키 = `앨범 이름(앞뒤 공백 제거, 소문자)` + `|` + 주 가수 id. 앨범이 없으면 뺀다 | `Greatest Hits`처럼 흔한 이름을 가수별로 나눈다 |
| 시대 | `eraOf(releaseDate)`, 라벨은 `ERAS`. 날짜가 없으면 뺀다 | 가입 화면과 같은 구간 |
| 장르 | 곡마다 1을 `genresOf`의 장르에 `genreFit` 비율로 나눈다(`genreShares`와 같은 방식). 장르가 없으면 뺀다 | 한 곡이 두 장르면 반씩. 기존 정의(`GENRES`) 재사용 |
| 보여 주는 값 | 가수·노래·앨범은 **`N번`**, 장르·시대는 **비율 `N%`** | 장르는 나눠 세서 소수가 나온다. 비율이 자연스럽다. 시대도 구간 비율이 읽기 쉽다 |
| 순서 | 횟수 큰 순. 같으면 가수·노래·앨범은 **더 최근에 들은 쪽**, 장르는 `GENRES` 순, 시대는 `ERAS` 순. 그래도 같으면 키 오름차순 | 결정적이고, "요즘 듣는 것"이 위로 |
| 개수 | 항목마다 최대 10개 (`RECAP_SIZE = 10`) | 백로그 |
| 어디에 | 프로필 메뉴 **`리캡 보기`** → 모달 창(`<dialog>`) | 리캡은 들은 기록 이야기라 기록 관련 항목(`들은 기록 N`, `기록 지우기`)이 있는 메뉴가 맞다. `최종 선택`은 추천 화면이라 섞지 않는다. carousel.ts를 건드리지 않아 충돌이 없다 |
| 메뉴 위치 | `음악 플랫폼 · …` 다음, `취향 다시 고르기` 앞 | 기존 테스트 3개가 보는 순서를 지킨다 |
| 항목 전환 | 버튼 5개 묶음(`role="group"`, `aria-pressed`) — 패널의 `.switch`와 같은 방식 | 이미 앱에 있는 방식. 한 번에 한 목록만 보여 휴대폰에서도 짧다 |

### 3.3 구현 단계

#### 1) `src/core/shares.ts` — 한 단어

`function vectorsOf(songs: ReadonlyMap<string, Song>): ReadonlyMap<string, TagVector> {` 앞에 `export `를 붙인다. 다른 것은 바꾸지 않는다.

#### 2) `src/core/recap.ts` (새 파일)

```ts
// '리캡': Top 10 of what was listened to, by plain counts (no recency weight). No DOM here.
import { ERAS, GENRES, eraOf } from './genres.ts';
import { cleanHistory } from './history.ts';
import { vectorsOf } from './shares.ts';
import type { TagVector } from './tags.ts';
import { genreFit, genresOf } from './taste.ts';
import type { Song } from './types.ts';

export const RECAP_SIZE = 10;
export type RecapKind = 'artists' | 'songs' | 'genres' | 'eras' | 'albums';
/** The order of the buttons in the view. */
export const RECAP_KINDS: readonly RecapKind[] = ['artists', 'songs', 'genres', 'eras', 'albums'];

export interface RecapRow {
  /** artist id, song id, genre id, era id, or `<album name, trimmed, lower case>|<main artist id>`. */
  key: string;
  /** Artist name, song title, Korean genre label, Korean era label, or album name (trimmed). */
  label: string;
  /** songs: Song.artist (the credit as it came); albums: the main artist's name; otherwise null. */
  sub: string | null;
  /** Listens. Fractional for genres (a song is split over its genres). */
  count: number;
  /** songs, artists, albums: count / counted. genres: count / listens that have a genre. eras: count / listens that have an era. */
  share: number;
}

export interface Recap {
  /** Listens in the cleaned history, known or not (cleanHistory with every id known). */
  total: number;
  /** Listens whose song is in `songs`: the ones that were counted. */
  counted: number;
  artists: RecapRow[]; songs: RecapRow[]; genres: RecapRow[]; eras: RecapRow[]; albums: RecapRow[];
}

export function listenRecap(
  history: readonly string[],
  songs: ReadonlyMap<string, Song>,
  vectors: ReadonlyMap<string, TagVector> = vectorsOf(songs),
): Recap
```

계산 순서 (이대로 구현):

1. `total = cleanHistory(history, { has: () => true }).length`.
2. `listens = cleanHistory(history, songs)`; `counted = listens.length`. 아래에서 `i`는 `listens` 안의 위치(0이 가장 오래됨)다.
3. 공통 도우미: 키별로 `{ key, label, sub, count, last }`를 모으는 `Map`. 같은 키가 또 나오면 `count += n`, `last = i`, `label`/`sub`는 **이번 것으로 덮어쓴다**(가장 최근 표기).
4. **songs:** 각 `i`에 대해 key = `song.id`, label = `song.title`, sub = `song.artist`, n = 1.
5. **artists:** 각 `i`에 대해 `song.artists`를 id로 중복 제거하고(먼저 나온 것을 남김), 이름이 `name.trim() === ''`이거나 `/^\[unknown\]$/i.test(name.trim())`이면 건너뛴다. key = id, label = name, sub = null, n = 1.
6. **albums:** `const album = song.album?.trim()`; 비었으면 건너뛴다. key = `${album.toLowerCase()}|${song.artists[0]!.id}`, label = `album`, sub = `song.artists[0]!.name`, n = 1.
7. **eras:** `const era = eraOf(song.releaseDate)`; null이면 건너뛴다. key = era, label = `ERAS.find(e => e.id === era)!.label`, sub = null, n = 1.
8. **genres:** `const vector = vectors.get(song.id) ?? new Map()`; `fits = genresOf(vector).map(g => ({ g, fit: genreFit(g, vector) }))`; `fitSum`이 0이면 건너뛴다. 각 장르에 n = `fit / fitSum`. key = 장르 id, label = `GENRES`의 label, sub = null.
9. **share:** songs/artists/albums는 `count / counted`. genres는 `count / (모든 장르 count의 합)`. eras는 `count / (모든 시대 count의 합)`. 분모가 0이면 그 목록은 빈 배열이다.
10. **정렬:** 먼저 `count` 내림차순(차이가 `1e-9` 이하이면 같음). 같으면 songs/artists/albums는 `last` 내림차순, genres는 `GENRES` 위치 오름차순, eras는 `ERAS` 위치 오름차순. 그래도 같으면 `key` 오름차순.
11. 각 목록을 `slice(0, RECAP_SIZE)` 하고 `last`는 빼서 `RecapRow`로 돌려준다.
12. `counted === 0`이면 다섯 목록 모두 `[]`.

#### 3) `src/core/index.ts` — 줄 더하기

`export type { GenreShare } from './shares.ts';` 줄 바로 아래에 더한다(groups 줄은 4절에서 같이 더한다).

```ts
export { listenRecap, RECAP_KINDS, RECAP_SIZE } from './recap.ts';
export type { Recap, RecapKind, RecapRow } from './recap.ts';
```

#### 4) `src/ui/recap.ts` (새 파일) — 창

```ts
/** '리캡': Top 10 of the listens per kind, in a dialog opened from the profile menu. The counting is in core/recap.ts. */
import './recap.css';
import { RECAP_KINDS, type Recap, type RecapKind } from '../core/recap';
import { h, setAttrs } from './dom';
import { artistLabel, percents } from './text';

export const RECAP_TEXTS = {
  menu: '리캡 보기',
  title: '리캡',
  lead: (counted: number) => `최근 들은 기록 ${counted}번을 그대로 셌어요. 같은 곡을 연달아 들으면 한 번으로 쳐요.`,
  partial: (counted: number, total: number) => `들은 기록 ${total}번 중 노래 정보가 남아 있는 ${counted}번을 셌어요.`,
  empty: '아직 들은 노래가 없어요. 그래프에서 회색 노래를 누르면 들은 곡으로 기록돼요.',
  noInfo: '들은 노래의 정보를 아직 받지 못했어요. 잠시 뒤에 다시 열어 보세요.',
  kinds: { artists: '가수', songs: '노래', genres: '장르', eras: '시대', albums: '앨범' } as Record<RecapKind, string>,
  group: '리캡 항목',
  heading: (kind: string) => `${kind} Top 10`,
  rank: (n: number) => `${n}위`,
  count: (n: number) => `${n}번`,
  notes: {
    artists: '함께 부른 가수도 한 번씩 셌어요.',
    songs: '',
    genres: '한 노래가 여러 장르에 걸치면 나눠서 셌어요. 장르를 모르는 노래는 뺐어요.',
    eras: '발매 연도로 나눴어요. 연도를 모르는 노래는 뺐어요.',
    albums: '이름이 같아도 가수가 다르면 다른 앨범으로 셌어요.',
  } as Record<RecapKind, string>,
  none: {
    artists: '가수 정보가 있는 노래가 아직 없어요.',
    songs: '들은 노래의 정보를 아직 받지 못했어요. 잠시 뒤에 다시 열어 보세요.',
    genres: '장르를 알 수 있는 노래가 아직 없어요.',
    eras: '발매 연도를 아는 노래가 아직 없어요.',
    albums: '앨범 정보가 있는 노래가 아직 없어요.',
  } as Record<RecapKind, string>,
  close: '닫기',
};

export interface RecapViewRow { rank: number; label: string; sub: string | null; value: string; spoken: string; width: number }

/** The rows of one kind as shown. Pure; tested directly. */
export function recapRows(recap: Recap, kind: RecapKind): RecapViewRow[]

export interface RecapViewOptions {
  /** Counts the listens as they are now; called on every open and refresh. */
  read: () => Recap;
  /** Where the focus goes when the dialog closes. */
  returnTo: () => HTMLElement | null;
}

export function createRecapView(options: RecapViewOptions): {
  el: HTMLDialogElement;
  readonly isOpen: boolean;
  open(): void;
  /** `refocus` false when the page behind goes away (the profile was deleted). */
  close(refocus?: boolean): void;
  /** Reads and redraws when open; does nothing when closed. */
  refresh(): void;
}
```

`recapRows` 규칙:

- `rows = recap[kind]`. 장르와 시대는 `value = percents(rows.map(r => r.share))[i]`(예: `60%`, `1% 미만`). 나머지는 `value = RECAP_TEXTS.count(r.count)`(예: `3번`).
- `label`: 가수는 `artistLabel(r.label)`, 나머지는 `r.label`. `sub`: `r.sub === null ? null : artistLabel(r.sub)`.
- `width = rows[0].count > 0 ? r.count / rows[0].count * 100 : 0` (1위가 100).
- `spoken`은 아래 식. 예: `1위 BTS 12번`, `1위 Dynamite, BTS 3번`, `1위 K-pop 42퍼센트`, `3위 재즈 1퍼센트 미만`.
  ```ts
  const spoken = `${RECAP_TEXTS.rank(i + 1)} ${label}${sub ? `, ${sub}` : ''} ${value.replace('%', '퍼센트')}`;
  ```

창 구조 (`h()`만 쓴다. 문자열은 늘 텍스트 노드가 되므로 노래 제목이 HTML이 되지 않는다):

```
<dialog class="dialog recap" aria-labelledby="recap-title" aria-describedby="recap-lead">
  <h2 id="recap-title">리캡</h2>
  <p id="recap-lead" class="rc-lead">…lead 또는 partial 또는 empty/noInfo…</p>
  <div class="rc-switch" role="group" aria-label="리캡 항목">
    <button type="button" aria-pressed="true|false" data-kind="artists">가수</button> … 5개 (RECAP_KINDS 순)
  </div>
  <section class="rc-section" aria-labelledby="recap-list-title">
    <h3 id="recap-list-title" class="rc-heading">가수 Top 10</h3>
    <ol class="rc-list" aria-labelledby="recap-list-title">…</ol>
    <p class="rc-empty" hidden>…none[kind]…</p>
    <p class="rc-note">…notes[kind]… (빈 문자열이면 hidden)</p>
  </section>
  <div class="dialog-buttons rc-buttons"><button type="button" class="secondary">닫기</button></div>
</dialog>
```

줄 하나 (taste-rank.ts와 같은 방식: 화면 낭독기는 `sr-only` 한 줄만 읽고, 보이는 줄은 `aria-hidden`):

```
<li class="rc-row [rc-first]">
  <span class="sr-only">{spoken}</span>
  <span class="rc-line" aria-hidden="true">
    <span class="rc-rank">1위</span>
    <span class="rc-name"><span class="rc-title">{label}</span>[<span class="rc-sub">{sub}</span>]</span>
    <span class="rc-value">{value}</span>
  </span>
  <span class="rc-bar" aria-hidden="true"><span class="rc-fill" style="width: {width.toFixed(2)}%"></span></span>
</li>
```

동작:

- 상태: `kind: RecapKind = 'artists'`(앱이 도는 동안 마지막 선택을 기억), `recap: Recap | null`.
- `draw()`: `recap = options.read()`. 머리말: `recap.total === 0` → `empty`, `recap.counted === 0` → `noInfo`, `counted < total` → `partial(counted, total)`, 그 밖 → `lead(counted)`. 버튼마다 `aria-pressed = String(k === kind)`. 제목 `heading(kinds[kind])`. `rows = recapRows(recap, kind)`; `rows.length === 0`이면 `ol.hidden = true`, `rc-empty`를 보이고 글은 `recap.total === 0 ? empty : none[kind]`; 아니면 줄을 그린다(`ol.replaceChildren(...)`). 노트는 `rows.length > 0 && notes[kind] !== ''`일 때만 보인다.
- 버튼을 누르면 `kind = 그 버튼의 kind`, `draw()`. 포커스는 누른 버튼에 그대로 둔다.
- `open()`: 이미 열렸으면 아무것도 안 함. `draw()` 뒤 `showModal()`(없으면 `setAttribute('open', '')`), 지금 선택된 항목 버튼에 `focus()`.
- `close(refocus = true)`: 열려 있을 때만. `el.close()`(없으면 `removeAttribute('open')`). `refocus`면 `options.returnTo()?.focus()`.
- Escape: `cancel` 이벤트에서 `preventDefault()` 후 `close()`. `keydown`의 Escape도 같은 처리(jsdom용). `connect.ts`의 `createConnectDialog`와 같은 모양으로 쓴다.
- 배경 누르기: `connect.ts`와 같은 코드(`e.target === el`이고 상자 밖이면 닫기).
- `닫기` 버튼: `close()`.
- `refresh()`: 열려 있을 때만 `draw()`.
- Tab은 막지 않는다(모달 `<dialog>`가 바깥을 막는다).

#### 5) `src/ui/recap.css` (새 파일)

```css
/* '리캡' (recap.ts). Two classes where style.css (loaded later) sets the same property on .dialog or .dialog-buttons. */
.dialog.recap { width: min(520px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); overflow-y: auto; }
.rc-lead { color: var(--muted); font-size: 13px; }
.rc-switch { display: grid; grid-template-columns: repeat(5, 1fr); gap: 2px; margin-top: 16px; padding: 2px; background: var(--fill); border-radius: 10px; }
.rc-switch button { min-height: 40px; padding: 0 4px; border-radius: 8px; font-size: 14px; }
.rc-switch button[aria-pressed="true"] { background: #fff; box-shadow: 0 1px 4px rgb(0 0 0 / 16%); font-weight: 600; }
.rc-section { margin-top: 16px; }
.rc-heading { margin: 0 0 6px; color: var(--ink); font-size: 15px; font-weight: 700; }
.rc-list { margin: 0; padding: 0; list-style: none; }
.rc-list[hidden], .rc-empty[hidden], .rc-note[hidden] { display: none; }
.rc-row { display: flex; flex-direction: column; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--hair); }
.rc-row:last-child { border-bottom: 0; }
.rc-line { display: flex; gap: 10px; align-items: baseline; font-size: 14px; }
.rc-rank { flex: none; width: 2.8em; color: var(--muted); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.rc-name { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.rc-title, .rc-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rc-title { color: var(--ink); }
.rc-sub { color: var(--muted); font-size: 12px; }
.rc-value { flex: none; color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.rc-bar { display: block; height: 3px; overflow: hidden; background: var(--fill); border-radius: 2px; }
.rc-fill { display: block; height: 100%; background: #b8b8bf; border-radius: inherit; }
.rc-first .rc-rank, .rc-first .rc-value { color: var(--accent-strong); }
.rc-first .rc-title { font-weight: 600; }
.rc-first .rc-fill { background: var(--accent); }
.rc-empty { padding: 16px 0; color: var(--muted); font-size: 14px; }
.rc-note { margin-top: 8px; color: var(--muted); font-size: 12px; }
.recap .rc-buttons { grid-template-columns: auto; justify-content: end; margin-top: 16px; }

@media (max-width: 560px) {
  .dialog.recap { padding: 20px 16px; }
  .rc-switch button { font-size: 13px; }
  .recap .rc-buttons { grid-template-columns: 1fr; justify-content: stretch; }
}
```

#### 6) `src/ui/app.ts` — 리캡 부분 (고치기 직전에 다시 읽는다)

1. import: `import { createRecommender, genreShares, hasFeedback, moveSong, removeSong, restoreSong } from '../core/index';` 에 `listenRecap`을 더한다. `import { DEFAULT_SETTINGS, ME, NO_FEEDBACK, type Feedback, type Recommender, type Result } from '../core/types';` 에 `type Song`을 더한다. 새 줄 `import { createRecapView, RECAP_TEXTS } from './recap';`.
2. 상태: `let degraded = false;` 바로 아래에
   ```ts
   /** Songs of the listened ids and of the latest pool, for '리캡' (a new map per pool, so caches keyed by the map stay right). */
   let heardSongs = new Map<string, Song>();
   ```
3. 메뉴: `{ text: PLATFORM_MENU_TEXT, onPick: () => platforms.open() },` 바로 아래에 `{ text: RECAP_TEXTS.menu, onPick: () => recapView.open() },`.
4. 창: `const connect = createConnectDialog(() => menu.toggle);` 바로 아래에
   ```ts
   const recapView = createRecapView({ read: () => listenRecap(history, heardSongs), returnTo: () => menu.toggle });
   ```
5. 페이지: `dialog.el, connect.el, platforms.el, finalPick.el);` 를 `dialog.el, connect.el, platforms.el, recapView.el, finalPick.el);` 로.
6. `install()`: `pool.songs.forEach(remember);` 바로 아래에
   ```ts
   heardSongs = new Map([...[...heardSongs].filter(([id]) => history.includes(id)), ...pool.songs.map((s) => [s.id, s] as const)]);
   ```
7. `forget()`: `platforms.close(false);` 바로 아래에 `recapView.close(false);`. `recommender = null;` 바로 아래에 `heardSongs = new Map();`.
8. `render()`: `if (motion === null) return;` 바로 위에 `recapView.refresh();`.

### 3.4 테스트

**`test/core-recap.test.ts`** (환경 기본값, DOM 없음). 손 계산 예:

```ts
const song = (id: string, title: string, artists: [string, string][], album: string | null, releaseDate: string | null): Song => ({
  id, title, artist: artists.map(([, n]) => n).join(', '), region: 'OTHER', releaseDate, tagOnly: false, tags: [],
  artists: artists.map(([aid, name]) => ({ id: aid, name })), album,
});
const songs = new Map([
  song('a1', 'A1', [['ar-alpha', 'Alpha']], 'First', '2015-03-01'),
  song('a2', 'A2', [['ar-alpha', 'Alpha'], ['ar-beta', 'Beta']], 'First', '2019'),
  song('b1', 'B1', [['ar-beta', 'Beta']], 'Second', '1995-01-01'),
  song('u1', 'U1', [['ar-unk', '[unknown]']], null, null),
].map((s) => [s.id, s]));
const vectors = new Map([
  ['a1', new Map([['jazz', 1]])], ['a2', new Map([['rock', 1]])],
  ['b1', new Map([['jazz', 1], ['rock', 1]])], ['u1', new Map([['english', 1]])],
]);
const history = ['a1', 'a1', 'b1', 'ghost', 'a2', 'a1', 'u1', 'b1'];
```

손 계산 (테스트 주석에 그대로 적는다):
- 알려진 것만, 연달아 한 번: `[a1, b1, a2, a1, u1, b1]` → `counted = 6`. 모두 알려졌다고 치면 `[a1, b1, ghost, a2, a1, u1, b1]` → `total = 7`.
- songs: a1 2번(마지막 3), b1 2번(마지막 5), u1 1번(마지막 4), a2 1번(마지막 2) → `b1, a1, u1, a2`, share `2/6, 2/6, 1/6, 1/6`. b1의 sub는 `Beta`.
- artists: Alpha(a1, a2, a1) 3번 마지막 3, Beta(b1, a2, b1) 3번 마지막 5, `[unknown]` 제외 → `Beta, Alpha`, 둘 다 3번, share `0.5`.
- albums: `first|ar-alpha`(a1, a2, a1) 3번, `second|ar-beta` 2번 → `First`(sub `Alpha`), `Second`(sub `Beta`), share `3/6, 2/6`.
- eras: 2010s(a1, a2, a1) 3, 1990s(b1, b1) 2, u1 제외 → `2010년대 0.6`, `90년대 0.4`.
- genres: a1 jazz 1 × 2, b1 jazz 0.5 + rock 0.5 × 2, a2 rock 1, u1 없음 → jazz 3, rock 2 → `재즈 0.6`, `록 0.4`.

테스트 이름과 확인:
1. `counts the hand example` — 위 값을 모두 `toEqual`/`toBeCloseTo(…, 12)`로.
2. `is empty without listens, and counts nothing it knows nothing about` — `listenRecap([], songs, vectors)`는 `total 0, counted 0`, 목록 모두 `[]`. `listenRecap(['ghost', 'x'], songs, vectors)`는 `total 2, counted 0`, 목록 모두 `[]`.
3. `keeps the top 10, the most recent first on a tie` — 노래 12곡을 한 번씩 들으면 songs는 10줄이고 첫 줄이 마지막에 들은 곡, 마지막 줄이 3번째로 들은 곡.
4. `tells artists with the same name apart by id` — 이름이 같은 `ar-x1`, `ar-x2` 두 가수 → 두 줄.
5. `is the same every time` — 두 번 부른 결과가 같다.

**`test/ui-recap.test.ts`** (`// @vitest-environment jsdom`, 위에 다른 ui 테스트와 같은 `vi.mock('../src/core/index', …fakeRecommender)`):
1. `recapRows speaks rank, name and value` — 위 손 예의 `Recap`으로: artists 첫 줄 `spoken === '1위 Beta 3번'`, `width === 100`; songs 첫 줄 `'1위 B1, Beta 2번'`; genres `['60%', '40%']`, 첫 줄 `'1위 재즈 60퍼센트'`; eras 첫 줄 label `2010년대`.
2. `the view switches kinds and shows ordered lists` — `createRecapView({ read: () => 손 예, returnTo })`를 `document.body`에 붙이고 `open()`: `el.hasAttribute('open')`, 포커스가 `가수` 버튼, `aria-pressed="true"`, `.rc-heading` `가수 Top 10`, `.rc-list > li` 2개, 첫 줄 `.sr-only`가 `1위 Beta 3번`. `장르` 클릭 → 제목 `장르 Top 10`, 노트가 보임.
3. `empty and partial states` — `total 0` → `.rc-empty` 보임, `ol` hidden, 머리말 `empty`. `total 7, counted 6` → 머리말 `partial(6, 7)`. 앨범이 없는 Recap에서 `앨범` → `none.albums`.
4. `closes with Escape and gives the focus back` — `cancel` 이벤트 → 닫힘, 포커스가 `returnTo()`.
5. `titles are text, never HTML` — label이 `EVIL`(test/ui-stub)인 줄 → `li img`가 없다.
6. `opens from the profile menu with the listens of this tab` — `startSignedUp([S.s07, S.s08])`, `$('.avatar').click()`, `byText('리캡 보기').click()` → `노래` 클릭 → `.rc-list > li .sr-only` 가 `['1위 곡 s08, 가수 1번', '2위 곡 s07, 가수 1번']`. `가수` → `['1위 가수 2번']`. `앨범` → `.rc-empty` 글이 `none.albums`(테스트 노래에 앨범이 없음).
7. `the menu keeps its order` — 메뉴 글이 `['내 취향 보기', '연동하기', '음악 플랫폼 · YouTube', '리캡 보기', '취향 다시 고르기', '기록 지우기', '프로필 삭제']`. (D가 메뉴 글을 바꾸면 그 줄만 맞춘다.)

### 3.5 문서

- `docs/user-guide.md` **프로필 메뉴** 목록의 `음악 플랫폼 · YouTube` 줄 다음에 이 줄을 넣는다:
  ```markdown
  - `리캡 보기`: 최근 들은 기록(최대 100번, 연달아 같은 곡은 한 번)을 그대로 세어 가수, 노래, 장르, 시대, 앨범마다 1~10위를 보여 줍니다. 가수·노래·앨범은 들은 횟수(`3번`), 장르·시대는 비율(`42%`)입니다. 함께 부른 가수도 한 번씩 세고, 한 노래가 여러 장르면 나눠서 셉니다. 같은 횟수면 최근에 들은 쪽이 위입니다. 노래 정보는 이 탭에서 받은 노래에서 찾으므로, 새로고침 뒤 오래된 기록 일부는 빠질 수 있고 그때는 `들은 기록 N번 중 노래 정보가 남아 있는 M번을 셌어요`라고 알려 줍니다.
  ```
- 설계 문서: 6절 참조.
- `docs/backlog.md`: 6절 참조.

---

## 4. 장르 그룹 영역 (백로그 5번)

### 4.1 현재 상태

- `src/ui/tree.ts:108-118` `createTree`: 층은 `edgeLayer`, `cardLayer`, `labelLayer`, `lensLayer` 순서로 `canvas.append(edgeLayer, cardLayer, labelLayer, lensLayer);`. 배경 층이 없다.
- `src/ui/tree.ts:276` `place()`: 확대(`view`)와 돋보기를 적용해 노드와 선을 화면 좌표로 놓는다. 확대, 끌기, 마우스 따라가기, 돋보기마다 불린다.
- `src/ui/tree.ts:337` `update(next, motion, keepView)`: 첫 줄에서 `mode`를 정하고 `stopClock();`. `mode === 'none'`이면 바로 `finish()`.
- `src/ui/tree.ts:458` `finish()`: 움직임이 끝난 상태로 맞추고 `place();` 뒤 `putInReadingOrder();`.
- `src/ui/tree.ts:971` 반환 객체: `el`, `controls`, `update`, `select`, `pending`, `reveal`, `focus`, `myPlace`.
- `src/ui/tree.ts:697` `cardOf`는 `.closest('.card, .label')`로 노래를 찾는다. 그래서 장르 이름에 `label` 클래스를 **쓰면 안 된다**.
- `src/ui/select.ts` `Scene`: `nodes`(id, x, y, role …, 화면 크기 기준 좌표, 확대 전)와 `width`, `height`. 노드 반지름은 2.5~12px(`RADII`).
- `src/ui/app.ts:708` `render()`: `tree.update(buildScene(shown()!, basis, size), motion, keepView);`.
- `src/ui/app.ts:827` `createLegend()`: `표시 설명` 팝업(`ul` 10줄 + 노트 2개). 아래 줄 `.below-tree`는 `rule`, `legend`, `tree.controls` 순.
- 추천 빨강: `style.css` `--accent #fa233b`, `--accent-strong #d90f28`, 길 `#ef6f7e`.

### 4.2 결정과 이유

| 항목 | 결정 | 이유 |
|---|---|---|
| 주 장르 | 노래의 `genresOf(vector)[0]`. 벡터는 지금 모음의 `vectorsOf(recommender.songs)`(추천 그래프와 같은 값). 장르가 없으면 어느 묶음에도 넣지 않는다. 나(ME)는 넣지 않는다 | 백로그 지시. 같은 장르 정의 |
| 묶기 | 장르마다 **단일 연결(single-link)**: 두 노래 중심 거리가 `link` 이하이면 같은 덩어리(사슬로 이어져도 같음). 합집합-찾기(union-find), 장르별 O(n²) | 흩어진 장르를 덩어리별로 나눈다. 150곡이면 1만 번 남짓의 거리 계산이라 1ms 안쪽 |
| 거리 기준 | `link = clamp(1.4 × √(width × height / 노래 수), 40, 110)` px(확대 전 좌표). 904×687에 150곡이면 약 90px, 390×620에 150곡이면 약 56px | 노래 하나가 차지하는 평균 간격의 1.4배. 화면과 곡 수가 바뀌어도 같은 느낌 |
| 최소 곡 수 | 덩어리가 **3곡 이상**일 때만 (`MIN_GROUP = 3`) | 백로그 예시. 1~2곡 영역은 잡음 |
| 모양 | **원들의 합집합**: 덩어리의 노래마다 반지름 `r = link / 2 + 8`인 원. 한 덩어리의 원들은 `opacity: .12`인 `<g>` 하나에 불투명 채움으로 그린다 | 이웃한 노래(거리 ≤ link)의 원은 16px 이상 겹쳐 한 덩어리로 이어진다. `<g>`에 투명도를 주면 덩어리 안의 겹침이 진해지지 않고(한 번에 합성), 다른 장르와 겹친 곳만 섞인다. 둘러싸는 큰 원 하나는 방사형 가지를 덮어 나까지 칠하므로 쓰지 않는다 |
| 테두리 | 없음, 채움만 | 백로그 |
| 색 | 아래 표(채움색과 글자색). 빨강 계열 없음 | 색약 3종 모의에서 가장 가까운 쌍도 ΔE 9 이상, 추천 빨강(#d90f28)과 ΔE 38 이상. 글자색은 흰 바탕 4.5:1 이상, 두 영역이 겹친 바탕(24%)에서도 4.5:1 이상 |
| 이름 | 덩어리마다 장르 이름(`GENRES` label) 하나. 가장 위(y가 가장 작은) 노래 원의 위 가장자리에서 14px 아래, 가운데 정렬. 11px, 굵기 600, 장르 글자색, 흰 테두리 3px. 화면 안으로 당기고, 먼저 놓은 이름(큰 덩어리부터)과 겹치면 뺀다 | 색만으로 구분하지 않는다(색약). 영역 안쪽 위가 노드 이름과 가장 덜 부딪힌다 |
| 그리는 순서 | 큰 덩어리부터(곡 수 내림차순 → `GENRES` 순 → 첫 id). 이름도 이 순서로 우선 | 작은 덩어리가 위에 보이고, 큰 장르 이름이 먼저 자리를 얻는다 |
| 층 | `<svg>`의 **첫 자식**(선보다 뒤). `aria-hidden="true"`, `pointer-events="none"` 속성 + CSS | 장식이라 누르기, 돋보기, 키보드를 막지 않는다. 화면 낭독기는 읽지 않는다(장르는 리캡과 범례에 글로 있음) |
| 확대·끌기·따라가기 | 층 전체에 `transform="translate(x,y) scale(k)"` 하나. 이름은 `scale(1/k)`로 글자 크기 유지 | 프레임마다 속성 1개(+이름 몇 개)라 가볍다 |
| 돋보기 | 영역은 **움직이지 않는다** | 돋보기는 잠깐이고 좁다. 원 150개를 프레임마다 옮기지 않아 가볍고, 영역이 흔들리지 않는다 |
| 바뀌는 애니메이션 | 새 장면 애니메이션이 시작하면 즉시 숨기고(`data-moving`), `finish()`에서 **새 장면의 최종 위치로** 다시 계산한 영역을 0.2초에 걸쳐 보인다. 움직임 줄이기면 바로 보인다 | 노드가 움직이는 동안 영역이 엉뚱한 곳에 남지 않는다. 계산은 장면마다 한 번 |
| 켜기/끄기 | 그래프 아래 `장르 영역` 버튼(`aria-pressed`). **기본 켜짐** | 사용자가 요청한 기능이라 처음부터 보이게 한다. 불투명도 0.12라 빨간 추천을 가리지 않는다 |
| 저장 | `groups.ts`가 자기 키 **`tune:groups`**에만 저장: 끄면 `"off"`, 켜면 키를 지움. 읽기·쓰기 실패는 무시하고 켜짐 | `storage.ts`(공유, D가 고칠 수 있음)를 건드리지 않는다. 개인정보가 아닌 화면 설정이라 프로필 삭제와 묶지 않는다 |
| 범례 | `표시 설명` 팝업에 `장르 영역` 소제목, 12장르 색 견본 2열 격자, 설명 한 줄 | 항상 같은 12개라 고정 목록이 단순하다 |
| 성능 | 150곡에서 주 장르(캐시) + 묶기 + 이름 배치 합쳐 수 ms. 테스트는 묶기 150곡 중앙값 20ms 미만(느린 기계 여유) | 백로그 |

#### 색 표 (확정)

| 장르 id | 이름 | 채움색 (영역, 견본) | 글자색 (이름) | 글자 대비 (흰 바탕) |
|---|---|---|---|---|
| kpop | K-pop | `#0072B2` 파랑 | `#006299` | 6.55 |
| pop | 팝 | `#E05AA8` 분홍 | `#9D3F76` | 6.17 |
| rock | 록 | `#8C5A2B` 갈색 | `#815328` | 6.56 |
| alternative | 얼터너티브·인디 | `#7B4FC9` 보라 | `#6F47B5` | 6.47 |
| hiphop | 힙합 | `#E3C200` 노랑 | `#7B6900` | 5.44 |
| rnb | R&B·소울 | `#E06A00` 주황 | `#9D4A00` | 6.15 |
| electronic | 일렉트로닉·댄스 | `#00A6B8` 청록 | `#006E79` | 5.99 |
| jazz | 재즈 | `#2B3A8C` 남색 | `#2B3A8C` | 10.06 |
| country | 컨트리·포크 | `#8A9A2B` 올리브 | `#616C1E` | 5.72 |
| metal | 메탈 | `#4A4F57` 회흑색 | `#4A4F57` | 8.24 |
| reggae | 레게 | `#2E9E4F` 초록 | `#217239` | 5.95 |
| ballad | 발라드·싱어송라이터 | `#7FC4F0` 하늘색 | `#476E86` | 5.47 |

색약 모의(Machado 2009, 강도 1, CIELAB ΔE76)에서 가장 가까운 쌍: 적색약 R&B/컨트리 9.2, 녹색약 K-pop/얼터너티브 12.5, 청색약 일렉트로닉/레게 10.3. 그래서 **이름을 늘 함께 적는다**.

### 4.3 구현 단계

#### 1) `src/core/groups.ts` (새 파일)

```ts
// Genre areas behind the graph: the main genre of every drawn song, and the clusters of one genre (backlog 5). No DOM here.
import { GENRES } from './genres.ts';
import type { GenreId } from './genres.ts';
import { vectorsOf } from './shares.ts';
import type { TagVector } from './tags.ts';
import { genresOf } from './taste.ts';
import type { Song } from './types.ts';

/** A cluster needs at least this many songs. */
export const MIN_GROUP = 3;
/** link = LINK_FACTOR * the average spacing of the songs, clamped to LINK_MIN..LINK_MAX px. */
export const LINK_FACTOR = 1.4;
export const LINK_MIN = 40;
export const LINK_MAX = 110;
/** Each song's circle reaches this far beyond half the link, so neighbours always overlap. */
export const AREA_PAD = 8;

export interface GroupPoint { id: string; x: number; y: number; genre: GenreId | null }
export interface GroupCircle { x: number; y: number; r: number }
export interface GenreGroup {
  genre: GenreId;
  /** Ascending. */
  ids: string[];
  /** One per id, in the order of ids. */
  circles: GroupCircle[];
  /** The top of the area: the circle of the song with the smallest y (then smallest x), at y - r. */
  top: { x: number; y: number };
}

/** Song id -> its best genre (genresOf(vector)[0]); songs without a genre are left out. Cached per songs map when vectors is not given. */
export function mainGenres(songs: ReadonlyMap<string, Song>, vectors?: ReadonlyMap<string, TagVector>): Map<string, GenreId>

export function linkDistance(view: { width: number; height: number }, count: number): number
// = Math.min(LINK_MAX, Math.max(LINK_MIN, LINK_FACTOR * Math.sqrt((view.width * view.height) / Math.max(1, count))))

export function genreGroups(
  points: readonly GroupPoint[],
  view: { width: number; height: number },
  link = linkDistance(view, points.length),
): GenreGroup[]
```

`mainGenres`: 모듈 안에 `const cache = new WeakMap<ReadonlyMap<string, Song>, Map<string, GenreId>>();`. `vectors`가 없을 때만 캐시를 읽고 쓴다. `const vs = vectors ?? vectorsOf(songs)`. 각 `id`에 `genresOf(vs.get(id) ?? new Map())[0]`이 있으면 넣는다. (`genresOf`는 적합도가 같으면 id 오름차순이므로 jazz와 rock이 같으면 `jazz`.)

`genreGroups` (이대로):
1. `r = link / 2 + AREA_PAD`.
2. `GENRES` 순서로 장르마다: `members = points.filter(p => p.genre === g)`를 `id` 오름차순으로 정렬.
3. 합집합-찾기: 모든 `i < j`에 대해 `Math.hypot(dx, dy) <= link`이면 합친다.
4. 덩어리마다 크기가 `MIN_GROUP` 미만이면 버린다. 남은 덩어리: `ids`(오름차순), `circles = ids.map(→ { x, y, r })`, `top`: y가 가장 작은 원(같으면 x가 작은 것)의 `{ x, y: y - r }`.
5. 결과 정렬: `ids.length` 내림차순 → `GENRES` 위치 오름차순 → `ids[0]` 오름차순.

입력(`points`)은 바꾸지 않는다. 새 배열과 새 객체만 만든다.

`src/core/index.ts`의 recap 줄 아래에:

```ts
export { AREA_PAD, genreGroups, linkDistance, mainGenres, MIN_GROUP } from './groups.ts';
export type { GenreGroup, GroupCircle, GroupPoint } from './groups.ts';
```

#### 2) `src/ui/groups.ts` (새 파일)

```ts
/** Draws the genre areas (core/groups.ts) behind the graph, the switch below it and the part of the legend. Decoration only. */
import './groups.css';
import { GENRES, type GenreId } from '../core/genres';
import { genreGroups, mainGenres, type GenreGroup } from '../core/groups';
import { ME, type Song } from '../core/types';
import { h, setAttrs, svg } from './dom';
import type { Scene } from './select';
import { FONT_FAMILY, measureWith } from './text';

export const GROUP_COLORS: Record<GenreId, { fill: string; text: string }> = { /* 4.2 색 표 그대로 */ };
export const GROUP_TEXTS = {
  toggle: '장르 영역',
  toggleTitle: '같은 장르 노래가 모인 곳을 옅은 색으로 보여 줘요',
  legendTitle: '장르 영역',
  legendNote: '같은 장르 노래가 3곡 이상 모인 곳을 옅은 색으로 칠하고 장르 이름을 적어요. 그래프 아래 장르 영역 버튼으로 끄고 켜요.',
};
export const GROUPS_KEY = 'tune:groups';
const LABEL_FONT = `600 11px ${FONT_FAMILY}`;
/** The label's baseline lies this far below the top of its area. */
const LABEL_DROP = 14;
const LABEL_HEIGHT = 13;
const LABEL_GAP = 4;

type StorageSource = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** True unless switched off before. A browser that refuses storage gets the default (on). */
export function readGroupsOn(source: StorageSource): boolean  // try { return source().getItem(GROUPS_KEY) !== 'off'; } catch { return true; }
export function writeGroupsOn(source: StorageSource, on: boolean): void  // try { on ? removeItem : setItem(GROUPS_KEY, 'off') } catch { /* ignored */ }

/** The groups of the songs drawn in a scene (ME left out), with the main genres of the pool. */
export function groupsOfScene(scene: Scene, songs: ReadonlyMap<string, Song>): GenreGroup[] {
  const genres = mainGenres(songs);
  const points = scene.nodes.filter((n) => n.id !== ME).map((n) => ({ id: n.id, x: n.x, y: n.y, genre: genres.get(n.id) ?? null }));
  return genreGroups(points, scene);
}

export function createGroupLayer(): {
  el: SVGGElement;
  /** Draws these groups for a view of this size; [] removes them all. */
  set(groups: readonly GenreGroup[], view: { width: number; height: number }): void;
  /** Follows the zoom: the whole layer moves, the names keep their size. */
  follow(view: { x: number; y: number; k: number }): void;
  /** Hidden at once while the songs move to a new scene. */
  hide(): void;
  /** Fades back in (CSS). */
  show(): void;
}

export function createGroupToggle(on: boolean, onChange: (on: boolean) => void): HTMLButtonElement
export function createGroupLegend(): HTMLElement
```

`createGroupLayer` 세부:
- `el = svg('g', { class: 'genre-groups', 'aria-hidden': 'true', 'pointer-events': 'none' })`. 안에 `areas = svg('g')`, `names = svg('g')` 순서로 붙인다(이름이 영역 위).
- `set(groups, view)`:
  - `areas.replaceChildren(...)`: 덩어리마다 `svg('g', { class: 'genre-group', 'data-genre': g.genre, fill: GROUP_COLORS[g.genre].fill })` 안에 `svg('circle', { cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: c.r.toFixed(1) })`.
  - 이름: `measure = measureWith(LABEL_FONT)`. 덩어리 순서대로 `text = GENRES label`, `w = measure(text)`, `x = clamp(top.x, w/2 + 4, view.width - w/2 - 4)`, `y = clamp(top.y + LABEL_DROP, LABEL_HEIGHT + 2, view.height - 4)`. 상자 `{ left: x - w/2, right: x + w/2, top: y - LABEL_HEIGHT + 2, bottom: y + 2 }`가 이미 놓은 상자와 `LABEL_GAP` 안으로 겹치면 건너뛴다. 놓으면 `svg('text', { class: 'genre-label', 'data-genre': …, fill: GROUP_COLORS[g].text })`, `textContent = text`, 위치 `{x, y}`를 기억한다. `names.replaceChildren(...)`.
  - 마지막 `k`를 `NaN`으로 되돌려 다음 `follow`가 이름 위치를 반드시 다시 쓰게 한다.
- `follow({ x, y, k })`: 층에 `transform = translate(${x.toFixed(2)},${y.toFixed(2)}) scale(${k.toFixed(4)})`(같은 값이면 쓰지 않음). `k`가 마지막 값과 다르면 이름마다 `transform = translate(${lx.toFixed(1)},${ly.toFixed(1)}) scale(${(1 / k).toFixed(4)})`.
- `hide()`: `el.setAttribute('data-moving', '')`. `show()`: `el.removeAttribute('data-moving')`.

`createGroupToggle(on, onChange)`:
- `h('button', { type: 'button', class: 'quiet group-toggle', 'aria-pressed': String(on), title: GROUP_TEXTS.toggleTitle }, GROUP_TEXTS.toggle)`.
- 누르면 `next = aria-pressed !== 'true'`, `aria-pressed = String(next)`, `onChange(next)`.

`createGroupLegend()`:
```
<div class="legend-groups">
  <p class="legend-groups-title">장르 영역</p>
  <ul class="legend-genres">  // GENRES 순 12개
    <li><i class="key-genre" style="background: {fill}"></i><span>{label}</span></li>
  </ul>
  <p class="note">{legendNote}</p>
</div>
```
견본 색은 상수이므로 `i.style.background = fill`로 넣는다.

#### 3) `src/ui/groups.css` (새 파일)

```css
/* Genre areas behind the graph (groups.ts). Decoration only: they never catch the pointer. */
.genre-groups { pointer-events: none; transition: opacity .2s ease; }
.genre-groups[data-moving] { opacity: 0; transition: none; }
/* The opacity is on the group, so the circles of one area add up to one even tint; only different areas mix. */
.genre-group { opacity: .12; }
.genre-label { font-size: 11px; font-weight: 600; text-anchor: middle; opacity: .9; paint-order: stroke; stroke: #fff; stroke-width: 3px; stroke-linejoin: round; }

.group-toggle[aria-pressed="false"] { color: var(--muted); }

/* In the legend (표시 설명). style.css sets `.legend i { height: 0 }` and `.legend li` rows: these override with two classes. */
.legend { max-height: min(640px, calc(100dvh - 120px)); overflow-y: auto; }
.legend-groups { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--hair); }
.legend-groups-title { margin-bottom: 4px; font-size: 13px; font-weight: 600; }
.legend-genres { display: grid; grid-template-columns: 1fr 1fr; column-gap: 8px; }
.legend .legend-genres li { gap: 8px; padding: 2px 0; font-size: 12px; }
.legend .key-genre { width: 14px; height: 14px; margin: 0 2px; border-radius: 4px; opacity: .45; }
```

`prefers-reduced-motion`은 `style.css`의 `* { transition: none !important; }`가 이미 처리한다.

#### 4) `src/ui/tree.ts` — 정확히 6곳 (고치기 직전에 다시 읽는다)

1. import: `import { fitName } from './text';` 바로 아래에
   ```ts
   import type { GenreGroup } from '../core/groups';
   import { createGroupLayer } from './groups';
   ```
2. 층: `const cardLayer = svg('g');` 바로 아래에 `const groups = createGroupLayer();`. 그리고
   `canvas.append(edgeLayer, cardLayer, labelLayer, lensLayer);` 를
   `canvas.append(groups.el, edgeLayer, cardLayer, labelLayer, lensLayer);` 로. 바로 위 주석 끝에 `The genre areas lie behind everything.`을 더한다.
3. `function place(): void {` 의 첫 줄 `project();` **앞에** `groups.follow(view);`.
4. `update()`의 `stopClock();` 바로 아래(같은 함수 안의 첫 `stopClock();`)에 `if (mode !== 'none') groups.hide();`.
5. `finish()`에서 `putInReadingOrder();` 바로 **위**의 `place();` 다음 줄에 `groups.show();`.
6. 반환 객체의 `myPlace(): …` 메서드 **앞**에:
   ```ts
    /** The genre areas behind the songs (groups.ts), for the scene that was last given to update. [] removes them. */
    setGroups(list: readonly GenreGroup[]): void {
      groups.set(list, scene);
      groups.follow(view);
    },
   ```

이 밖의 tree.ts는 바꾸지 않는다. (`setGroups`는 `update` 바로 뒤에 불린다: 애니메이션이면 숨긴 채로 그리고 `finish()`가 보이고, `mode === 'none'`이면 이미 `finish()`가 끝났으므로 바로 보인다.)

#### 5) `src/ui/app.ts` — 장르 영역 부분 (고치기 직전에 다시 읽는다)

1. import: 새 줄 `import { createGroupLegend, createGroupToggle, groupsOfScene, readGroupsOn, writeGroupsOn } from './groups';`. `import { buildScene } from './select';` 를 `import { buildScene, type Scene } from './select';` 로.
2. 상태: 3.3의 `let heardSongs …` 아래에
   ```ts
   let groupsOn = readGroupsOn(storage);
   /** The scene the graph was last drawn with, so that the genre areas can be switched without drawing again. */
   let lastScene: Scene | null = null;
   ```
3. `const legend = createLegend();` 바로 아래에
   ```ts
   const groupToggle = createGroupToggle(groupsOn, (on) => {
     groupsOn = on;
     writeGroupsOn(storage, on);
     showGroups();
   });
   ```
4. 페이지: `legend, tree.controls)),` 를 `legend, groupToggle, tree.controls)),` 로.
5. `render()`: `tree.update(buildScene(shown()!, basis, size), motion, keepView);` 를
   ```ts
   lastScene = buildScene(shown()!, basis, size);
   tree.update(lastScene, motion, keepView);
   showGroups();
   ```
   로 바꾸고, `render` 함수 바로 아래에
   ```ts
   /** The genre areas behind the songs of the drawn scene (groups.ts); none when switched off. */
   function showGroups(): void {
     tree.setGroups(groupsOn && lastScene && recommender ? groupsOfScene(lastScene, recommender.songs) : []);
   }
   ```
6. `forget()`: 3.3에서 더한 `heardSongs = new Map();` 아래에 `lastScene = null;`.
7. `createLegend()`: `] as const).map(([key, text]) => h('li', {}, …)))),` 로 끝나는 `h('ul', …)` 바로 뒤, 첫 `h('p', { class: 'note' }, '확대: …')` 앞에 `createGroupLegend(),` 를 넣는다.

### 4.4 테스트

**`test/core-groups.test.ts`** (DOM 없음):
1. `linkDistance follows the spacing of the songs` — `(904×687, 150)` ≈ `90.0834`(4자리), `(390×620, 150)` ≈ `56.2096`, `(100×100, 150) = 40`, `(2000×2000, 10) = 110`.
2. `groups by single link, needs 3 songs, and splits scattered clusters` — `link = 50`, view 1000×1000:
   - kpop: k1(0,0), k2(40,0), k3(80,0), k4(300,0), k5(340,0)
   - jazz: j1(0,100), j2(30,100), j3(200,100)
   - rock: r1(0,200), r2(45,200), r3(90,200), r4(500,200), r5(545,200), r6(590,200)
   - n1(10,10) genre null
   - 기대(`r = 50/2 + 8 = 33`): `[{ genre: 'kpop', ids: ['k1','k2','k3'], circles: [{0,0,33},{40,0,33},{80,0,33}], top: {x:0, y:-33} }, { genre: 'rock', ids: ['r1','r2','r3'], …, top: {x:0, y:167} }, { genre: 'rock', ids: ['r4','r5','r6'], …, top: {x:500, y:167} }]`. k1–k3은 80px로 멀지만 k2를 거쳐 한 덩어리(단일 연결). k4–k5, j1–j2는 2곡이라 없음. 거리가 정확히 `link`인 경우도 이어지는지 따로 확인: `link = 50`, pop `p1(0,0)`, `p2(50,0)`, `p3(100,0)` → pop 덩어리 1개(ids 3개).
3. `does not depend on the input order and does not change the input` — 섞은 입력도 결과가 같다. 입력 배열을 `structuredClone`해 두고 호출 뒤 같은지 본다.
4. `mainGenres takes the best genre and leaves songs without one out` — `vectors`: `j → {jazz:1}`, `jr → {jazz:1, rock:1}`, `none → {english:1}` → `Map { j → 'jazz', jr → 'jazz' }`, `none` 없음.
5. `150 songs take a few ms` — 고정 씨앗 LCG로 904×687 안에 150점, 장르는 `GENRES[i % 12]`. 10번 재서 중앙값 `< 20` ms.

**`test/ui-groups.test.ts`** (`// @vitest-environment jsdom`, `vi.mock('../src/core/index', …fakeRecommender)`):
1. `the layer is decoration behind everything` — `createGroupLayer().el`의 `aria-hidden === 'true'`, `pointer-events === 'none'`.
2. `draws one tinted group per cluster and one name each` — 두 덩어리(kpop, jazz)를 `set` → `.genre-group` 2개, `fill`이 `GROUP_COLORS`의 채움색, 원 개수 일치, `.genre-label` 글이 `K-pop`, `재즈`이고 `fill`이 글자색. 이름이 `.label` 클래스를 갖지 않는다.
3. `skips a name that would cover another` — 같은 `top`을 가진 두 덩어리 → `.genre-label` 1개(먼저 온 것).
4. `follows the zoom and keeps the names' size` — `follow({ x: 10, y: 20, k: 2 })` → 층 `transform === 'translate(10.00,20.00) scale(2.0000)'`, 이름 `transform`이 `scale(0.5000)`으로 끝남. `set([])` → 자식 없음.
5. `colours: every genre has one, no red, readable names` — `Object.keys(GROUP_COLORS).sort()`가 `GENRES` id 정렬과 같다. 채움색 어느 것도 `#fa233b`, `#d90f28`, `#ef6f7e`가 아니다. 글자색마다 흰색 대비(상대 휘도 공식) `>= 4.5`.
6. `the areas never move a song` (배치 보장) — `test/fixtures/songs.json`으로 **진짜** `createRecommender`(이 파일은 mock이 있으므로 `await vi.importActual<typeof import('../src/core/index')>('../src/core/index')`로 진짜를 가져온다), `recommend({ genres: { jazz: 2, rock: 1 }, artists: {}, eras: [] }, [], DEFAULT_SETTINGS)`, `scene = buildScene(result, [], { width: 904, height: 687 })`. (이 문서를 쓸 때 같은 규칙으로 재 보니 904×687에서 덩어리 10개쯤, 묶기 0.3ms였다.) `before = scene.nodes.map(n => [n.id, n.x, n.y])`. `groups = groupsOfScene(scene, rec.songs)` 뒤 `scene.nodes`가 `before`와 같고, `buildScene`을 다시 해도 같다. 그리고 `groups.length > 0`, 모든 덩어리가 3곡 이상, 모든 id가 장면에 있고 ME가 아니며, 모든 id의 `mainGenres(rec.songs).get(id) === g.genre`.
7. `the app draws the layer first and switches it` — `startSignedUp()`: `$('svg.tree').firstElementChild`가 `.genre-groups`. `byText('장르 영역')`의 `aria-pressed === 'true'`. 모든 `.card`의 `transform`을 기록 → 버튼 클릭 → `aria-pressed 'false'`, `localStorage.getItem('tune:groups') === 'off'`, `.genre-group` 0개, `.card` `transform`이 그대로. 다시 `start()` → `aria-pressed 'false'`. 클릭 → 키가 사라짐(`null`).
8. `with genres, areas appear and the songs stay where they were` — `const api = fakeApi(); api.handlers.pool = (req) => { const p = poolFor(req); p.songs = p.songs.map((s) => ({ ...s, tags: [{ name: 'jazz', count: 5 }] })); return p; };` `save({}); await start(true, api);` → `.genre-group[data-genre="jazz"]` 1개 이상, `.genre-label` 글 `재즈`. 카드 `transform`을 기록 → 끄기 → 카드 `transform` 그대로. (14곡이 나를 둘러싼 별 모양이고, 이 문서를 쓸 때 재 보니 가장 가까운 이웃이 66~89px로 `link` 110px 안쪽이었다. 만약 0개면 실제 위치를 출력해 원인을 보고, 상수를 테스트에 맞춰 바꾸지는 않는다.)
9. `hidden while the songs move, back after` — 파일 안에 `const tap = async (el: Element) => { press(el); await flush(); };`(ui-app.test.ts와 같음)를 두고, `vi.useFakeTimers(); await startSignedUp([], false, api /* 8번처럼 jazz 태그 */); await tap(card(S.s07));` → `.genre-groups`에 `data-moving`이 있다. `vi.advanceTimersByTime(2000)` → `data-moving`이 없다. (test/ui-app.test.ts의 `while moving, a recommendation that is still grey counts as grey`와 같은 방식.)
10. `the legend lists the twelve genres` — `byText('표시 설명').click()` → `#legend .legend-genres li` 12개, 첫 글 `K-pop`.

### 4.5 문서

- `docs/user-guide.md` **그래프 읽는 법** 표의 `| 점선 | … |` 줄 다음에 이 줄:
  ```markdown
  | 옅은 색 영역과 장르 이름 | 같은 장르(노래의 1순위 장르) 노래가 3곡 이상 가까이 모인 곳. 색은 장르마다 다르고 이름이 함께 적힙니다. 그래프 아래 `장르 영역` 버튼으로 끄고 켭니다 |
  ```
  표 아래 문단들 뒤(`## 기능과 동작` 바로 위)에 이 문단:
  ```markdown
  **장르 영역.** 노래마다 태그로 가장 잘 맞는 장르 하나를 정하고, 같은 장르 노래끼리 가까이(평균 간격의 1.4배, 40~110px 안) 이어진 덩어리가 3곡 이상이면 그 노래들 둘레를 옅은 색으로 칠합니다. 장르를 모르는 노래와 나는 넣지 않습니다. 노래 위치는 바뀌지 않고, 영역은 누르기와 키보드를 막지 않습니다. 확대하면 함께 커지지만 돋보기에는 움직이지 않습니다. 새 노래를 듣는 동안 잠깐 사라졌다가 노래가 자리를 잡으면 다시 나타납니다. 기본은 켜짐이고, 끄면 이 브라우저에 기억합니다(`tune:groups`). 장르별 색은 `표시 설명`에 있습니다.
  ```
- `docs/user-guide.md` **저장** 절의 localStorage 줄 끝에 이 문장:
  ```markdown
  그래프의 `장르 영역`을 껐는지는 따로 `tune:groups`에 저장합니다(개인정보 아님, 프로필 삭제와 무관).
  ```

---

## 5. 확인 방법

명령(각각 1분 안쪽):

```bash
cd /Users/jiwonhan/git/tune
npx vitest run test/core-recap.test.ts test/core-groups.test.ts test/ui-recap.test.ts test/ui-groups.test.ts
npx vitest run test/core* test/data*
npx vitest run test/ui-*
npx vitest run test/server*
npx tsc --noEmit
npm run build
```

`npm test` 전체가 1분을 넘으면 위처럼 나눠 돌린다.

실제 브라우저:

```bash
TMP=$(mktemp -d)
PORT=5403 DATA_DIR="$TMP" node --disable-warning=ExperimentalWarning server/index.ts --dev > "$TMP/server.log" 2>&1 &
echo $!          # 이 pid를 적어 둔다
```

- http://127.0.0.1:5403 을 쓸 수 있는 브라우저 도구로 연다. `--dev`는 다른 에이전트가 파일을 저장할 때마다 다시 불러오므로, 이상하면 `npm run build` 뒤 `PORT=5403 DATA_DIR="$TMP" npm start`(pid 적기)로 빌드본을 본다.
- 가입(이름은 `테스트`처럼 가짜로) → 회색 노래 3개 듣기 → 확인. 볼 화면(캡처해서 직접 본다):
  1. 1440×900: 그래프 뒤 옅은 색 영역과 장르 이름. 빨간 추천과 선이 영역 위에 또렷한지.
  2. 마우스를 그래프 위에서 움직일 때(돋보기): 영역이 그대로이고 노드 누르기가 되는지.
  3. 회색 노래를 누른 직후: 영역이 사라졌다가 움직임이 끝나면 새 자리에 다시 나타나는지.
  4. `+` 두 번 확대: 영역이 노드와 함께 커지고 이름 글자 크기는 같은지.
  5. `장르 영역` 끄기 → 새로고침 → 꺼진 채인지. 다시 켜기.
  6. `표시 설명` 팝업: 12장르 견본, 화면 밖으로 넘치지 않는지.
  7. 프로필 메뉴 `리캡 보기`: 다섯 항목 각각, 들은 곡 수와 맞는지, Escape로 닫히고 포커스가 프로필 버튼으로 가는지.
  8. 390×844(휴대폰): 그래프 영역, 아래 줄(표시 설명 · 장르 영역 · 확대 버튼)이 한 줄에 맞는지, 리캡 창 버튼 5개가 한 줄이고 목록이 읽히는지.
- 끝나면 `kill <pid>`로 **띄운 서버만** 끈다. `$TMP`는 지워도 된다.

---

## 6. 문서 갱신 (공유 문서는 고치기 직전에 다시 읽고 자기 절만)

1. `docs/backlog.md`
   - 목록의 4번, 5번 줄을 이렇게 바꾼다:
     ```markdown
     4. **리캡: 항목별 Top 10** (완료, 2026-12-26). 프로필 메뉴 `리캡 보기`.
     5. **장르 그룹 영역** (완료, 2026-12-26). 그래프 아래 `장르 영역` 버튼.
     ```
   - 맨 위 문단의 `**리캡(항목별 Top 10)은 계획만 있고, ` 부분은 리캡 언급만 지운다(다른 항목 문구는 그 담당이 고친다).
   - `## 4. 리캡 …`과 `## 5. 장르 그룹 영역 …` 절의 본문을 각각 두세 줄 요약 + "구현됨: `src/core/recap.ts`, `src/ui/recap.ts` / `src/core/groups.ts`, `src/ui/groups.ts`. 자세한 규칙은 설계 문서 해당 장과 사용 설명서."로 바꾸고, 제목의 `(계획만, …)`을 `(완료)`로.
2. `docs/2026-12-26-live-catalog-design.md` 맨 끝에 새 장 `## 15. 리캡과 장르 영역` (다른 트랙이 먼저 15장을 썼으면 다음 번호). 내용: 3.2와 4.2의 결정 표를 줄여 옮긴다(셈 규칙, 정렬, 정보 없는 기록 처리, 주 장르, 단일 연결 공식 `link = clamp(1.4·√(W·H/n), 40, 110)`, `r = link/2 + 8`, 3곡 이상, 색 표, 층 순서, 애니메이션·돋보기 동작, `tune:groups`). 손 계산 예(3.4) 한 개.
3. `docs/2026-12-26-work-log.md`: 4장 끝(`## 5. 실행과 확인 방법` 바로 위)에 `### C 트랙: 리캡과 장르 영역 (2026-12-26)` 절. 한 일, 바꾼 공유 파일 목록, 테스트 수와 결과, 브라우저 확인 결과, 남은 한계(새로고침 뒤 오래된 기록은 리캡에서 빠질 수 있음, 돋보기 중 영역은 그대로)를 짧게.
4. `README.md` **주요 기능** 표에서 `| 최종 선택 | … |` 줄 다음에 기능마다 한 줄씩, 두 줄만:
   ```markdown
   | 리캡 | 프로필 메뉴 `리캡 보기`: 들은 기록에서 가수, 노래, 장르, 시대, 앨범마다 1~10위 |
   | 장르 영역 | 같은 장르 노래가 모인 곳을 그래프 뒤에 옅은 색으로 칠하고 이름을 적음. 버튼으로 끄고 켬 |
   ```
5. 3.5, 4.5의 `docs/user-guide.md` 문장.

---

## 7. 하지 말 것

- `src/ui/storage.ts`, `src/ui/menu.ts`, `src/ui/style.css`, `src/core/types.ts`, `src/api/*`, `server/*`, `src/ui/carousel.ts`, `src/ui/taste-rank.ts`, `src/ui/layout.ts`, `src/ui/labels.ts`, `src/ui/lens.ts`를 고치지 않는다.
- tree.ts에서 4.3-4)의 6곳 밖을 고치지 않는다. 특히 `arrange`, `pointermove`, `step`, `cardNear`, `project`는 A 담당이다.
- 노드 위치, 크기, 배치 상수(`select.ts` `RADII`, `layout.ts`)를 바꾸지 않는다. 영역 때문에 노드를 옮기지 않는다.
- 장르 이름에 `label` 클래스를 쓰지 않는다(누르기 판정이 그 클래스를 본다). 영역에 `pointer-events`를 켜지 않는다.
- 추천 빨강 계열(#fa233b, #d90f28, #ef6f7e와 비슷한 빨강)을 장르 색으로 쓰지 않는다. 색 표를 바꾸지 않는다.
- 리캡에 최근 가중치를 쓰지 않는다. 노래 정보를 얻으려고 새 API를 만들거나 서버에 요청을 더하지 않는다.
- `tune:v3` 저장 형식에 필드를 더하지 않는다.
- `innerHTML`을 쓰지 않는다(`h()`, `svg()`만).
- 테스트를 통과시키려고 상수나 기존 테스트의 기대값을 바꾸지 않는다. 메뉴 순서 테스트가 깨지면 메뉴 위치를 다시 본다.
- git 쓰기, 5173 포트, 남이 띄운 서버 끄기는 하지 않는다.
