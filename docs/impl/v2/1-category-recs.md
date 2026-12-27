# 1. 추천 카테고리

> **2026-12-27:** 사용자 요청으로 줄의 자리가 헤더 아래에서 추천 패널의 `추천 5곡` 바로 위로 바뀌었다. 아래의 자리 설명과 그 코드는 처음 만들 때의 것이다. 지금 규칙은 설계 문서 18장.

작성일 2026-12-26. 먼저 적용할 지시서: 없음(지금 저장소에서 시작).

## 1. Sonnet에게

1. **git 쓰기 금지.** commit, push, branch, PR은 사용자가 한다.
2. **개인정보 금지.** 이름, 이메일, 사용자 이름, 태어난 해를 요청, 로그, 코드에 넣지 않는다.
3. **외부 서비스 예절.** 호스트마다 1.1초(iTunes 3.1초)에 한 번. 봇 확인 페이지는 우회하지 않는다. 자동 테스트는 인터넷을 쓰지 않는다.
4. 새 의존성, 다운로드, 로고는 쓰지 않는다.
5. 확인용 서버는 포트 **5402**와 임시 `DATA_DIR`로 띄우고 **그 pid만** 끈다. 5173은 사용자가 쓴다. 테스트 브라우저는 `--mute-audio`로 띄운다.
6. **순서:** v2 지시서는 1 → 6 순서로 적용한다. 자리는 줄 번호가 아니라 `찾기` 글로 찾는다. `찾기` 글이 한 번이 아니면 멈추고, 앞 지시서가 바꾼 것인지 본 뒤 뜻을 지키는 가장 작은 변경을 하고 작업 로그에 적는다.
7. 아래 코드는 시제품에서 옮긴 것이다. 고쳐 쓰지 말고 그대로 넣는다. 정해지지 않은 것은 없다.

## 2. 요청과 끝났을 때 참이어야 하는 것

> 추천도 위 상단바에 선택하면서 추천받을 수 있게끔 1. 종합 2. (카테고리 1) 3. (카테고리 2) 등 ... 총 4개. 카테고리 나열 기준은 가장 많이 들은 카테고리 top 3로.

- [ ] 헤더 바로 아래에 그래프와 패널을 모두 덮는 한 줄이 있다: `종합` + 장르 최대 3개. 휴대폰(899px 이하)에서는 검색창 아래, 옆으로 밀 수 있다.
- [ ] 장르는 많이 들은 순서다. 모자라면 가입 장르(강도 순)로 채운다.
- [ ] 고르면 추천 5곡, 빨간 노래와 선, 까닭, `최종 선택`, 재생 바 순서가 함께 바뀌고 확대 비율은 그대로다.
- [ ] `종합`은 처음 값이며 결과가 전과 똑같다. 다른 카테고리를 보고 돌아와도 같다.
- [ ] 노래가 모자란 장르도 5곡이 나온다. 받는 동안 있는 곡을 먼저 보여 주고 알린다.
- [ ] ⌃ ⌄ ×는 모든 카테고리에 적용된다. 뺀 곡은 어디에도 없다.
- [ ] 듣고 나서 고른 장르가 3위 밖이면 마지막 자리에 남고, 다른 것을 고르면 사라진다.
- [ ] `옛 공식과 비교`는 `종합`에서만 보인다. 새로고침하면 `종합`이다.

## 3. 결정과 이유

| 항목 | 결정 | 이유 |
|---|---|---|
| 카테고리 | `GENRES` 12개. 노래가 그 장르인지는 `inGenre`(`genresOf`에 들고 `genreFit ≥ MIN_GENRE_FIT`) | 엉뚱한 태그 하나로 들어온 노래를 막는다. 상수는 `taste.ts`에 이미 있다 |
| 계산 | 같은 걷기, 같은 나무. **후보만** 거른다 | 그래프가 흔들리지 않고 점수 설명이 그대로 맞다 |
| 순위 세기 | `listenRecap(basis(), heardSongs).genres` | `counted()`에서 아직 답을 기다리는 노래만 뺀 것이다. 답이 오면 `counted()`와 같다. 누르는 순간 줄이 먼저 바뀌면 화면이 두 번 바뀐다 |
| 서버 요청 | `PoolRequest.genre`. 답의 원래 부분은 그대로, 더한 노래는 `genre`에 따로 | `종합`이 늘 전과 같다. 요청 한 번으로 둘 다 받는다 |
| 더 묻는 기준 | 추천할 수 있는 그 장르 노래가 10곡 미만(`CATEGORY_ENOUGH`), 12곡까지 채움(`CATEGORY_WANTED`) | 5곡에서 몇 곡을 빼도 남는다. 빼서 5곡(`CATEGORY_LEAST`)보다 적어지면 다시 묻는다 |
| 어디서 채우나 | 저장된 노래만. 가까운 것(`r`) → 태그가 비슷하고 많이 들은 것. 한 가수 2곡까지 | 처음 넣는 노래만으로 장르마다 74곡 이상이다. 새 외부 요청이 없다 |
| 150곡 | 넘으면 자리가 남아 들어온 노래(`without`)를 그 카테고리에서만 뺀다 | 배치는 150곡까지 확인했다 |
| 받는 동안 | 있는 곡을 바로 보이고 목록을 흐리게, `재즈 노래를 더 찾고 있어요` | 고른 것이 바로 보인다 |
| 5곡이 안 될 때 | `추천할 수 있는 재즈 노래가 3곡뿐이에요.` | 다른 장르로 몰래 채우지 않는다 |
| 옮긴 자리 | `Move.list`에 옮긴 목록을 적고, 정확한 자리는 그 목록에서만, 두 곡의 순서는 모두에서 | `종합`에서 4위로 올린 곡이 다른 목록의 1위에서 4위로 내려가면 안 된다 |
| 새 가입·취향 다시 고르기 완료 | `종합`으로 | 새 시작 |
| 저장 | 하지 않음 | 정해진 결정 |

**여러 곡 누르기 상태와의 관계:** `category`는 `base`/`pending`과 따로다. `refresh()`는 언제나 지금 카테고리를 함께 묻는다. 누른 곡을 기다리는 중에 카테고리를 고르면, 이미 나간 요청이 그 장르를 모를 때만 다시 묻고 조용한 0.5초는 그대로 간다. 장르만 더 찾는 요청(`lookingFor`)은 누르기, 다른 선택, 가입 화면이 끊으며, 그 답은 `종합`의 모음을 바꾸지 않는다.

**측정 (저장된 노래만, 가상 사용자 80명, 1,110번):** 5곡이 안 나온 경우: 처음 넣은 DB 6~11%, 쓰던 DB 11~12% → 적용 뒤 0%. 부족이 잦은 장르: 컨트리·포크, 발라드, 레게, 메탈. 서버 계산 중앙값 22~32ms. 실제 서버에서 첫 요청 5.3초(목록을 새로 받음), 그다음 0.3초.

## 4. 지금 있는 것

- `src/ui/app.ts`: `requestPool()`, `install()`, `settle()`, `refresh()`, `recalculate()`, `render()`. 상태 `base`, `pending`, `owed`.
- `src/core/recommend.ts` `recommend()`의 `eligible`, `pin`. `src/core/recap.ts` `listenRecap()`.
- `server/pool.ts` 5~7단계, `server/routes.ts` `parsePoolRequest()`.

## 5. 바꿀 파일

| 파일 | 종류 |
|---|---|
| `src/core/category.ts` | 새 파일 |
| `src/core/feedback.ts` | 수정 |
| `src/core/index.ts` | 수정 |
| `src/core/recommend.ts` | 수정 |
| `src/core/taste.ts` | 수정 |
| `src/core/types.ts` | 수정 |
| `src/api/client.ts` | 수정 |
| `src/api/types.ts` | 수정 |
| `server/db.ts` | 수정 |
| `server/pool.ts` | 수정 |
| `server/routes.ts` | 수정 |
| `src/ui/app.ts` | 수정 |
| `src/ui/category.css` | 새 파일 |
| `src/ui/category.ts` | 새 파일 |
| `src/ui/panel.ts` | 수정 |
| `src/ui/storage.ts` | 수정 |
| `test/core-category.test.ts` | 새 파일 |
| `test/server-category.test.ts` | 새 파일 |
| `test/ui-category.test.ts` | 새 파일 |
| `README.md` | 수정 |
| `docs/2026-12-26-live-catalog-design.md` | 수정 |
| `docs/2026-12-26-work-log.md` | 수정 |
| `docs/backlog.md` | 수정 |
| `docs/user-guide.md` | 수정 |

## 6. 구현 단계

각 단계의 `찾기` 글은 그 파일에 **정확히 한 번** 나온다. 그 부분을 `바꾸기` 글로 통째로 바꾼다. 위에서부터 차례로 한다. 문서(`docs/`, `README.md`)도 단계에 들어 있다.

### 단계 1. `src/core/category.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// '추천 카테고리': which genres stand in the bar above the graph, and what a pool holds of one genre. No DOM here.
import { GENRES } from './genres.ts';
import type { GenreId } from './genres.ts';
import { vectorsOf } from './shares.ts';
import { inGenre } from './taste.ts';
import type { CoListen, Dataset, Relation, Song, Taste } from './types.ts';

/** Genres in the bar next to '종합'. */
export const TOP_CATEGORIES = 3;
/** With fewer unheard songs of a genre than this the screen asks the server for more of them. */
export const CATEGORY_ENOUGH = 10;
/** With fewer than this the five are not full: more are asked for again, also after songs were taken out. */
export const CATEGORY_LEAST = 5;
/** So many unheard songs of the chosen genre a pool should have; the server adds what is missing. */
export const CATEGORY_WANTED = 12;

/**
 * The genres of the bar: `listened` (most listened first, the order of the recap), then the genres chosen at the sign-up,
 * stronger first (ties in the order of GENRES), until there are three. Fewer when there are no more.
 * `chosen` stays although it is not one of them any more: it takes the last place.
 */
export function topCategories(listened: readonly GenreId[], taste: Taste['genres'], chosen: GenreId | null = null): GenreId[] {
  const liked = GENRES.map(({ id }) => id).filter((id) => (taste[id] ?? 0) > 0).sort((a, b) => taste[b]! - taste[a]!);
  const top = [...new Set([...listened, ...liked])].slice(0, TOP_CATEGORIES);
  if (chosen === null || top.includes(chosen)) return top;
  return [...top.slice(0, TOP_CATEGORIES - 1), chosen];
}

/** How many songs of the genre could be recommended: songs of the pool that are not in `without` (listened to or taken out). */
export function countOfGenre(songs: ReadonlyMap<string, Song>, genre: GenreId, without: ReadonlySet<string>): number {
  const vectors = vectorsOf(songs);
  return [...songs.keys()].filter((id) => !without.has(id) && inGenre(genre, vectors.get(id)!)).length;
}

/** What a pool answer brings for the chosen genre: songs to add, their lines, and the ordinary songs that make room. */
export interface GenreSongs {
  id: GenreId;
  songs: Song[];
  /** Lines with at least one end in `songs`. */
  edges: CoListen[];
  relations: Relation[];
  listenCounts: Record<string, number>;
  /** Songs of the pool that are left out while this genre is chosen, so that the graph stays at 150 songs. */
  without: string[];
}

/** The pool with the songs of a genre added. The pool itself is not changed: '종합' goes on using it as it came. */
export function withGenreSongs(pool: Dataset, more: Omit<GenreSongs, 'id'>): Dataset {
  const out = new Set(more.without);
  const nodes = [...pool.nodes.filter((song) => !out.has(song.id)), ...more.songs];
  const ids = new Set(nodes.map((song) => song.id));
  const inside = (line: { source: string; target: string }) => ids.has(line.source) && ids.has(line.target);
  return {
    nodes,
    edges: [...pool.edges, ...more.edges].filter(inside),
    relations: [...(pool.relations ?? []), ...more.relations].filter(inside),
    listenCounts: { ...pool.listenCounts, ...more.listenCounts },
  };
}
```

### 단계 2. `src/core/feedback.ts`

**2.1 찾기**

<!-- find -->
```ts
// Pure functions only; the same feedback always gives the same result.
```

**바꾸기**

<!-- replace -->
```ts
// Pure functions only; the same feedback always gives the same result.
import type { GenreId } from './genres.ts';
```

**2.2 찾기**

<!-- find -->
```ts
 * A press that exactly undoes the latest move takes that move away instead of adding one.
 * after: the latest listen now (see Move.after); left out, the move does not keep its place.
 */
export function moveSong(
  feedback: Feedback, order: readonly string[], id: string, step: -1 | 1, at: number, after?: string | null,
```

**바꾸기**

<!-- replace -->
```ts
 * A press that exactly undoes the latest move (in the same list) takes that move away instead of adding one.
 * after: the latest listen now (see Move.after); left out, the move does not keep its place.
 * list: the category whose five are shown (see Move.list); null for '종합'.
 */
export function moveSong(
  feedback: Feedback, order: readonly string[], id: string, step: -1 | 1, at: number, after?: string | null, list: GenreId | null = null,
```

**2.3 찾기**

<!-- find -->
```ts
  const move: Move = { id, from: from + 1, to: to + 1, at, other: order[to]!, ...(after !== undefined ? { after } : {}) };
  const last = feedback.moves.at(-1);
  if (last) {
```

**바꾸기**

<!-- replace -->
```ts
  const move: Move = { id, from: from + 1, to: to + 1, at, other: order[to]!, ...(after !== undefined ? { after } : {}), ...(list !== null ? { list } : {}) };
  const last = feedback.moves.at(-1);
  if (last && (last.list ?? null) === list) {
```

### 단계 3. `src/core/index.ts`

**3.1 찾기**

<!-- find -->
```ts
export { genresOf } from './taste.ts';
```

**바꾸기**

<!-- replace -->
```ts
export { genresOf, inGenre } from './taste.ts';
```

**3.2 찾기**

<!-- find -->
```ts
export type { GenreGroup, GroupCircle, GroupPoint } from './groups.ts';
```

**바꾸기**

<!-- replace -->
```ts
export type { GenreGroup, GroupCircle, GroupPoint } from './groups.ts';
export { CATEGORY_ENOUGH, CATEGORY_LEAST, CATEGORY_WANTED, countOfGenre, TOP_CATEGORIES, topCategories, withGenreSongs } from './category.ts';
export type { GenreSongs } from './category.ts';
```

**3.3 찾기**

<!-- find -->
```ts
    recommend: (taste, history, settings, feedback) => recommend(
      graph, tasteVector(taste.genres), pickTasteSongs(graph, songs, taste), cleanHistory(history, songs), settings, feedback),
```

**바꾸기**

<!-- replace -->
```ts
    recommend: (taste, history, settings, feedback, genre) => recommend(
      graph, tasteVector(taste.genres), pickTasteSongs(graph, songs, taste), cleanHistory(history, songs), settings, feedback, genre),
```

### 단계 4. `src/core/recommend.ts`

**4.1 찾기**

<!-- find -->
```ts
import { activePairs, feedbackParts, lossFactor, nudgeProfile, pairOf } from './feedback.ts';
```

**바꾸기**

<!-- replace -->
```ts
import { activePairs, feedbackParts, lossFactor, nudgeProfile, pairOf } from './feedback.ts';
import type { GenreId } from './genres.ts';
```

**4.2 찾기**

<!-- find -->
```ts
import type { TagVector } from './tags.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { TagVector } from './tags.ts';
import { inGenre } from './taste.ts';
```

**4.3 찾기**

<!-- find -->
```ts
 * feedback: the user's adjustments of earlier recommendations (live catalog docs 14).
```

**바꾸기**

<!-- replace -->
```ts
 * feedback: the user's adjustments of earlier recommendations (live catalog docs 14).
 * genre: recommends only songs of this genre; every score stays what it is without it.
```

**4.4 찾기**

<!-- find -->
```ts
  feedback: Feedback = NO_FEEDBACK,
```

**바꾸기**

<!-- replace -->
```ts
  feedback: Feedback = NO_FEEDBACK, genre: GenreId | null = null,
```

**4.5 찾기**

<!-- find -->
```ts
  const eligible = (b: number) => !influence.has(ids[b]!) && !fb.removed.has(ids[b]!) && combined[b]! > 0 && tree.has(ids[b]!);
```

**바꾸기**

<!-- replace -->
```ts
  const eligible = (b: number) => !influence.has(ids[b]!) && !fb.removed.has(ids[b]!) && combined[b]! > 0 && tree.has(ids[b]!)
    && (genre === null || inGenre(genre, graph.vectors[b]!));
```

**4.6 찾기**

<!-- find -->
```ts
  // The latest move keeps its two songs where the user put them, as long as nothing was listened to since.
```

**바꾸기**

<!-- replace -->
```ts
  // The latest move keeps its two songs where the user put them, as long as nothing was listened to since. Another list
  // (category) has other ranks: there only the order of the two counts.
```

**4.7 찾기**

<!-- find -->
```ts
  const pin = last && lastPair && last.after !== undefined && last.after === (history.at(-1) ?? null)
```

**바꾸기**

<!-- replace -->
```ts
  const pin = last && lastPair && last.after !== undefined && last.after === (history.at(-1) ?? null)
    && (last.list ?? null) === genre
```

### 단계 5. `src/core/taste.ts`

**5.1 찾기**

<!-- find -->
```ts
  return fits.filter(({ fit }) => fit >= GENRE_CUTOFF * fits[0]!.fit).map(({ id }) => id);
}

```

**바꾸기**

<!-- replace -->
```ts
  return fits.filter(({ fit }) => fit >= GENRE_CUTOFF * fits[0]!.fit).map(({ id }) => id);
}

/** A song that counts as one of the genre for the categories: the genre is among its own, and no stray tag (MIN_GENRE_FIT). */
export const inGenre = (id: GenreId, vector: TagVector) => genresOf(vector).includes(id) && genreFit(id, vector) >= MIN_GENRE_FIT;

```

### 단계 6. `src/core/types.ts`

**6.1 찾기**

<!-- find -->
```ts
 */
export interface Move { id: string; from: number; to: number; at: number; other: string; after?: string | null }
```

**바꾸기**

<!-- replace -->
```ts
 * `list` is the category (genre) whose five were shown; left out for '종합'. The order of the two songs counts in every
 * list, the exact ranks only in that one.
 */
export interface Move { id: string; from: number; to: number; at: number; other: string; after?: string | null; list?: GenreId }
```

**6.2 찾기**

<!-- find -->
```ts
  /** history is oldest first; the last entry is the latest listen. */
  recommend(taste: Taste, history: readonly string[], settings: Settings, feedback?: Feedback): Result;
```

**바꾸기**

<!-- replace -->
```ts
  /**
   * history is oldest first; the last entry is the latest listen.
   * genre: only songs of this genre are recommended ('추천 카테고리'). The scores and the tree are the same as without it.
   */
  recommend(taste: Taste, history: readonly string[], settings: Settings, feedback?: Feedback, genre?: GenreId | null): Result;
```

### 단계 7. `src/api/client.ts`

**7.1 찾기**

<!-- find -->
```ts
import type { CoListen, GenreId, Relation, Song, Taste } from '../core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { CoListen, GenreId, GenreSongs, Relation, Song, Taste } from '../core/index.ts';
```

**7.2 찾기**

<!-- find -->
```ts

function poolResponse(value: unknown): PoolResponse {
```

**바꾸기**

<!-- replace -->
```ts

function genreSongs(value: unknown): GenreSongs {
  if (!isObject(value) || !GENRES.some((g) => g.id === value.id) || !isList(value.songs, isSong) || !isList(value.edges, isEdge)
    || !isList(value.relations, isRelation) || !isObject(value.listenCounts) || !Object.values(value.listenCounts).every(isNumber)
    || !isList(value.without, isString)) throw bad();
  return {
    id: value.id as GenreId, songs: value.songs, edges: value.edges, relations: value.relations,
    listenCounts: value.listenCounts as Record<string, number>, without: value.without,
  };
}

function poolResponse(value: unknown): PoolResponse {
```

**7.3 찾기**

<!-- find -->
```ts
    missing: value.missing, pendingArtists: value.pendingArtists, degraded: value.degraded,
```

**바꾸기**

<!-- replace -->
```ts
    missing: value.missing, pendingArtists: value.pendingArtists, degraded: value.degraded,
    ...(value.genre !== undefined ? { genre: genreSongs(value.genre) } : {}),
```

### 단계 8. `src/api/types.ts`

**8.1 찾기**

<!-- find -->
```ts
import type { CoListen, GenreId, Relation, Song, Taste } from '../core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { CoListen, GenreId, GenreSongs, Relation, Song, Taste } from '../core/index.ts';
```

**8.2 찾기**

<!-- find -->
```ts
 */
export interface PoolRequest { taste: Taste; history: string[]; removed?: string[] }
```

**바꾸기**

<!-- replace -->
```ts
 * genre: the category chosen in the bar above the graph; left out for '종합'. It stays on this computer.
 */
export interface PoolRequest { taste: Taste; history: string[]; removed?: string[]; genre?: GenreId }
```

**8.3 찾기**

<!-- find -->
```ts
  /** An outside service had trouble, so only stored information was used. */
  degraded: boolean;
}
```

**바꾸기**

<!-- replace -->
```ts
  /** An outside service had trouble, so only stored information was used. */
  degraded: boolean;
  /** Only when the request named a genre: more songs of it (none when the pool has enough). Everything above is the same without it. */
  genre?: GenreSongs;
}
```

### 단계 9. `server/db.ts`

**9.1 찾기**

<!-- find -->
```ts
       WHERE sa.artist_id = ? AND s.meta_missing = 0 ORDER BY s.id`, artistId),
```

**바꾸기**

<!-- replace -->
```ts
       WHERE sa.artist_id = ? AND s.meta_missing = 0 ORDER BY s.id`, artistId),
    /** Songs with information whose main artist has the genre, most listened first. */
    songsOfGenre: (genre: GenreId, limit: number) => all<SongRow>(
      `SELECT s.* FROM songs s JOIN song_artists sa ON sa.song_id = s.id AND sa.position = 0 JOIN artists a ON a.id = sa.artist_id
       WHERE s.meta_missing = 0 AND s.tags IS NOT NULL AND a.genres LIKE ? ORDER BY COALESCE(s.listens, 0) DESC, s.id LIMIT ?`,
      `%"${genre}"%`, limit),
```

### 단계 10. `server/pool.ts`

**10.1 찾기**

<!-- find -->
```ts
import type { CoListen, Song } from '../src/core/index.ts';
import { GENRES, eraOf } from '../src/core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { CoListen, GenreId, GenreSongs, Song } from '../src/core/index.ts';
import { CATEGORY_WANTED, GENRES, eraOf, inGenre, vectorizeTags, withGenreSongs } from '../src/core/index.ts';
import { cosine, norm } from '../src/core/tags.ts';
```

**10.2 찾기**

<!-- find -->
```ts
const MIN_TASTE_WEIGHT = 0.2;
```

**바꾸기**

<!-- replace -->
```ts
const MIN_TASTE_WEIGHT = 0.2;
/** For a chosen genre: stored songs of it that are looked at, and how many of one artist may be added. */
const GENRE_LOOK = 400;
const GENRE_PER_ARTIST = 2;
const GENRE_ROUNDS = 5;
```

**10.3 찾기**

<!-- find -->
```ts
    for (const { id } of candidates) {
      if (!fit(id)) continue;
      put(id, { listened: false, limit: true });
```

**바꾸기**

<!-- replace -->
```ts
    /** Songs that are here only because the pool had room: the first to go when a chosen genre needs places. */
    const ordinary = new Set<string>();
    for (const { id } of candidates) {
      if (!fit(id)) continue;
      const before = selected.length;
      put(id, { listened: false, limit: true });
      if (selected.length > before) ordinary.add(id);
```

**10.4 찾기**

<!-- find -->
```ts
    const tagInput = new Map(finalIds.map((id) => {
      const stored = JSON.parse(info.get(id)!.tags!) as StoredTags;
      return [id, { tag: { recording: withAlbumTags(stored), artist: stored.artist }, artist: { artists: [{ artist_mbid: pooledCredits.get(id)![0]!.id }] } }] as const;
    }));
    const chosenTags = chooseTags(tagInput as never);

    // ---- Step 7. Lines
    const finalSet = new Set(finalIds);
    const stored = db.listsOf(finalIds);
    const lines = new Map<string, CoListen>();
    for (const [a, list] of [...stored].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      for (const { id: b, score } of list) {
        if (a === b || !finalSet.has(b)) continue;
        const [source, target] = a < b ? [a, b] : [b, a];
        const key = `${source} ${target}`;
        const known = lines.get(key);
        if (!known || score > known.score) lines.set(key, { source, target, score });
      }
    }
    const edges = [...lines.values()].sort((x, y) => (x.source + x.target < y.source + y.target ? -1 : 1));
    const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
    // Artist relations for the songs that co-listening says nothing about (design: Korean non-idol songs).
    const relations = buildRelations({
      ids: finalIds,
      credits: pooledCredits,
      performers: new Map(finalIds.map((id) => [id, parsePerformers(info.get(id)!.performers)])),
      similar: db.similarArtistRows([...new Set(finalIds.map((id) => pooledCredits.get(id)![0]!.id))]),
      connected,
    });

    const songs: Song[] = finalIds.map((id) => {
```

**바꾸기**

<!-- replace -->
```ts
    const tagInputOf = (id: string) => {
      const stored = JSON.parse(info.get(id)!.tags!) as StoredTags;
      return [id, { tag: { recording: withAlbumTags(stored), artist: stored.artist }, artist: { artists: [{ artist_mbid: pooledCredits.get(id)![0]!.id }] } }] as const;
    };
    const chosenTags = chooseTags(new Map(finalIds.map(tagInputOf)) as never);

    // ---- Step 7. Lines
    /** The co-listen lines among these songs, and the artist relations for the songs that have none. */
    const linesOf = (ids: readonly string[]) => {
      const inside = new Set(ids);
      const lines = new Map<string, CoListen>();
      for (const [a, list] of [...db.listsOf(ids)].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
        for (const { id: b, score } of list) {
          if (a === b || !inside.has(b)) continue;
          const [source, target] = a < b ? [a, b] : [b, a];
          const key = `${source} ${target}`;
          const known = lines.get(key);
          if (!known || score > known.score) lines.set(key, { source, target, score });
        }
      }
      const edges = [...lines.values()].sort((x, y) => (x.source + x.target < y.source + y.target ? -1 : 1));
      const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
      // Artist relations for the songs that co-listening says nothing about (design: Korean non-idol songs).
      const relations = buildRelations({
        ids,
        credits: pooledCredits,
        performers: new Map(ids.map((id) => [id, parsePerformers(info.get(id)!.performers)])),
        similar: db.similarArtistRows([...new Set(ids.map((id) => pooledCredits.get(id)![0]!.id))]),
        connected,
      });
      return { edges, connected, relations };
    };
    const { edges, connected, relations } = linesOf(finalIds);

    const songOf = (id: string, tags: ReadonlyMap<string, Song['tags']>, joined: ReadonlySet<string>): Song => {
```

**10.5 찾기**

<!-- find -->
```ts
        releaseDate: row.release_date, album: row.album ?? null, tagOnly: !connected.has(id), tags: chosenTags.get(id) ?? [],
```

**바꾸기**

<!-- replace -->
```ts
        releaseDate: row.release_date, album: row.album ?? null, tagOnly: !joined.has(id), tags: tags.get(id) ?? [],
```

**10.6 찾기**

<!-- find -->
```ts
    });
    const listenCounts = Object.fromEntries(finalIds.map((id) => {
```

**바꾸기**

<!-- replace -->
```ts
    };
    const countsOf = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => {
```

**10.7 찾기**

<!-- find -->
```ts

    if (songs.length === 0) throw new NoSongsError();
```

**바꾸기**

<!-- replace -->
```ts
    const songs: Song[] = finalIds.map((id) => songOf(id, chosenTags, connected));
    const listenCounts = countsOf(finalIds);

    if (songs.length === 0) throw new NoSongsError();

    // ---- Step 8. More songs of the chosen category, next to the pool: the pool itself is the same without a category
    /**
     * Only stored songs are added (the shipped ones alone are more than 70 per genre), so this asks the services for nothing
     * but missing information of the added songs. Closest first: songs of the lists above, then the stored songs whose tags
     * are most like the listened songs of the genre, weighed by how much they are listened to.
     */
    async function moreOf(genre: GenreId): Promise<GenreSongs> {
      const none: GenreSongs = { id: genre, songs: [], edges: [], relations: [], listenCounts: {}, without: [] };
      const heardAll = new Set(clean);
      const free = (id: string) => !heardAll.has(id) && !excluded.has(id);
      const vectors = vectorizeTags(songs);
      const mine = songs.filter((song) => inGenre(genre, vectors.get(song.id)!));
      const lacking = CATEGORY_WANTED - mine.filter((song) => free(song.id)).length;
      if (lacking <= 0) return none;

      const taste = new Map<string, number>();
      for (const song of mine) {
        const vector = vectors.get(song.id)!;
        if (heardAll.has(song.id)) for (const [tag, x] of vector) taste.set(tag, (taste.get(tag) ?? 0) + x / norm(vector));
      }
      const stored = db.songsOfGenre(genre, GENRE_LOOK).filter((row) => !inPool.has(row.id) && free(row.id) && recommendable(row));
      const like = (row: SongRow) => {
        if (taste.size === 0) return 1;
        const { recording, artist } = JSON.parse(row.tags!) as StoredTags;
        return cosine(taste, new Map([...artist, ...recording].filter((t) => t.count >= 1).map((t) => [t.tag, 1 + Math.log(t.count)])));
      };
      const ranked = stored.map((row) => ({ id: row.id, near: r.get(row.id) ?? 0, value: like(row) * Math.log(1 + (row.listens ?? 0)) }))
        .sort((a, b) => b.near - a.near || byValueThenId(a, b));
      for (const row of stored) rows.set(row.id, row);
      for (const [id, list] of db.songArtists(stored.map((row) => row.id))) credits.set(id, list);

      const added = new Map<string, number>();
      let next = 0;
      /** The next songs of the ranking, twice as many as needed: the tags of the whole pool decide in the end which of them count as the genre. */
      const take = async (): Promise<string[]> => {
        const tried: string[] = [];
        for (; next < ranked.length && tried.length < 2 * lacking; next++) {
          const { id } = ranked[next]!;
          const artist = artistKey(id);
          if (songKeys.has(sameSongKey(id)) || (added.get(artist) ?? 0) >= GENRE_PER_ARTIST || (perArtist.get(artist) ?? 0) + (added.get(artist) ?? 0) >= PER_ARTIST) continue;
          songKeys.add(sameSongKey(id));
          added.set(artist, (added.get(artist) ?? 0) + 1);
          tried.push(id);
        }
        await guard(catalog.loadSongs(tried, 'user', deadline), undefined);
        for (const [id, row] of db.getSongs(tried)) info.set(id, row);
        for (const [id, list] of db.songArtists(tried)) pooledCredits.set(id, list);
        return tried.filter((id) => usable(info.get(id)) && (pooledCredits.get(id)?.length ?? 0) > 0);
      };

      const ofGenre = new Set(mine.map((song) => song.id));
      const leave = [...finalIds].reverse().filter((id) => ordinary.has(id) && !ofGenre.has(id) && free(id));
      const room = POOL_SIZE - finalIds.length + leave.length;
      const compose = (ids: string[]): GenreSongs => {
        const without = leave.slice(0, Math.max(0, finalIds.length + ids.length - POOL_SIZE));
        const all = [...finalIds.filter((id) => !without.includes(id)), ...ids];
        const lines = linesOf(all);
        const tags = chooseTags(new Map([...finalIds, ...ids].map(tagInputOf)) as never) as Map<string, Song['tags']>;
        const isNew = new Set(ids);
        const touches = (line: { source: string; target: string }) => isNew.has(line.source) || isNew.has(line.target);
        return {
          id: genre, songs: ids.map((id) => songOf(id, tags, lines.connected)), edges: lines.edges.filter(touches),
          relations: lines.relations.filter(touches), listenCounts: countsOf(ids), without,
        };
      };
      // In a pool of another genre most of the first songs may not count: then the next ones are tried as well.
      let right: string[] = [];
      for (let round = 0; round < GENRE_ROUNDS && right.length < lacking && next < ranked.length; round++) {
        const attempt = compose([...right, ...await take()].slice(0, room));
        const mixed = vectorizeTags(withGenreSongs({ nodes: songs, edges, relations, listenCounts }, attempt).nodes);
        right = attempt.songs.filter((song) => inGenre(genre, mixed.get(song.id)!)).map((song) => song.id);
      }
      return right.length > 0 ? compose(right.slice(0, lacking)) : none;
    }
    const more = request.genre ? await moreOf(request.genre) : null;
```

**10.8 찾기**

<!-- find -->
```ts
    return { songs, edges, relations, listenCounts, missing: missingHeard, pendingArtists, degraded };
```

**바꾸기**

<!-- replace -->
```ts
    return { songs, edges, relations, listenCounts, missing: missingHeard, pendingArtists, degraded, ...(more ? { genre: more } : {}) };
```

### 단계 11. `server/routes.ts`

**11.1 찾기**

<!-- find -->
```ts
  onlyKeys(body, ['taste', 'history', 'removed'], '요청');
```

**바꾸기**

<!-- replace -->
```ts
  onlyKeys(body, ['taste', 'history', 'removed', 'genre'], '요청');
```

**11.2 찾기**

<!-- find -->
```ts
  if (removed === undefined) return { taste, history: history as string[] };
```

**바꾸기**

<!-- replace -->
```ts
  if (body.genre !== undefined && (typeof body.genre !== 'string' || !GENRE_IDS.has(body.genre))) throw bad('bad_genre', '알 수 없는 장르예요.');
  const chosen = body.genre !== undefined ? { genre: body.genre as GenreId } : {};
  if (removed === undefined) return { taste, history: history as string[], ...chosen };
```

**11.3 찾기**

<!-- find -->
```ts
  return unique.length > 0 ? { taste, history: history as string[], removed: unique } : { taste, history: history as string[] };
```

**바꾸기**

<!-- replace -->
```ts
  return { taste, history: history as string[], ...(unique.length > 0 ? { removed: unique } : {}), ...chosen };
```

### 단계 12. `src/ui/app.ts`

**12.1 찾기**

<!-- find -->
```ts
import { createRecommender, genreShares, hasFeedback, listenRecap, moveSong, removeSong, restoreSong } from '../core/index';
import { DEFAULT_SETTINGS, MAX_FEEDBACK, ME, NO_FEEDBACK, type Feedback, type Recommender, type Result, type Song } from '../core/types';
import { coverSrc, type KnownSong } from './art';
import { createFinalPick } from './carousel';
```

**바꾸기**

<!-- replace -->
```ts
import {
  CATEGORY_ENOUGH, CATEGORY_LEAST, countOfGenre, createRecommender, genreShares, hasFeedback, listenRecap, moveSong, removeSong, restoreSong, topCategories, withGenreSongs,
} from '../core/index';
import { DEFAULT_SETTINGS, MAX_FEEDBACK, ME, NO_FEEDBACK, type Feedback, type GenreId, type Recommender, type Result, type Song } from '../core/types';
import { coverSrc, type KnownSong } from './art';
import { createFinalPick } from './carousel';
import { CATEGORY_TEXTS, createCategoryBar } from './category';
```

**12.2 찾기**

<!-- find -->
```ts
import { reasonText, tasteOf, type Profile } from './profile';
```

**바꾸기**

<!-- replace -->
```ts
import { genreLabel, reasonText, tasteOf, type Profile } from './profile';
```

**12.3 찾기**

<!-- find -->
```ts
  let recommender: Recommender | null = null;
```

**바꾸기**

<!-- replace -->
```ts
  let recommender: Recommender | null = null;
  /** '추천 카테고리': the genre whose five songs are shown; null for 종합. Not saved. */
  let category: GenreId | null = null;
  /** The calculation over the latest pool with more songs of a genre, for the genres the server was asked about. */
  const views = new Map<GenreId, Recommender>();
  /** What the shown results are calculated with. 종합 always uses the pool as it came. */
  const engine = (): Recommender | null => (category && views.get(category)) || recommender;
```

**12.4 찾기**

<!-- find -->
```ts
  const legend = createLegend();
```

**바꾸기**

<!-- replace -->
```ts
  const legend = createLegend();
  const bar = createCategoryBar(chooseCategory);
```

**12.5 찾기**

<!-- find -->
```ts
    h('header', {}, h('div', { class: 'brand' }, createLogo(), h('h1', { title: 'Taste Understanding through Neural Engineering' }, 'TUNE')), search, menu.el),
```

**바꾸기**

<!-- replace -->
```ts
    h('header', {}, h('div', { class: 'brand' }, createLogo(), h('h1', { title: 'Taste Understanding through Neural Engineering' }, 'TUNE')), search, menu.el),
    bar.el,
```

**12.6 찾기**

<!-- find -->
```ts
  let owed = false;
```

**바꾸기**

<!-- replace -->
```ts
  let owed = false;
  /** The genre of the request that is on its way, and whether that request is only about more songs of the genre. */
  let askedGenre: GenreId | null = null;
  let lookingFor: GenreId | null = null;
```

**12.7 찾기**

<!-- find -->
```ts
    request = null;
```

**바꾸기**

<!-- replace -->
```ts
    request = null;
    lookingFor = null;
```

**12.8 찾기**

<!-- find -->
```ts
    try {
      const removed = feedback.removed.slice(-MAX_FEEDBACK);
      const pool = await api.pool({ taste: tasteOf(profile!), history: counted(), ...(removed.length > 0 ? { removed } : {}) }, mine.signal);
```

**바꾸기**

<!-- replace -->
```ts
    askedGenre = category;
    try {
      const removed = feedback.removed.slice(-MAX_FEEDBACK);
      const pool = await api.pool({
        taste: tasteOf(profile!), history: counted(), ...(removed.length > 0 ? { removed } : {}), ...(category ? { genre: category } : {}),
      }, mine.signal);
```

**12.9 찾기**

<!-- find -->
```ts

  /** Makes the pool the one that everything is calculated from. False when it cannot be used. */
```

**바꾸기**

<!-- replace -->
```ts

  const datasetOf = (pool: PoolResponse) => ({ nodes: pool.songs, edges: pool.edges, listenCounts: pool.listenCounts, relations: pool.relations });

  /** Makes the pool the one that everything is calculated from. False when it cannot be used. */
```

**12.10 찾기**

<!-- find -->
```ts
    try {
      next = createRecommender({ nodes: pool.songs, edges: pool.edges, listenCounts: pool.listenCounts, relations: pool.relations });
```

**바꾸기**

<!-- replace -->
```ts
    let view: Recommender | null;
    try {
      next = createRecommender(datasetOf(pool));
      view = genreView(pool);
```

**12.11 찾기**

<!-- find -->
```ts
    degraded = pool.degraded;
    return true;
```

**바꾸기**

<!-- replace -->
```ts
    degraded = pool.degraded;
    views.clear();
    keepView(pool, view ?? next);
    return true;
  }

  /** The calculation over a pool with the songs that came for its genre; null when none came. */
  const genreView = (pool: PoolResponse) => (pool.genre?.songs.length ? createRecommender(withGenreSongs(datasetOf(pool), pool.genre)) : null);

  /** From now on `view` answers for the genre of this pool, and all its songs are known by name (the pool may be a newer one than that of 종합). */
  function keepView(pool: PoolResponse, view: Recommender): void {
    if (!pool.genre) return;
    [...pool.songs, ...pool.genre.songs].forEach(remember);
    if (pool.genre.songs.length) heardSongs = new Map([...heardSongs, ...pool.genre.songs.map((s) => [s.id, s] as const)]);
    views.set(pool.genre.id, view);
```

**12.12 찾기**

<!-- find -->
```ts
    panel.busy(owed);
```

**바꾸기**

<!-- replace -->
```ts
    panel.busy(owed || lookingFor !== null);
```

**12.13 찾기**

<!-- find -->
```ts
    const { songs } = recommender!;
    const { kept, gone } = settle((id) => !songs.has(id));
```

**바꾸기**

<!-- replace -->
```ts
    const { kept, gone } = settle((id) => !recommender!.songs.has(id) && !engine()!.songs.has(id));
```

**12.14 찾기**

<!-- find -->
```ts
  const titles = (ids: string[]) => ids.map((id) => song(id).title);
```

**바꾸기**

<!-- replace -->
```ts
  const titles = (ids: string[]) => ids.map((id) => song(id).title);

  // ---- 추천 카테고리 (docs/impl/v2/1-category-recs.md) -------------------------

  /** Everything follows the choice at once: the five, the red songs and lines, the reasons, the cards and the play bar. */
  function chooseCategory(next: GenreId | null): void {
    if (!profile || !recommender || next === category) return;
    category = next;
    resetView();
    problem.close();
    recalculate();
    render('adjust', true);
    bar.reveal(category);
    announce(`${CATEGORY_TEXTS.shown(next && genreLabel(next))} ${summary()}`);
    askGenre();
  }

  /**
   * Asks for more songs of the chosen genre when fewer than `least` are left to recommend: at the choice when the present pool has few,
   * and later only when there are not even five any more. What was asked for another genre stops.
   */
  function askGenre(least = category && views.has(category) ? CATEGORY_LEAST : CATEGORY_ENOUGH): void {
    if (lookingFor) {
      cancelPool();
      working.end();
      showPending();
    }
    if (!profile || !recommender || opening) return;
    // A new pool is owed anyway. It brings the genre along: a request that does not know it yet is replaced, the quiet time goes on.
    if (owed) {
      if (request && category && askedGenre !== category) void refresh(true);
      return;
    }
    if (category && countOfGenre(engine()!.songs, category, new Set([...basis(), ...feedback.removed])) < least) void lookForGenre(category);
  }

  /** The answer brings a whole pool too, but only the genre takes it: 종합 stays as it was. */
  async function lookForGenre(genre: GenreId): Promise<void> {
    const answer = requestPool();
    lookingFor = genre;
    showPending();
    working.begin(CATEGORY_TEXTS.looking(genreLabel(genre)));
    const out = await answer;
    if (out.kind === 'stale') return;
    lookingFor = null;
    working.end();
    showPending();
    try {
      if (out.kind === 'ok') keepView(out.pool, genreView(out.pool) ?? recommender!);
    } catch {
      out.kind = 'failed';
    }
    if (out.kind !== 'ok') return showProblem(CATEGORY_TEXTS.failed(genreLabel(genre)), () => askGenre());
    recalculate();
    render('adjust', true);
    announce(summary());
  }
```

**12.15 찾기**

<!-- find -->
```ts
        if (owed) void refresh('zoom');
```

**바꾸기**

<!-- replace -->
```ts
        if (owed) void refresh('zoom');
        else {
          working.end();
          showPending();
          askGenre();
        }
```

**12.16 찾기**

<!-- find -->
```ts
    app.hidden = false;
```

**바꾸기**

<!-- replace -->
```ts
    app.hidden = false;
    category = null;
```

**12.17 찾기**

<!-- find -->
```ts
    recommender = null;
```

**바꾸기**

<!-- replace -->
```ts
    recommender = null;
    category = null;
    views.clear();
```

**12.18 찾기**

<!-- find -->
```ts
    const next = moveSong(feedback, order, id, step, Date.now(), basis().at(-1) ?? null);
```

**바꾸기**

<!-- replace -->
```ts
    const next = moveSong(feedback, order, id, step, Date.now(), basis().at(-1) ?? null, category);
```

**12.19 찾기**

<!-- find -->
```ts
    if (!profile || !recommender) return;
    results = { new: recommender.recommend(profile, basis(), settings, feedback), old: compare ? recommender.recommendOld(basis(), feedback) : null };
```

**바꾸기**

<!-- replace -->
```ts
    const from = engine();
    if (!profile || !recommender || !from) return;
    results = { new: from.recommend(profile, basis(), settings, feedback, ...(category ? [category] : [])), old: compare ? recommender.recommendOld(basis(), feedback) : null };
    // Counted like the genres of the recap. Songs that still wait for their pool count when it has come, like everywhere else.
    bar.update(topCategories(listenRecap(basis(), heardSongs).genres.map((g) => g.key as GenreId), profile.genres, category), category);
```

**12.20 찾기**

<!-- find -->
```ts
    panel.update({ page, profile, history: basis(), compare, formula, results, selected, settings, degraded });
    tree.select(selected);
    finalPick.update(results.new.recommendations.map((r) => recommender?.songs.get(r.id)).filter((s): s is NonNullable<typeof s> => !!s));
```

**바꾸기**

<!-- replace -->
```ts
    panel.update({ page, profile, history: basis(), compare, formula, results, selected, settings, degraded, category: category && genreLabel(category) });
    tree.select(selected);
    finalPick.update(results.new.recommendations.map((r) => engine()?.songs.get(r.id)).filter((s): s is NonNullable<typeof s> => !!s));
```

**12.21 찾기**

<!-- find -->
```ts
    tree.setGroups(groupsOn && lastScene && recommender ? groupsOfScene(lastScene, recommender.songs) : []);
```

**바꾸기**

<!-- replace -->
```ts
    const from = engine();
    tree.setGroups(groupsOn && lastScene && from ? groupsOfScene(lastScene, from.songs) : []);
```

**12.22 찾기**

<!-- find -->
```ts
    return recs.length ? `추천 ${recs.length}곡: ${recs.map((r) => `${r.rank}위 ${song(r.id).title}`).join(', ')}` : '추천할 곡이 없어요.';
```

**바꾸기**

<!-- replace -->
```ts
    return recs.length ? `${category ? `${genreLabel(category)} ` : ''}추천 ${recs.length}곡: ${recs.map((r) => `${r.rank}위 ${song(r.id).title}`).join(', ')}` : '추천할 곡이 없어요.';
```

**12.23 찾기**

<!-- find -->
```ts
    const next = removeSong(feedback, id);
    if (next === feedback) return;
    adjust(next);
    panel.focusTool(id, 'remove', order.indexOf(id));
    offerUndo(TEXTS.removed(song(id).title), () => {
      adjust(restoreSong(feedback, id));
```

**바꾸기**

<!-- replace -->
```ts
    const next = removeSong(feedback, id);
    if (next === feedback) return;
    const [from, before] = [recommender, new Map(views)];
    adjust(next);
    panel.focusTool(id, 'remove', order.indexOf(id));
    // Several songs taken out of one genre: the server has more of it.
    askGenre(CATEGORY_LEAST);
    offerUndo(TEXTS.removed(song(id).title), () => {
      // Songs of a genre that were asked for meanwhile came without this one: what was there before has it.
      if (recommender === from) {
        for (const [genre, view] of views) {
          if (view.songs.has(id)) continue;
          const earlier = before.get(genre);
          if (earlier?.songs.has(id)) views.set(genre, earlier);
          else views.delete(genre);
        }
      }
      adjust(restoreSong(feedback, id));
      askGenre();
```

### 단계 13. `src/ui/category.css` (새 파일)

전체 내용:

<!-- new -->
```css
/* '추천 카테고리' (category.ts): one row directly below the header, over the graph and the panel. */
.categories { display: flex; flex: none; align-items: center; gap: 8px; height: 48px; padding: 0 24px; border-bottom: 1px solid var(--hair); }
.category { flex: none; min-height: 32px; padding: 0 14px; background: var(--fill); border-radius: 16px; white-space: nowrap; }
.category:hover { background: var(--fill-hover); }
.category[aria-pressed="true"] { color: #fff; background: var(--ink); font-weight: 600; }

/* Below the search field; the row scrolls sideways when the names do not fit. */
@media (max-width: 899px) {
  .categories { height: 56px; padding: 0 16px; overflow-x: auto; scroll-padding: 0 16px; overscroll-behavior-x: contain; scrollbar-width: none; }
  .categories::-webkit-scrollbar { display: none; }
  .category { min-height: 40px; border-radius: 20px; }
}
```

### 단계 14. `src/ui/category.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
/** '추천 카테고리': the row below the header that decides whose five songs are shown: 종합, or one of the three most listened genres. */
import './category.css';
import type { GenreId } from '../core/types';
import { h } from './dom';
import { genreLabel } from './profile';

export const CATEGORY_TEXTS = {
  group: '추천 카테고리',
  all: '종합',
  /** What a screen reader hears after a choice; the five songs follow. */
  shown: (label: string | null) => `${label ?? '종합'} 추천을 보여줘요.`,
  /** The message above the graph while more songs of a genre are looked for. */
  looking: (label: string) => `${label} 노래를 더 찾고 있어요`,
  failed: (label: string) => `${label} 노래를 더 불러오지 못했어요. 지금 있는 노래로 추천했어요.`,
};

/** `onChoose` gets null for 종합. */
export function createCategoryBar(onChoose: (genre: GenreId | null) => void) {
  const el = h('div', { class: 'categories', role: 'group', 'aria-label': CATEGORY_TEXTS.group });
  /** One button per genre, made once: the focus stays on a genre when the order changes. */
  const buttons = new Map<GenreId | null, HTMLButtonElement>();
  const buttonOf = (genre: GenreId | null) => {
    let button = buttons.get(genre);
    if (!button) {
      button = h('button', { type: 'button', class: 'category', 'data-genre': genre ?? 'all' }, genre === null ? CATEGORY_TEXTS.all : genreLabel(genre));
      button.addEventListener('click', () => onChoose(genre));
      buttons.set(genre, button);
    }
    return button;
  };
  let drawn = '';

  return {
    el,
    /** genres: the bar after 종합, most listened first. chosen: null for 종합. */
    update(genres: readonly GenreId[], chosen: GenreId | null): void {
      const items: (GenreId | null)[] = [null, ...genres];
      const order = items.join();
      if (order !== drawn) {
        const focused = document.activeElement;
        el.replaceChildren(...items.map(buttonOf));
        // Moving a button drops its focus; one that left the bar gives it to the chosen one.
        if (focused instanceof HTMLElement && focused.classList.contains('category')) (el.contains(focused) ? focused : buttonOf(chosen)).focus();
        drawn = order;
      }
      for (const genre of items) buttonOf(genre).setAttribute('aria-pressed', String(genre === chosen));
    },
    /** On a phone the row scrolls sideways: brings the chosen button into it. */
    reveal(chosen: GenreId | null): void {
      buttonOf(chosen).scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    },
  };
}
```

### 단계 15. `src/ui/panel.ts`

**15.1 찾기**

<!-- find -->
```ts
  degraded: boolean;
```

**바꾸기**

<!-- replace -->
```ts
  degraded: boolean;
  /** Name of the chosen category (category.ts); null or left out for 종합. */
  category?: string | null;
```

**15.2 찾기**

<!-- find -->
```ts
    const { page, compare, formula, results, history } = view;
```

**바꾸기**

<!-- replace -->
```ts
    const { page, compare, formula, results, history } = view;
    const category = view.category ?? null;
    const listName = category ? `${category} 추천 5곡` : '추천 5곡';
```

**15.3 찾기**

<!-- find -->
```ts
    listTitle.textContent = compare ? '공식 비교' : '추천 5곡';
    closeCompare.hidden = comparison.hidden = !compare;
    openCompare.hidden = list.hidden = balanceButton.hidden = compare;
```

**바꾸기**

<!-- replace -->
```ts
    listTitle.textContent = compare ? '공식 비교' : listName;
    closeCompare.hidden = comparison.hidden = !compare;
    list.hidden = balanceButton.hidden = compare;
    // The old formula knows no categories: it is compared with 종합 only.
    openCompare.hidden = compare || category !== null;
```

**15.4 찾기**

<!-- find -->
```ts
    shortage.textContent = recs.length ? `조건에 맞는 곡이 ${recs.length}곡뿐이에요.` : '추천할 곡을 찾지 못했어요. 취향을 다시 고르거나 다른 노래를 들어 보세요.';
```

**바꾸기**

<!-- replace -->
```ts
    shortage.textContent = category
      ? recs.length ? `추천할 수 있는 ${category} 노래가 ${recs.length}곡뿐이에요.` : `추천할 수 있는 ${category} 노래가 없어요. 다른 카테고리를 고르거나 노래를 더 들어 보세요.`
      : recs.length ? `조건에 맞는 곡이 ${recs.length}곡뿐이에요.` : '추천할 곡을 찾지 못했어요. 취향을 다시 고르거나 다른 노래를 들어 보세요.';
```

**15.5 찾기**

<!-- find -->
```ts
      backToList.textContent = compare ? '공식 비교' : '추천 5곡';
      songRank.textContent = formula === 'new' ? `추천 ${rec.rank}위` : `옛 공식 ${rec.rank}위`;
```

**바꾸기**

<!-- replace -->
```ts
      backToList.textContent = compare ? '공식 비교' : listName;
      songRank.textContent = formula === 'new' ? `${category ? `${category} ` : ''}추천 ${rec.rank}위` : `옛 공식 ${rec.rank}위`;
```

### 단계 16. `src/ui/storage.ts`

**16.1 찾기**

<!-- find -->
```ts
import { DEFAULT_SETTINGS, MAX_FEEDBACK, MAX_HISTORY, SETTING_RANGES, type Feedback, type Move, type Settings } from '../core/types';
```

**바꾸기**

<!-- replace -->
```ts
import { DEFAULT_SETTINGS, GENRES, MAX_FEEDBACK, MAX_HISTORY, SETTING_RANGES, type Feedback, type Move, type Settings } from '../core/types';
```

**16.2 찾기**

<!-- find -->
```ts
    .map(({ id, from, to, at, other, after }) => ({ id, from, to, at, other, ...(after === null || isId(after) ? { after } : {}) }))
```

**바꾸기**

<!-- replace -->
```ts
    .map(({ id, from, to, at, other, after, list }) => ({
      id, from, to, at, other, ...(after === null || isId(after) ? { after } : {}), ...(GENRES.some((g) => g.id === list) ? { list } : {}),
    }))
```

### 단계 17. `test/core-category.test.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
/** '추천 카테고리': which genres are in the bar, and five songs of one genre with the same scores as without it. */
import { describe, expect, it } from 'vitest';
import { countOfGenre, createRecommender, inGenre, moveSong, NO_FEEDBACK, topCategories, vectorizeTags, withGenreSongs } from '../src/core/index';
import { DEFAULT_SETTINGS, type Dataset, type Feedback, type GenreId, type Song, type Taste } from '../src/core/types';

const song = (id: string, tags: Record<string, number>): Song => ({
  id, title: id, artist: `a-${id}`, region: 'OTHER', releaseDate: null, tagOnly: false, artists: [{ id: `a-${id}`, name: `a-${id}` }],
  tags: Object.entries(tags).map(([name, count]) => ({ name, count })),
});
/** Eight rock songs and seven jazz songs, each tied to the next; r0 is tied to j0. */
const rock = Array.from({ length: 8 }, (_, i) => song(`r${i}`, { rock: 5, 'classic rock': 3 }));
const jazz = Array.from({ length: 7 }, (_, i) => song(`j${i}`, { jazz: 5, bebop: 3 }));
const chain = (list: Song[]) => list.slice(1).map((s, i) => ({ source: list[i]!.id, target: s.id, score: 20 - i }));
const data: Dataset = { nodes: [...rock, ...jazz], edges: [...chain(rock), ...chain(jazz), { source: 'j0', target: 'r0', score: 3 }] };
const taste: Taste = { genres: { rock: 1 }, artists: {}, eras: [] };
const recommender = createRecommender(data);
const five = (genre: GenreId | null, history: string[] = ['r0'], feedback: Feedback = NO_FEEDBACK) =>
  recommender.recommend(taste, history, DEFAULT_SETTINGS, feedback, genre).recommendations;
const ids = (list: { id: string }[]) => list.map((r) => r.id);

describe('the genres of the bar', () => {
  it('are the three most listened ones, in that order', () => {
    expect(topCategories(['jazz', 'kpop', 'rock', 'pop'], { metal: 2 })).toEqual(['jazz', 'kpop', 'rock']);
  });

  it('are filled with the sign-up genres, stronger first, then in the order of GENRES, without a repeat', () => {
    expect(topCategories(['jazz'], { rock: 1, pop: 1, metal: 2, jazz: 2 })).toEqual(['jazz', 'metal', 'pop']);
    expect(topCategories([], { reggae: 1, kpop: 1 })).toEqual(['kpop', 'reggae']);
    expect(topCategories(['ballad'], {})).toEqual(['ballad']);
  });

  it('keep the chosen one in the last place when it is no longer among them', () => {
    expect(topCategories(['jazz', 'kpop', 'rock'], {}, 'metal')).toEqual(['jazz', 'kpop', 'metal']);
    expect(topCategories(['jazz', 'kpop', 'rock'], {}, 'kpop')).toEqual(['jazz', 'kpop', 'rock']);
    expect(topCategories(['jazz'], {}, 'metal')).toEqual(['jazz', 'metal']);
  });
});

describe('five songs of a genre', () => {
  it('without a genre nothing changes', () => {
    expect(recommender.recommend(taste, ['r0'], DEFAULT_SETTINGS, NO_FEEDBACK, null)).toEqual(recommender.recommend(taste, ['r0'], DEFAULT_SETTINGS));
  });

  it('are songs of that genre that were not listened to, ranked by the same scores in the same tree', () => {
    const all = recommender.recommend(taste, ['r0', 'j1'], DEFAULT_SETTINGS);
    const only = recommender.recommend(taste, ['r0', 'j1'], DEFAULT_SETTINGS, NO_FEEDBACK, 'jazz');
    expect(only.recommendations).toHaveLength(5);
    expect(only.recommendations.every((r) => r.id.startsWith('j') && r.id !== 'j1')).toBe(true);
    expect(only.recommendations.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(only.tree).toEqual(all.tree);
    expect(only.tasteWeight).toBe(all.tasteWeight);
    for (const rec of only.recommendations) {
      const same = all.recommendations.find((r) => r.id === rec.id);
      if (same) expect(rec.breakdown!.combined).toEqual(same.breakdown!.combined);
    }
  });

  it('are fewer when there are not enough, and none for a genre nobody has', () => {
    expect(five('jazz', ['j0', 'j1', 'j2', 'j3'])).toHaveLength(3);
    expect(five('metal')).toEqual([]);
  });

  it('leave out what was removed in any list', () => {
    const first = five('jazz')[0]!.id;
    expect(ids(five('jazz', ['r0'], { removed: [first], moves: [] }))).not.toContain(first);
  });

  it('a stray tag is not enough to count as the genre', () => {
    const vectors = vectorizeTags([song('x', { rock: 9, pop: 9, soul: 9, jazz: 1, a: 9, b: 9, c: 9 }), song('y', { jazz: 5 })]);
    expect(inGenre('jazz', vectors.get('x')!)).toBe(false);
    expect(inGenre('jazz', vectors.get('y')!)).toBe(true);
    expect(countOfGenre(recommender.songs, 'jazz', new Set(['j0', 'r1']))).toBe(6);
  });
});

describe('moves are shared by the lists', () => {
  const lift = (genre: GenreId | null) => {
    const before = ids(five(genre));
    const fb = moveSong(NO_FEEDBACK, before, before[4]!, -1, 1, 'r0', genre);
    return { before, fb };
  };

  it('the ranks given by a move count in the list where it was made', () => {
    const { before, fb } = lift('jazz');
    expect(fb.moves[0]).toMatchObject({ list: 'jazz', from: 5, to: 4 });
    expect(ids(five('jazz', ['r0'], fb)).slice(3)).toEqual([before[4], before[3]]);
  });

  it('in another list only the order of the two songs counts, not the ranks', () => {
    const before = ids(five('jazz'));
    const fb: Feedback = { removed: [], moves: [{ id: before[1]!, from: 4, to: 3, at: 1, other: before[0]!, after: 'r0' }] };
    // A move from rank 4 to 3 in 종합: here the two are the best, so they stay at the top, in the new order.
    expect(ids(five('jazz', ['r0'], fb)).slice(0, 2)).toEqual([before[1], before[0]]);
    // The same move made in this list would have put them at 3 and 4.
    const here = { ...fb, moves: [{ ...fb.moves[0]!, list: 'jazz' as const }] };
    expect(ids(five('jazz', ['r0'], here)).slice(2, 4)).toEqual([before[1], before[0]]);
  });

  it('the opposite press takes a move back only in the same list', () => {
    const up = moveSong(NO_FEEDBACK, ['a', 'b'], 'b', -1, 1, null, 'jazz');
    expect(moveSong(up, ['b', 'a'], 'b', 1, 2, null, 'jazz')).toEqual(NO_FEEDBACK);
    expect(moveSong(up, ['b', 'a'], 'b', 1, 2, null).moves).toHaveLength(2);
    expect(moveSong(NO_FEEDBACK, ['a', 'b'], 'b', -1, 1, null).moves[0]).not.toHaveProperty('list');
  });
});

describe('a pool with more songs of a genre', () => {
  it('adds them with their lines, leaves out the ones named, and does not change the pool', () => {
    const copy = structuredClone(data);
    const extra = song('j9', { jazz: 4 });
    const more = {
      songs: [extra], edges: [{ source: 'j0', target: 'j9', score: 7 }, { source: 'j9', target: 'r7', score: 1 }],
      relations: [{ source: 'j1', target: 'j9', kind: 'similar' as const, strength: 1 }], listenCounts: { j9: 12 }, without: ['r7'],
    };
    const mixed = withGenreSongs(data, more);
    expect(data).toEqual(copy);
    expect(mixed.nodes.map((s) => s.id)).toEqual([...data.nodes.map((s) => s.id).filter((id) => id !== 'r7'), 'j9']);
    expect(mixed.edges.some((e) => e.source === 'r7' || e.target === 'r7')).toBe(false);
    expect(mixed.edges).toContainEqual({ source: 'j0', target: 'j9', score: 7 });
    expect(mixed.relations).toHaveLength(1);
    expect(mixed.listenCounts).toMatchObject({ j9: 12 });
    expect(createRecommender(mixed).recommend(taste, ['j0', 'j1', 'j2', 'j3'], DEFAULT_SETTINGS, NO_FEEDBACK, 'jazz').recommendations.map((r) => r.id)).toContain('j9');
  });
});
```

### 단계 18. `test/server-category.test.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { POOL_SIZE } from '../server/config.ts';
import { createPoolService } from '../server/pool.ts';
import { parsePoolRequest } from '../server/routes.ts';
import type { PoolRequest, PoolResponse } from '../src/api/types.ts';
import { CATEGORY_WANTED, inGenre, vectorizeTags, withGenreSongs } from '../src/core/index.ts';
import { addSong, aid, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

const taste = { genres: {}, artists: {}, eras: [] };
const tags = (tag: string) => ({ tags: [{ tag, count: 5, genre_mbid: 'g' }], artistTags: [{ tag, count: 5, genre_mbid: 'g' }] });
const run = (t: Setup, req: PoolRequest) => t.clock.until(createPoolService(t.catalog).build(req, new AbortController().signal));
const dataset = (pool: PoolResponse) => ({ nodes: pool.songs, edges: pool.edges, relations: pool.relations, listenCounts: pool.listenCounts });

/** Song 1 (jazz) has `rock` rock songs as neighbours; `stored` more jazz songs are in the store, tied to nothing. */
async function world(rock = 20, stored = 30) {
  const t = setup();
  addSong(t.world, 1, 1, { ...tags('jazz'), listens: 100 });
  for (let n = 2; n < 2 + rock; n++) addSong(t.world, n, n, tags('rock'));
  t.world.similar.set(sid(1), Array.from({ length: rock }, (_, i) => ({ id: sid(2 + i), score: 200 - i })));
  for (let n = 500; n < 500 + stored; n++) addSong(t.world, n, n, tags('jazz'));
  await t.clock.until(t.catalog.loadSongs(Array.from({ length: stored }, (_, i) => sid(500 + i)), 'user'));
  await t.clock.until(t.catalog.loadListens(Array.from({ length: stored }, (_, i) => sid(500 + i)), 'user'));
  return t;
}

describe('a pool for a chosen category', () => {
  it('is the same pool as without one, and brings songs of the genre next to it', async () => {
    const t = await world();
    const plain = await run(t, { taste, history: [sid(1)] });
    expect(plain).not.toHaveProperty('genre');
    const { genre, ...rest } = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(rest).toEqual(plain);
    expect(genre!.id).toBe('jazz');
    expect(genre!.songs).toHaveLength(CATEGORY_WANTED);
    // The most listened stored ones first: nothing else tells them apart here.
    expect(genre!.songs[0]!.id).toBe(sid(529));
    const mixed = withGenreSongs(dataset(plain), genre!);
    const vectors = vectorizeTags(mixed.nodes);
    expect(genre!.songs.every((s) => inGenre('jazz', vectors.get(s.id)!))).toBe(true);
    expect(Object.keys(genre!.listenCounts).sort()).toEqual(genre!.songs.map((s) => s.id).sort());
  });

  it('adds nothing when the pool has enough of the genre, and only what is missing otherwise', async () => {
    const t = await world(20);
    expect((await run(t, { taste, history: [sid(1)], genre: 'rock' })).genre).toEqual({
      id: 'rock', songs: [], edges: [], relations: [], listenCounts: {}, without: [],
    });
    const few = await world(4);
    addSong(few.world, 900, 900, tags('rock'));
    await few.clock.until(few.catalog.loadSongs([sid(900)], 'user'));
    expect((await run(few, { taste, history: [sid(1)], genre: 'rock' })).genre!.songs.map((s) => s.id)).toEqual([sid(900)]);
  });

  it('never brings a listened or removed song, and at most two of one artist', async () => {
    const t = await world();
    for (let n = 600; n < 606; n++) addSong(t.world, n, 77, { ...tags('jazz'), listens: 90_000 + n });
    await t.clock.until(t.catalog.loadSongs(Array.from({ length: 6 }, (_, i) => sid(600 + i)), 'user'));
    await t.clock.until(t.catalog.loadListens(Array.from({ length: 6 }, (_, i) => sid(600 + i)), 'user'));
    const { genre } = await run(t, { taste, history: [sid(529), sid(1)], removed: [sid(528)], genre: 'jazz' });
    const got = genre!.songs.map((s) => s.id);
    expect(got).not.toContain(sid(529));
    expect(got).not.toContain(sid(528));
    expect(genre!.songs.filter((s) => s.artists[0]!.id === aid(77))).toHaveLength(2);
  });

  it('keeps the graph at 150 songs: ordinary songs of other genres make room, never listened ones or neighbours', async () => {
    const t = await world(180);
    const pool = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(pool.songs).toHaveLength(POOL_SIZE);
    const { songs, without } = pool.genre!;
    expect(without).toHaveLength(songs.length);
    expect(without).not.toContain(sid(1));
    // The nearest neighbours stay; the last songs of the pool go.
    expect(without).toEqual(pool.songs.slice(-songs.length).map((s) => s.id).reverse());
    expect(withGenreSongs(dataset(pool), pool.genre!).nodes).toHaveLength(POOL_SIZE);
  });

  it('sends the lines between the added songs and the pool', async () => {
    const t = await world(3);
    t.world.similar.set(sid(529), [{ id: sid(1), score: 40 }, { id: sid(528), score: 30 }, { id: sid(700), score: 9 }]);
    await t.clock.until(t.catalog.similar(sid(529), 'user'));
    const { genre } = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(genre!.edges).toEqual([{ source: sid(1), target: sid(529), score: 40 }, { source: sid(528), target: sid(529), score: 30 }]);
    expect(genre!.songs.find((s) => s.id === sid(529))!.tagOnly).toBe(false);
  });

  it('goes on with the next stored songs when the first ones do not count as the genre in this pool', async () => {
    const t = await world(20, 0);
    // The best known ones have the genre by their artist, but the song itself is something else.
    const rock = { tags: [{ tag: 'rock', count: 90, genre_mbid: 'g' }], artistTags: [{ tag: 'rock', count: 90, genre_mbid: 'g' }, { tag: 'jazz', count: 1, genre_mbid: 'g' }] };
    for (let n = 500; n < 530; n++) addSong(t.world, n, n, { ...rock, listens: 90_000 + n });
    for (let n = 530; n < 550; n++) addSong(t.world, n, n, { ...tags('jazz'), listens: n });
    const ids = Array.from({ length: 50 }, (_, i) => sid(500 + i));
    await t.clock.until(t.catalog.loadSongs(ids, 'user'));
    await t.clock.until(t.catalog.loadListens(ids, 'user'));
    const { genre } = await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(genre!.songs).toHaveLength(CATEGORY_WANTED);
  });

  it('asks the services for nothing more when the songs are stored', async () => {
    const t = await world();
    // Each pool fetches a few more lists of its best songs; after some pools all of them are stored.
    for (let i = 0; i < 6; i++) await run(t, { taste, history: [sid(1)] });
    const before = t.calls.length;
    await run(t, { taste, history: [sid(1)], genre: 'jazz' });
    expect(t.calls.length).toBe(before);
  });
});

describe('the genre of a pool request', () => {
  const body = { taste, history: [] };
  it('is one of the 12, or left out', () => {
    expect(parsePoolRequest({ ...body, genre: 'jazz' })).toEqual({ ...body, genre: 'jazz' });
    expect(parsePoolRequest(body)).toEqual(body);
    expect(parsePoolRequest({ ...body, genre: 'jazz', removed: [sid(1)] })).toEqual({ ...body, genre: 'jazz', removed: [sid(1)] });
    for (const genre of ['klassik', '', null, 3, ['jazz'], '%']) expect(() => parsePoolRequest({ ...body, genre })).toThrow('알 수 없는 장르예요.');
  });
});
```

### 단계 19. `test/ui-category.test.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// @vitest-environment jsdom
/** The bar '추천 카테고리': one choice changes the five, the graph, the cards and the play bar; the real calculation runs here. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import type { PoolRequest, PoolResponse } from '../src/api/types';
import type { GenreSongs } from '../src/core/index';
import type { Song } from '../src/core/types';
import { PRESS_QUIET_MS, TEXTS, WORKING_DELAY_MS } from '../src/ui/app';
import { CATEGORY_TEXTS } from '../src/ui/category';
import { cleanFeedback, STORAGE_KEY } from '../src/ui/storage';
import { $, all, artistId, byText, card, fakeApi, type FakeApi, flush, looks, offline, press, save, settle, songId, start, wait } from './ui-stub';

const song = (n: number, tag: string, title = `${tag} ${n}`): Song => ({
  id: songId(n), title, artist: `가수 ${n}`, region: 'OTHER', releaseDate: null, tagOnly: false, artists: [{ id: artistId(n), name: `가수 ${n}` }],
  tags: [{ name: tag, count: 5 }],
});
const range = (from: number, count: number, tag: string) => Array.from({ length: count }, (_, i) => song(from + i, tag));
/** 14 rock songs and 12 K-pop songs, 2 of jazz; the server has 12 more of jazz. */
const ROCK = range(100, 14, 'rock');
const KPOP = range(200, 12, 'k-pop');
const JAZZ = range(300, 2, 'jazz');
const MORE = range(400, 12, 'jazz');
const chain = (songs: Song[]) => songs.slice(1).map((s, i) => ({ source: songs[i]!.id, target: s.id, score: 30 - i }));
const counts = (songs: Song[]) => Object.fromEntries(songs.map((s) => [s.id, 100]));
const more = (): GenreSongs => ({
  id: 'jazz', songs: MORE, edges: [{ source: JAZZ[0]!.id, target: MORE[0]!.id, score: 9 }, ...chain(MORE)], relations: [], listenCounts: counts(MORE), without: [ROCK[13]!.id],
});
function pool(request: PoolRequest): PoolResponse {
  const songs = [...ROCK, ...KPOP, ...JAZZ, ...MORE.filter((s) => request.history.includes(s.id))];
  return {
    songs, edges: [...chain(ROCK), ...chain(KPOP), ...chain(JAZZ), { source: ROCK[0]!.id, target: KPOP[0]!.id, score: 3 }, { source: ROCK[0]!.id, target: JAZZ[0]!.id, score: 3 }],
    listenCounts: counts(songs), missing: [], pendingArtists: [], degraded: false,
    ...(request.genre ? { genre: request.genre === 'jazz' ? more() : { id: request.genre, songs: [], edges: [], relations: [], listenCounts: {}, without: [] } } : {}),
  };
}
const HISTORY = [ROCK[0]!.id, KPOP[0]!.id, ROCK[1]!.id, JAZZ[1]!.id, KPOP[1]!.id, ROCK[2]!.id];
const PROFILE = { name: '지원', birthYear: null, genres: { metal: 1 }, artists: {}, artistNames: {}, eras: [], platform: 'youtube' };

async function open(history = HISTORY, api: FakeApi = fakeApi()): Promise<FakeApi> {
  api.handlers.pool = pool;
  save({ profile: PROFILE, history });
  return start(true, api);
}
const names = () => all('.categories button').map((b) => b.textContent);
const chosen = () => all('.categories button[aria-pressed="true"]').map((b) => b.textContent);
const choose = async (name: string) => {
  all('.categories button').find((b) => b.textContent === name)!.click();
  await flush();
};
const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id!);
const asked = (api: FakeApi) => api.of('pool').map((c) => (c.args[0] as PoolRequest).genre);
const tagOf = (id: string) => [...ROCK, ...KPOP, ...JAZZ, ...MORE].find((s) => s.id === id)!.tags[0]!.name;
const title = () => $('.recommendations h2').textContent;
const heardBy = (text: string) => $('#app > .sr-only').textContent!.includes(text);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the bar', () => {
  it('stands below the header: 종합 and the three most listened genres, 종합 chosen', async () => {
    await open();
    expect(names()).toEqual(['종합', '록', 'K-pop', '재즈']);
    expect(chosen()).toEqual(['종합']);
    expect($('.app > header').nextElementSibling).toBe($('.categories'));
    expect($('.categories').getAttribute('role')).toBe('group');
    expect($('.categories').getAttribute('aria-label')).toBe('추천 카테고리');
    expect(title()).toBe('추천 5곡');
  });

  it('is filled with the sign-up genres when fewer were listened to', async () => {
    await open([ROCK[0]!.id]);
    expect(names()).toEqual(['종합', '록', '메탈']);
  });

  it('keeps its margin on a phone when the chosen button is scrolled into view', () => {
    expect(readFileSync('src/ui/category.css', 'utf8')).toMatch(/overflow-x: auto; scroll-padding: 0 16px;/);
  });

  it('is not saved: a reload starts with 종합', async () => {
    const api = await open();
    await choose('K-pop');
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('category');
    await start(true, api);
    expect(chosen()).toEqual(['종합']);
  });
});

describe('choosing a category', () => {
  it('changes the five, the red songs, the title, the cards and the play bar together, without a request when there are enough', async () => {
    const api = fakeApi();
    api.preview = async () => ({ previewUrl: null, trackUrl: null });
    await open(HISTORY, api);
    const before = rows();
    await choose('K-pop');
    expect(chosen()).toEqual(['K-pop']);
    expect(rows()).toHaveLength(5);
    expect(rows().every((id) => tagOf(id) === 'k-pop')).toBe(true);
    expect(looks('rec').sort()).toEqual([...rows()].sort());
    expect(title()).toBe('K-pop 추천 5곡');
    const titles = rows().map((id) => KPOP.find((s) => s.id === id)!.title);
    expect($('.pb-play').getAttribute('aria-label')).toBe(`'${titles[0]}' 10초 미리듣기`);
    byText('최종 선택').click();
    const cards = all('.fp-track button.fp-card').map((c) => c.textContent!);
    expect(titles.every((name) => cards.some((text) => text.includes(name)))).toBe(true);
    expect(cards).toHaveLength(5);
    byText('닫기').click();
    expect(heardBy('K-pop 추천을 보여줘요. K-pop 추천 5곡: 1위')).toBe(true);
    expect(asked(api)).toEqual([undefined]);
    await choose('종합');
    expect(rows()).toEqual(before);
    expect(title()).toBe('추천 5곡');
  });

  it('opens the reasons under the name of the category, and choosing closes them', async () => {
    await open();
    await choose('K-pop');
    press(card(rows()[0]!));
    expect($('.details').hidden).toBe(false);
    expect($('.song-rank').textContent).toBe('K-pop 추천 1위');
    expect($('.details .back').textContent).toBe('K-pop 추천 5곡');
    await choose('록');
    expect($('.details').hidden).toBe(true);
    expect(rows().every((id) => tagOf(id) === 'rock')).toBe(true);
  });

  it('compares the old formula only in 종합', async () => {
    await open();
    byText('옛 공식과 비교').click();
    expect($('.comparison').hidden).toBe(false);
    await choose('K-pop');
    expect($('.comparison').hidden).toBe(true);
    expect(byText('옛 공식과 비교')).toBeUndefined();
    await choose('종합');
    expect(byText('옛 공식과 비교')).toBeDefined();
  });

  it('shares the adjustments: what was removed in one list is gone from all', async () => {
    await open();
    await choose('K-pop');
    const gone = rows()[0]!;
    $<HTMLButtonElement>(`.rec-remove[data-id="${gone}"]`).click();
    await flush();
    expect(rows()).toHaveLength(5);
    expect(rows()).not.toContain(gone);
    for (const name of ['종합', '록', 'K-pop']) {
      await choose(name);
      expect(rows()).not.toContain(gone);
    }
  });

  it('keeps a move for its own list, and stores which one it was', async () => {
    await open();
    await choose('K-pop');
    const before = rows();
    $<HTMLButtonElement>(`.rec-up[data-id="${before[4]}"]`).click();
    expect(rows().slice(3)).toEqual([before[4], before[3]]);
    const move = (JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { feedback: { moves: unknown[] } }).feedback.moves[0];
    expect(move).toMatchObject({ list: 'kpop', from: 5, to: 4 });
    expect(cleanFeedback({ removed: [], moves: [move] }).moves[0]).toEqual(move);
    expect(cleanFeedback({ removed: [], moves: [{ ...(move as object), list: 'nonsense' }] }).moves[0]).not.toHaveProperty('list');
  });
});

describe('a category with few songs', () => {
  it('shows what there is at once, says that it looks for more, and then shows five; 종합 does not change', async () => {
    const api = await open();
    const before = rows();
    api.hold.add('pool');
    await choose('재즈');
    expect(rows()).toEqual([JAZZ[0]!.id]);
    expect($('.recommendations > .note').textContent).toBe('추천할 수 있는 재즈 노래가 1곡뿐이에요.');
    expect($('.recommendations').getAttribute('aria-busy')).toBe('true');
    await wait(WORKING_DELAY_MS);
    expect($('.working').textContent).toBe('재즈 노래를 더 찾고 있어요');
    expect(asked(api)).toEqual([undefined, 'jazz']);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
    expect(rows().every((id) => tagOf(id) === 'jazz')).toBe(true);
    expect($('.working').hidden).toBe(true);
    expect($('.recommendations').hasAttribute('aria-busy')).toBe(false);
    expect(card(ROCK[13]!.id)).toBeNull(); // made room
    await choose('종합');
    expect(rows()).toEqual(before);
    expect(card(ROCK[13]!.id)).not.toBeNull();
    // Asked once: the answer is kept until the next pool.
    await choose('재즈');
    expect(rows()).toHaveLength(5);
    expect(asked(api)).toEqual([undefined, 'jazz']);
  });

  it('knows the names of songs that only the newer pool of the answer has', async () => {
    const api = await open();
    const NEW = song(600, 'rock', '새 모음의 노래');
    api.handlers.pool = (request) => {
      const answer = pool(request);
      return { ...answer, songs: [...answer.songs, NEW], edges: [...answer.edges, { source: ROCK[0]!.id, target: NEW.id, score: 9 }], listenCounts: { ...answer.listenCounts, [NEW.id]: 100 } };
    };
    await choose('재즈');
    expect(card(NEW.id).getAttribute('aria-label')).toContain('새 모음의 노래');
    await choose('종합');
    expect(card(NEW.id)).toBeNull();
  });

  it('another choice stops the search; its late answer changes nothing', async () => {
    const api = await open();
    api.ignoreAbort = true;
    api.hold.add('pool');
    await choose('재즈');
    const call = api.open('pool')[0]!;
    await choose('K-pop');
    expect(call.signal.aborted).toBe(true);
    expect($('.recommendations').hasAttribute('aria-busy')).toBe(false);
    const shown = rows();
    call.resolve();
    await flush();
    expect(rows()).toEqual(shown);
    expect(chosen()).toEqual(['K-pop']);
  });

  it('a failure keeps the songs there are and offers to try again', async () => {
    const api = await open();
    api.hold.add('pool');
    await choose('재즈');
    api.open('pool')[0]!.reject(offline);
    await flush();
    expect(rows()).toHaveLength(1);
    expect($('.notice.problem span').textContent).toBe(CATEGORY_TEXTS.failed('재즈'));
    byText(TEXTS.retry).click();
    await flush();
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
    expect($('.notice.problem').hidden).toBe(true);
  });
});

describe('taking out many songs of a category', () => {
  /** Like the server: songs that were taken out are not brought again, the next ones are. */
  const STORE = range(400, 40, 'jazz');
  const refill = (request: PoolRequest): PoolResponse => {
    const songs = STORE.filter((s) => !request.removed?.includes(s.id)).slice(0, 12);
    const answer = pool(request);
    return request.genre === 'jazz' ? { ...answer, genre: { ...more(), songs, edges: [{ source: JAZZ[0]!.id, target: songs[0]!.id, score: 9 }, ...chain(songs)], listenCounts: counts(songs) } } : answer;
  };
  const take = async () => {
    const id = rows()[0]!;
    $<HTMLButtonElement>(`.rec-remove[data-id="${id}"]`).click();
    await flush();
    return id;
  };

  it('brings more when fewer than five are left, never the ones taken out, and 되돌리기 still works', async () => {
    const api = await open();
    api.handlers.pool = refill;
    await choose('재즈');
    expect(asked(api)).toEqual([undefined, 'jazz']);
    const gone: string[] = [];
    // 13 can be recommended: nine may go without a question, the tenth asks.
    for (let i = 0; i < 9; i++) gone.push(await take());
    gone.pop();
    expect(asked(api).slice(2)).toEqual(['jazz']);
    for (let i = 0; i < 8; i++) gone.push(await take());
    expect(rows()).toHaveLength(5);
    expect(rows().some((id) => gone.includes(id))).toBe(false);
    expect($('.recommendations > .note').hidden).toBe(true);
  });

  it('되돌리기 brings a song back although the songs that came meanwhile are without it', async () => {
    const api = await open();
    api.handlers.pool = refill;
    await choose('재즈');
    let last = '';
    for (const asks = api.of('pool').length; api.of('pool').length === asks;) last = await take();
    expect(card(last)).toBeNull();
    byText('되돌리기').click();
    await flush();
    expect(card(last)).not.toBeNull();
    expect(rows()).toHaveLength(5);
    expect(rows()).toContain(last);
  });
});

describe('listening while a category is chosen', () => {
  it('asks once for the presses together with the genre, and stays in the category', async () => {
    const api = await open();
    await choose('재즈');
    const asks = api.of('pool').length;
    press(card(MORE[0]!.id === rows()[0] ? ROCK[5]!.id : ROCK[6]!.id));
    press(card(KPOP[5]!.id));
    await settle();
    expect(api.of('pool')).toHaveLength(asks + 1);
    expect((api.of('pool').at(-1)!.args[0] as PoolRequest).history).toHaveLength(HISTORY.length + 2);
    expect(asked(api).at(-1)).toBe('jazz');
    expect(chosen()).toEqual(['재즈']);
    expect(rows()).toHaveLength(5);
    expect(rows().every((id) => tagOf(id) === 'jazz')).toBe(true);
  });

  it('a press while more songs are looked for takes over: one request with both', async () => {
    const api = await open();
    api.hold.add('pool');
    await choose('재즈');
    press(card(ROCK[6]!.id));
    expect(api.open('pool')).toHaveLength(0);
    await wait(PRESS_QUIET_MS);
    expect(api.open('pool')).toHaveLength(1);
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
    expect($('.recommendations').hasAttribute('aria-busy')).toBe(false);
  });

  it('choosing while a listen is on its way asks again with the genre, and keeps the press', async () => {
    const api = await open();
    api.hold.add('pool');
    press(card(ROCK[6]!.id));
    await wait(PRESS_QUIET_MS);
    const first = api.open('pool')[0]!;
    await choose('재즈');
    expect(first.signal.aborted).toBe(true);
    const second = api.open('pool')[0]!;
    expect(second.args[0]).toMatchObject({ genre: 'jazz', history: [...HISTORY, ROCK[6]!.id] });
    // 종합 needs nothing that this request does not bring.
    await choose('종합');
    expect(second.signal.aborted).toBe(false);
    second.resolve();
    await flush();
    expect(card(ROCK[6]!.id).hasAttribute('data-heard')).toBe(true);
    expect($('.recommendations').hasAttribute('aria-busy')).toBe(false);
    expect(chosen()).toEqual(['종합']);
  });

  it('a choice during the quiet time does not start a request of its own', async () => {
    const api = await open();
    api.hold.add('pool');
    press(card(ROCK[6]!.id));
    await choose('재즈');
    expect(api.open('pool')).toHaveLength(0);
    await wait(PRESS_QUIET_MS);
    expect(api.open('pool')).toHaveLength(1);
    expect(asked(api).at(-1)).toBe('jazz');
  });

  it('the order follows the listens when their pool has come; the chosen one stays in the last place until another is chosen', async () => {
    const api = await open([ROCK[0]!.id, ROCK[1]!.id, KPOP[0]!.id, JAZZ[0]!.id]);
    api.catalog.clear();
    api.handlers.pool = (request) => {
      const answer = pool(request);
      return { ...answer, songs: [...answer.songs, ...METAL], listenCounts: { ...answer.listenCounts, ...counts(METAL) } };
    };
    expect(names()).toEqual(['종합', '록', 'K-pop', '재즈']);
    await choose('재즈');
    for (const s of KPOP.slice(1, 3)) press(card(s.id));
    await settle();
    expect(names()).toEqual(['종합', 'K-pop', '록', '재즈']);
    for (const s of METAL.slice(0, 2)) press(card(s.id));
    expect(names()).toEqual(['종합', 'K-pop', '록', '재즈']);
    await settle();
    expect(names()).toEqual(['종합', 'K-pop', '록', '재즈']); // metal has more listens, but jazz is chosen
    expect(chosen()).toEqual(['재즈']);
    await choose('록');
    expect(names()).toEqual(['종합', 'K-pop', '록', '메탈']);
  });

  it('stays when the questions are left, and starts again with 종합 after new answers', async () => {
    await open();
    await choose('K-pop');
    const retake = () => {
      $('.avatar').click();
      byText('취향 다시 고르기').click();
    };
    retake();
    byText('취소').click();
    await flush();
    expect(chosen()).toEqual(['K-pop']);
    retake();
    for (let i = 0; i < 4 && $('.signup'); i++) {
      $<HTMLButtonElement>('.signup .primary').click();
      await flush();
    }
    await wait(1000);
    expect(chosen()).toEqual(['종합']);
    expect(rows()).toHaveLength(5);
  });

  it('a search that the questions interrupt goes on when they are left', async () => {
    const api = await open();
    api.hold.add('pool');
    await choose('재즈');
    $('.avatar').click();
    byText('취향 다시 고르기').click();
    byText('취소').click();
    await flush();
    expect(api.open('pool')).toHaveLength(1);
    expect(asked(api).at(-1)).toBe('jazz');
    api.open('pool')[0]!.resolve();
    await flush();
    expect(rows()).toHaveLength(5);
  });
});
const METAL = range(500, 4, 'metal');

describe('presses, choices and answers in any order', () => {
  /** A small fixed random number generator, so that a failure can be repeated. */
  const random = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  it.each(Array.from({ length: 30 }, (_, i) => i + 1))('end at rest, in the chosen category, and with the same 종합 as a fresh start (%i)', async (seed) => {
    const next = random(seed);
    const api = await open();
    api.hold.add('pool');
    for (let step = 0; step < 14; step++) {
      const at = Math.floor(next() * 5);
      const waiting = api.open('pool').at(-1);
      if (at === 0) press(card([...ROCK, ...KPOP][Math.floor(next() * 26)]!.id) ?? document.body);
      else if (at === 1) await choose(names()[Math.floor(next() * names().length)]!);
      else if (at === 2) await wait(next() * 700);
      else if (at === 3) waiting?.resolve();
      else if (next() < 0.4) waiting?.reject(offline);
      await flush();
    }
    for (let i = 0; i < 4; i++) {
      await wait(PRESS_QUIET_MS);
      for (const call of api.open('pool')) call.resolve();
      await flush();
    }
    expect(api.open('pool')).toHaveLength(0);
    expect($('.recommendations').hasAttribute('aria-busy')).toBe(false);
    expect($('.working').hidden).toBe(true);
    expect(all('.card[data-pending]')).toHaveLength(0);
    const [now] = chosen();
    const tag = ({ 종합: null, 록: 'rock', 'K-pop': 'k-pop', 재즈: 'jazz' } as Record<string, string | null>)[now!];
    expect(rows()).toHaveLength(5);
    if (tag) expect(rows().every((id) => tagOf(id) === tag)).toBe(true);
    await choose('종합');
    const shown = rows();
    api.hold.clear();
    await start(true, api);
    expect(rows()).toEqual(shown);
  });
});

describe('the answer of the server', () => {
  const answer = (genre: unknown) => createApiClient((async () => new Response(JSON.stringify({ ...pool({ taste: { genres: {}, artists: {}, eras: [] }, history: [] }), genre }),
    { headers: { 'Content-Type': 'application/json' } })) as typeof fetch).pool({ taste: { genres: {}, artists: {}, eras: [] }, history: [], genre: 'jazz' }, new AbortController().signal);

  it('is taken with the songs of the genre, and refused when they have the wrong shape', async () => {
    await expect(answer(more())).resolves.toMatchObject({ genre: { id: 'jazz' } });
    for (const wrong of [{ ...more(), id: 'nonsense' }, { ...more(), without: [1] }, { ...more(), songs: [{}] }, 'jazz']) await expect(answer(wrong)).rejects.toMatchObject({ code: 'bad_response' });
  });
});
```

### 단계 20. `README.md`

**20.1 찾기**

<!-- find -->
```md
| 노래 듣기 | 회색 노래를 누르면 들은 곡으로 기록되고, 그 노래 주변 최대 150곡으로 추천을 다시 계산합니다 |
```

**바꾸기**

<!-- replace -->
```md
| 노래 듣기 | 회색 노래를 누르면 들은 곡으로 기록되고, 그 노래 주변 최대 150곡으로 추천을 다시 계산합니다 |
| 추천 카테고리 | 맨 위 줄에서 `종합`과 가장 많이 들은 장르 3개 중 하나를 골라, 그 장르의 추천 5곡을 받습니다. 그래프, 최종 선택, 재생 바가 함께 바뀝니다 |
```

### 단계 21. `docs/2026-12-26-live-catalog-design.md`

**21.1 찾기**

<!-- find -->
```md
interface PoolRequest { taste: Taste; history: string[]; removed?: string[] }  // history: 오래된 것부터, 최대 100개. removed: 추천에서 뺀 노래 id, 최대 200개(없으면 키를 보내지 않는다)
```

**바꾸기**

<!-- replace -->
```md
// genre: 고른 추천 카테고리(18장). 종합이면 키를 보내지 않는다
interface PoolRequest { taste: Taste; history: string[]; removed?: string[]; genre?: GenreId }  // history: 오래된 것부터, 최대 100개. removed: 추천에서 뺀 노래 id, 최대 200개(없으면 키를 보내지 않는다)
```

**21.2 찾기**

<!-- find -->
```md
  degraded: boolean;                   // 외부 서비스 문제로 저장된 정보만 썼다
```

**바꾸기**

<!-- replace -->
```md
  degraded: boolean;                   // 외부 서비스 문제로 저장된 정보만 썼다
  genre?: GenreSongs;                  // genre를 보냈을 때만. 그 장르의 노래를 더한 것(18장). 나머지 값은 보내지 않았을 때와 같다
```

**21.3 찾기**

<!-- find -->
```md
- 화면이 이 서버에 보내는 것은 취향, 들은 노래 id, 추천에서 뺀 노래 id(최대 200개)다. 뺀 노래 id는 외부 서비스로 나가지 않는다.
```

**바꾸기**

<!-- replace -->
```md
- 화면이 이 서버에 보내는 것은 취향, 들은 노래 id, 추천에서 뺀 노래 id(최대 200개), 지금 고른 추천 카테고리(장르 하나)다. 뺀 노래 id와 카테고리는 외부 서비스로 나가지 않는다.
```

**21.4 찾기**

<!-- find -->
```md
`test/server-connect.test.ts`(맞추기, 오류, 호스트 간격, 로그에 이름 없음, 주소), `test/ui-listens.test.ts`(저장 호환, 합치기), `test/ui-client-connect.test.ts`(주소, 답 검사, 시간 제한 2배), `test/ui-connect.test.ts`(창, 키보드, 가져오기·취소·해제, 기록 지우기·되돌리기).

```

**바꾸기**

<!-- replace -->
```md
`test/server-connect.test.ts`(맞추기, 오류, 호스트 간격, 로그에 이름 없음, 주소), `test/ui-listens.test.ts`(저장 호환, 합치기), `test/ui-client-connect.test.ts`(주소, 답 검사, 시간 제한 2배), `test/ui-connect.test.ts`(창, 키보드, 가져오기·취소·해제, 기록 지우기·되돌리기).

## 18. 추천 카테고리 (2026-12-26)

구현 지시서: `docs/impl/v2/1-category-recs.md`. 계산은 `src/core/category.ts`와 `recommend(…, genre)`, 화면은 `src/ui/category.ts`, 상태는 `app.ts`의 `category`·`views`·`engine()`.

- **같은 점수, 다른 후보:** 카테고리는 추천 후보만 그 장르(`inGenre`: `genresOf`에 들고 `genreFit ≥ 0.2`)로 거른다. 걷기 점수, 취향 배율, 나무는 `종합`과 같다.
- **줄의 장르:** `listenRecap(basis(), heardSongs).genres`의 순서로 3개, 모자라면 가입 장르(강도 → `GENRES` 순). 답을 기다리는 노래는 답이 온 뒤에 센다. 고른 장르가 빠지면 마지막 자리에 둔다.
- **노래가 모자랄 때:** 모음에서 추천할 수 있는 그 장르의 노래가 `CATEGORY_ENOUGH`(10)곡보다 적으면 `genre`를 넣어 다시 묻는다. `×`로 여러 곡을 빼서 `CATEGORY_LEAST`(5)곡보다 적게 남아도 다시 묻는다(뺀 곡은 오지 않고, `되돌리기`를 하면 앞의 모음으로 돌아간다). 서버는 원래 모음은 그대로 두고 `CATEGORY_WANTED`(12)곡이 되도록 저장된 노래에서 골라 `genre.songs`로 따로 준다(앞에서 고른 노래가 그 모음에서 그 장르로 치이지 않으면 다음 노래로 최대 5번). 150곡을 넘으면 `genre.without`(자리가 남아 들어온 노래)을 뺀다. 화면은 이것을 그 카테고리에만 쓰므로 `종합`은 바뀌지 않는다.
- **새 외부 요청:** 없음(더한 노래의 정보가 없을 때 ④ 한 번). 서버는 모음 답을 저장하지 않으므로 캐시 키는 바뀌지 않는다. 더한 노래는 쓴 시각이 새로워진다.
- **측정 (가상 사용자 80명, 카테고리 1,110번):** 5곡이 안 나온 경우가 6~12% → 0%. 더 물은 경우 13~29%. 서버 계산 22~32ms(중앙값).
- **순위 조정:** `Move.list`에 옮긴 목록을 적는다(`종합`이면 없음). 정확한 자리는 그 목록에서만, 두 곡의 순서는 모든 목록에서 지킨다.

```

### 단계 22. `docs/2026-12-26-work-log.md`

**22.1 찾기**

<!-- find -->
```md
- **남겨 둔 것 (판단 필요):** 크게 확대한 채 들으면 추천 5곡 중 일부나 전부가 화면 밖일 수 있다(휴대폰 367%에서 0~3곡 보임). 빨간 선과 추천 목록이 단서다. 화면 가장자리의 곡을 누르면 가장자리에 그대로 남는다.

```

**바꾸기**

<!-- replace -->
```md
- **남겨 둔 것 (판단 필요):** 크게 확대한 채 들으면 추천 5곡 중 일부나 전부가 화면 밖일 수 있다(휴대폰 367%에서 0~3곡 보임). 빨간 선과 추천 목록이 단서다. 화면 가장자리의 곡을 누르면 가장자리에 그대로 남는다.

---

## 추천 카테고리 (2026-12-26)

지시서: `docs/impl/v2/1-category-recs.md`. 규칙: 설계 문서 18장.

- 새 파일: `src/core/category.ts`, `src/ui/category.ts`, `src/ui/category.css`, 테스트 `core-category`, `server-category`, `ui-category`.
- 고친 파일: `src/core/{types,taste,recommend,feedback,index}.ts`, `src/api/{types,client}.ts`, `src/ui/{app,panel,storage}.ts`, `server/{pool,routes,db}.ts`.
- `종합`의 결과는 전과 같다(같은 모음, 같은 계산). 기존 테스트는 바꾸지 않았다.

```

### 단계 23. `docs/backlog.md`

**23.1 찾기**

<!-- find -->
```md
## 우선순위 1: 카테고리별 추천 (2026-12-26 요청, 아직 시작하지 않음)

추천을 위쪽 상단바에서 골라 가며 받을 수 있게 한다. 고를 수 있는 것은 모두 4개다.

| 순서 | 이름 | 추천 |
|---|---|---|
| 1 | `종합` | 지금과 같은 추천 5곡. 처음 열었을 때의 기본값 |
| 2~4 | 가장 많이 들은 카테고리 1, 2, 3위(예: `K-pop`, `재즈`, `록`) | 그 카테고리 안에서 고른 추천 5곡 |

- **나열 기준:** 가장 많이 들은 카테고리 Top 3을 많이 들은 순서로 놓는다. 노래를 더 들어 순위가 바뀌면 함께 바뀐다.
- **카테고리는 장르로 본다.** 앱에 이미 있는 장르 12개(`GENRES`)와 리캡의 장르 순위 셈(`src/core/recap.ts`)을 쓴다.
- **시작 전에 정할 것**
  - 들은 노래가 없거나 카테고리가 3개가 안 될 때: 가입할 때 고른 장르로 채울지, 있는 만큼만 보일지.
  - 고른 카테고리의 순위가 밀려 상단바에서 빠질 때: 그대로 둘지, `종합`으로 돌아갈지.
  - 고르면 그래프의 빨간 노드, `최종 선택` 카드, 재생 바의 다음 곡도 그 카테고리의 5곡으로 바뀔지(제안: 모두 함께 바뀐다).
  - 순위 조정(⌃ ⌄ ×)이 카테고리마다 따로인지 공통인지.
  - 상단바의 정확한 자리(검색창이 있는 맨 위 줄인지, 추천 목록 위인지)와 휴대폰에서의 모양.
- **확인할 것:** 지금 노래 모음은 최대 150곡이라 한 카테고리의 노래가 5곡보다 적을 수 있다. 그 카테고리의 노래를 서버에서 더 받아야 하는지 본다.
```

**바꾸기**

<!-- replace -->
```md
## 카테고리별 추천 (완료, 2026-12-26)

맨 위 줄에서 `종합`과 가장 많이 들은 장르 3개를 골라 추천 5곡을 받는다. 규칙은 설계 문서 18장, 구현 지시서는 [impl/v2/1-category-recs.md](impl/v2/1-category-recs.md).
```

### 단계 24. `docs/user-guide.md`

**24.1 찾기**

<!-- find -->
```md
- **밖으로 나가는 것은 검색어, 노래 id, 가수 id뿐입니다.** 이름, 태어난 해, 고른 장르와 시대, 추천 결과, 사람을 식별하는 값은 보내지 않으며, 들은 기록을 ListenBrainz에 등록하지도 않습니다. 화면은 서버에 취향(장르, 가수 id, 시대), 들은 노래 id, 추천에서 뺀 노래 id만 보내고(뺀 노래 id는 이 컴퓨터의 서버까지만 갑니다), 이름과 태어난 해는 이 브라우저 밖으로 나가지 않습니다.
```

**바꾸기**

<!-- replace -->
```md
- **밖으로 나가는 것은 검색어, 노래 id, 가수 id뿐입니다.** 이름, 태어난 해, 고른 장르와 시대, 추천 결과, 사람을 식별하는 값은 보내지 않으며, 들은 기록을 ListenBrainz에 등록하지도 않습니다. 화면은 서버에 취향(장르, 가수 id, 시대), 들은 노래 id, 추천에서 뺀 노래 id, 지금 고른 추천 카테고리(장르 하나)만 보내고(뺀 노래 id와 카테고리는 이 컴퓨터의 서버까지만 갑니다), 이름과 태어난 해는 이 브라우저 밖으로 나가지 않습니다.
```

**24.2 찾기**

<!-- find -->
```md
- **`연동하기`에서 ListenBrainz를 연결했을 때만** 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달됩니다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻습니다(사용자 이름은 보내지 않습니다). 사용자 이름은 이 브라우저(`tune:v3`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않습니다. 가져온 기록(노래 id와 들은 시각)도 이 브라우저에만 저장됩니다. **ListenBrainz에는 아무것도 올리지 않으며**, 토큰과 API 키는 받지도 저장하지도 않습니다. `가져오기` 버튼을 누르기 전에는 아무 요청도 나가지 않습니다.
```

**바꾸기**

<!-- replace -->
```md
- **`연동하기`에서 ListenBrainz를 연결했을 때만** 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달됩니다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻습니다(사용자 이름은 보내지 않습니다). 사용자 이름은 이 브라우저(`tune:v3`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않습니다. 가져온 기록(노래 id와 들은 시각)도 이 브라우저에만 저장됩니다. **ListenBrainz에는 아무것도 올리지 않으며**, 토큰과 API 키는 받지도 저장하지도 않습니다. `가져오기` 버튼을 누르기 전에는 아무 요청도 나가지 않습니다.

## 추천 카테고리

맨 위 검색 줄 바로 아래의 줄에서 어떤 추천을 볼지 고릅니다(휴대폰에서는 검색창 아래에 있고, 넘치면 옆으로 밉니다).

- `종합`은 지금까지의 추천 5곡이고 처음 열면 늘 이것입니다. 그 옆은 **가장 많이 들은 장르 3개**이고, 많이 들은 순서입니다(리캡의 장르 순위와 같은 셈, 플랫폼에서 가져온 기록 포함). 들은 장르가 3개보다 적으면 가입할 때 고른 장르로 채우고, 그래도 모자라면 있는 만큼만 보입니다.
- 고르면 추천 5곡, 빨간 노래와 빨간 선, 추천된 까닭, `최종 선택` 카드, 재생 바의 순서가 모두 그 장르로 바뀝니다. 확대 비율은 그대로입니다.
- 순위 조정(⌃ ⌄ ×)은 모든 카테고리에 함께 적용됩니다. 뺀 노래는 어디에서도 나오지 않습니다. 위아래로 옮긴 두 곡의 순서는 어디서나 지키고, 정확한 자리는 옮긴 그 목록에서만 지킵니다.
- 노래를 더 들어 순위가 바뀌면 줄도 바뀝니다. 고른 장르가 3위 밖으로 밀려도 다른 것을 고를 때까지 마지막 자리에 남습니다.
- 지금 노래 모음에 그 장르의 노래가 10곡보다 적으면 서버에서 더 받습니다. 그동안 있는 노래를 먼저 보여 주고 `재즈 노래를 더 찾고 있어요`라고 알립니다. 더 받아도 5곡이 안 되면 몇 곡뿐인지 적습니다.
- `옛 공식과 비교`는 `종합`에서만 됩니다. 고른 카테고리는 저장하지 않으므로 새로고침하면 `종합`입니다.
```

## 7. 확인

```bash
npx tsc --noEmit          # 출력 없음
npm test                  # 기존 1107 + 새 73 = 1180 통과. 바꾼 기존 테스트는 없다
npm run build             # built
```

시간을 재는 테스트 2개(`core-real-data`, `ui-layout-pools`)는 컴퓨터가 바쁘면 시간 초과로 실패할 수 있다. 그때는 그 파일만 다시 돌린다.

서버 띄우기와 끄기:

```bash
D=$(mktemp -d); PORT=5402 DATA_DIR=$D node --disable-warning=ExperimentalWarning server/index.ts > $D/log 2>&1 & P=$!
# … 확인 …
kill $P
```

브라우저(1280×800, 390×844): ① 저장된 프로필(장르 `kpop: 2, country: 1`, 기록 없음)로 열면 줄이 `종합 · K-pop · 컨트리·포크`. ② `+`로 확대한 뒤 `컨트리·포크`를 누르면 제목 `컨트리·포크 추천 5곡`, 빨간 노래 5개, 확대 비율 그대로, `/api/pool` 요청이 한 번 더. ③ `K-pop`은 요청 없이 바뀐다. ④ `종합`은 처음과 같은 5곡. ⑤ 그래프에 `알 수 없는 노래`가 없다. ⑥ 콘솔 오류 0, 휴대폰에서 가로 넘침 없음.

## 8. 하지 말 것

- `종합`에 `genre` 답을 쓰지 않는다. 서버가 원래 모음의 값을 바꾸게 하지 않는다.
- 카테고리를 `tune:v3`에 저장하지 않는다(`Move.list`만 저장된다).
- 모자란 노래를 다른 장르로 채우지 않는다. 새 외부 주소를 부르지 않는다.

## 9. 알려진 한계와 겹치는 곳

- 확대한 채 고르면 추천 곡이 화면 밖일 수 있다(전부터 있던 한계).
- 카테고리의 그래프는 12곡쯤 달라 노드 자리가 조금 움직인다.
- **6번 지시서(장르 세분화)와 겹침:** `genres.ts`의 태그가 늘면 `genreFit` 값이 작아져 `MIN_GENRE_FIT`(0.2)과 `inGenre`에 영향을 준다. 6번을 적용한 뒤 `test/server-category.test.ts`와 `core-category.test.ts`가 통과해야 한다. **5번(배치):** 카테고리도 최대 150곡이다. 3번(`tree.ts`)과는 겹치지 않는다.
- 2번 지시서의 플랫폼 리캡과 상관없이 이 줄은 추천 계산에 쓰는 기록(`counted()`)으로 센다.
