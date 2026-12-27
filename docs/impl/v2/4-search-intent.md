# 4. 검색 판정: 노래 / 가수 / 노래 + 가수

작성일 2026-12-26. 먼저 적용할 지시서: 1, 2번(3번과는 겹치는 파일이 없다).

## 1. Sonnet에게

1. **git 쓰기 금지.** commit, push, branch, PR은 사용자가 한다.
2. **개인정보 금지.** 이름, 이메일, 사용자 이름, 태어난 해를 요청, 로그, 코드에 넣지 않는다.
3. **외부 서비스 예절.** 호스트마다 1.1초(iTunes 3.1초)에 한 번. 봇 확인 페이지는 우회하지 않는다. 자동 테스트는 인터넷을 쓰지 않는다.
4. 새 의존성, 다운로드, 로고는 쓰지 않는다.
5. 확인용 서버는 포트 **5402**와 임시 `DATA_DIR`로 띄우고 **그 pid만** 끈다. 5173은 사용자가 쓴다. 테스트 브라우저는 `--mute-audio`로 띄운다.
6. **순서:** v2 지시서는 1 → 6 순서로 적용한다. 자리는 줄 번호가 아니라 `찾기` 글로 찾는다. `찾기` 글이 한 번이 아니면 멈추고, 앞 지시서가 바꾼 것인지 본 뒤 뜻을 지키는 가장 작은 변경을 하고 작업 로그에 적는다.
7. 아래 코드는 시제품에서 옮긴 것이다. 고쳐 쓰지 말고 그대로 넣는다. 정해지지 않은 것은 없다.

## 2. 요청과 끝났을 때 참이어야 하는 것

> 검색도 개선해줘. 기본적으로 1. 노래를 검색한다 2. 가수를 검색한다 3. 노래 + 가수를 검색한다로 판정을 바꿔줘.

- [ ] 노래 제목이면 제목이 맞는 노래가 먼저다.
- [ ] 가수면 그 가수, 그 가수의 노래, 다른 가수 순서다.
- [ ] 노래+가수면 둘 다 맞는 노래가 먼저다. 낱말 순서와 띄어쓰기는 상관없다(`밤편지 아이유` = `아이유 밤편지` = `아이유밤편지`).
- [ ] 노래이면서 가수 이름이거나 애매하면 둘 다 보이고 더 많이 들은 쪽이 먼저다.
- [ ] 한글·영문 이름과 줄임말(방탄, BTS, 블핑, 라디오헤드)이 된다.
- [ ] 검색 하나의 외부 요청 수와 간격은 전과 같다.
- [ ] 정답이 있는 검색어 55개가 인터넷 없이 테스트된다.

## 3. 결정과 이유

| 항목 | 결정 | 이유 |
|---|---|---|
| 판정 근거 | 찾은 노래마다 띄어쓰기를 없앤 검색어와 제목·가수를 비교하고, 맞는 노래의 청취 수를 값으로 | 낱말 순서와 띄어쓰기가 저절로 상관없어진다 |
| 유명함 | 그 제목의 노래 대 그 가수의 **가장 많이 들은 노래** | 가수의 합계와 비교하면 가수가 늘 이긴다 |
| `both` | 다른 근거보다 먼저 | 제목과 가수를 함께 쳤으면 그 노래를 찾는 것이다 |
| 가수 이름의 일부 | 제목 + 이름의 한 낱말(`blinding lights weeknd`, `brubeck take five`)도 `both`. 검색어와 똑같은 제목이나 가수가 있으면 치지 않는다 | `dancing queen`이 Queen의 `Dancing`이 되면 안 된다 |
| 세 답의 합치기 | 화면이 항목마다 큰 값으로 합친 뒤 판정 | 답마다 아는 것이 다르고 오는 순서도 다르다 |
| 근거가 없을 때 | `evidence`를 보내지 않고 전처럼 가수 먼저 | 예전 동작 유지 |
| 늦은 답 | 순서는 바뀌어도 강조된 줄은 그대로 | 설계 문서 7.4의 규칙 |
| 띄어쓰기 없는 검색어 | 저장된 노래는 나눠서도 찾고, 외부에는 확실할 때만 나눠 묻는다 | `goosebumps`를 가수 Goose로 자르면 안 된다 |
| 새 한글 이름 | `search-intent.ts`의 `MORE_NAMES` | `KOREAN_NAMES`는 저장된 검색 글에 들어가 DB를 다시 만들어야 한다 |
| 가수의 노래가 3곡 미만 | 다른 답이 모두 온 뒤 `artistSongs`를 한 번 | 첫 결과가 느려지지 않는다 |

**정확도 (실제 서비스, 첫 줄이 맞으면 정답. 겹치는 이름은 둘 다 보여야 정답):**

| 종류 | 전 | 뒤 |
|---|---|---|
| 노래 18 | 10 | 17 |
| 가수 15 | 13 | 15 |
| 노래+가수 16 | 1 | 16 |
| 겹치는 이름 6 | 3 | 5 |
| **합계 55** | **27** | **53** |

남은 2개: `봄날`(ListenBrainz 청취 수로는 다른 가수가 더 많다), `boston`(외부 검색 10개에 그 노래가 없다). 저장된 노래 검색은 중앙값 3ms → 7ms, 가장 느린 것 32ms → 48ms. 외부 서비스의 시간은 전과 같은 요청이라 따로 비교하지 않았다.

## 4. 지금 있는 것

- `server/search.ts` `search()`, `rankSongs()`, `rankArtists()`, `withEnglishArtists()`. `server/db.ts` `searchSongs()`, `searchArtists()`.
- `src/ui/search.ts` `render()`: 늘 가수 최대 3팀, 그 아래 노래 최대 8곡.

## 5. 바꿀 파일

| 파일 | 종류 |
|---|---|
| `src/core/index.ts` | 수정 |
| `src/core/intent.ts` | 새 파일 |
| `src/api/client.ts` | 수정 |
| `src/api/types.ts` | 수정 |
| `server/db.ts` | 수정 |
| `server/search-intent.ts` | 새 파일 |
| `server/search.ts` | 수정 |
| `src/ui/search.ts` | 수정 |
| `test/fixtures/search-queries.json` | 새 파일 |
| `test/server-search-intent.test.ts` | 새 파일 |
| `test/ui-search-intent.test.ts` | 새 파일 |
| `README.md` | 수정 |
| `docs/2026-12-26-live-catalog-design.md` | 수정 |
| `docs/2026-12-26-work-log.md` | 수정 |
| `docs/backlog.md` | 수정 |
| `docs/user-guide.md` | 수정 |

## 6. 구현 단계

각 단계의 `찾기` 글은 그 파일에 **정확히 한 번** 나온다. 그 부분을 `바꾸기` 글로 통째로 바꾼다. 위에서부터 차례로 한다. 문서(`docs/`, `README.md`)도 단계에 들어 있다.

### 단계 1. `src/core/index.ts`

**1.1 찾기**

<!-- find -->
```ts
export type { GenreSongs } from './category.ts';
```

**바꾸기**

<!-- replace -->
```ts
export type { GenreSongs } from './category.ts';
export { EVIDENCE_KEYS, mergeEvidence, NO_EVIDENCE, readIntent } from './intent.ts';
export type { Evidence, Intent } from './intent.ts';
```

### 단계 2. `src/core/intent.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// What a search is for: a song, an artist, or a song together with its artist. No DOM and no network here.

/** What speaks for each reading of a query: the listens (at least 1) of the best match, 0 when there is none. */
export interface Evidence {
  /** The title and the artist are both in the query, in any order. */
  both: number;
  /** A song is named exactly what was typed. */
  song: number;
  /** An artist is named exactly what was typed: its most listened song. */
  artist: number;
  /** A title, or the name of an artist, begins with what was typed. */
  songStart: number;
  artistStart: number;
}
export type Intent = 'song' | 'artist' | 'both' | 'unsure';

export const NO_EVIDENCE: Readonly<Evidence> = { both: 0, song: 0, artist: 0, songStart: 0, artistStart: 0 };
export const EVIDENCE_KEYS = Object.keys(NO_EVIDENCE) as (keyof Evidence)[];

/** The answers of a search come one after the other and each knows a part: the best of every kind counts. */
export function mergeEvidence(list: readonly (Evidence | undefined)[]): Evidence | null {
  const known = list.filter((e): e is Evidence => e !== undefined);
  if (known.length === 0) return null;
  return Object.fromEntries(EVIDENCE_KEYS.map((key) => [key, Math.max(...known.map((e) => e[key]))])) as unknown as Evidence;
}

/** The reading, and whether the songs or the artists stand first. 'unsure' shows both, the better known one first. */
export function readIntent(e: Evidence | null): { intent: Intent; first: 'songs' | 'artists' } {
  if (!e) return { intent: 'unsure', first: 'artists' };
  if (e.both > 0) return { intent: 'both', first: 'songs' };
  if (e.song > 0 && e.artist > 0) return { intent: 'unsure', first: e.song > e.artist ? 'songs' : 'artists' };
  if (e.song > 0) return { intent: 'song', first: 'songs' };
  if (e.artist > 0) return { intent: 'artist', first: 'artists' };
  return { intent: 'unsure', first: e.songStart > e.artistStart ? 'songs' : 'artists' };
}
```

### 단계 3. `src/api/client.ts`

**3.1 찾기**

<!-- find -->
```ts
import type { CoListen, GenreId, GenreSongs, Relation, Song, Taste } from '../core/index.ts';
import { GENRES, RECAP_KINDS, RECAP_SIZE, RELATION_KINDS } from '../core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { CoListen, Evidence, GenreId, GenreSongs, Relation, Song, Taste } from '../core/index.ts';
import { EVIDENCE_KEYS, GENRES, RECAP_KINDS, RECAP_SIZE, RELATION_KINDS } from '../core/index.ts';
```

**3.2 찾기**

<!-- find -->
```ts
  return { songs: value.songs, artists: value.artists };
```

**바꾸기**

<!-- replace -->
```ts
  const { evidence } = value;
  if (evidence !== undefined && !(isObject(evidence) && EVIDENCE_KEYS.every((key) => isNumber(evidence[key]) && evidence[key] >= 0))) throw bad();
  return { songs: value.songs, artists: value.artists, ...(evidence !== undefined ? { evidence: evidence as unknown as Evidence } : {}) };
```

### 단계 4. `src/api/types.ts`

**4.1 찾기**

<!-- find -->
```ts
import type { CoListen, GenreId, GenreSongs, Recap, Relation, Song, Taste } from '../core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { CoListen, Evidence, GenreId, GenreSongs, Recap, Relation, Song, Taste } from '../core/index.ts';
```

**4.2 찾기**

<!-- find -->
```ts
export interface SearchResponse { songs: SongBrief[]; artists: ArtistBrief[] }
```

**바꾸기**

<!-- replace -->
```ts
/** evidence: what speaks for a song, an artist or both (core/intent.ts); the screen orders the two groups by it. Left out by old servers. */
export interface SearchResponse { songs: SongBrief[]; artists: ArtistBrief[]; evidence?: Evidence }
```

### 단계 5. `server/db.ts`

**5.1 찾기**

<!-- find -->
```ts
    },
    searchArtists(words: readonly string[], limit: number) {
```

**바꾸기**

<!-- replace -->
```ts
    },
    /** Songs whose title is exactly this (plain text), most listened first. */
    songsTitled: (title: string, limit: number) => (title === '' ? [] : all<SongRow>(
      `SELECT * FROM songs WHERE meta_missing = 0 AND search LIKE ? ESCAPE '\\' ORDER BY COALESCE(listens, 0) DESC, id LIMIT ?`, `${escapeLike(title)} %`, limit)),
    /** Artists whose name is exactly this (plain text). */
    artistsNamed: (name: string) => (name === '' ? [] : all<ArtistRow & { listens: number }>(
      `SELECT a.*, (SELECT COALESCE(SUM(s.listens), 0) FROM song_artists sa JOIN songs s ON s.id = sa.song_id WHERE sa.artist_id = a.id) AS listens
       FROM artists a WHERE a.search LIKE ? ESCAPE '\\' ORDER BY listens DESC, a.id LIMIT 5`, `${escapeLike(name)} %`)),
    /** Artists whose name (plain text) stands at the beginning or the end of this text. */
    artistsAtEnds: (text: string) => all<{ name: string }>(
      `SELECT name FROM (SELECT name, substr(search, 1, instr(search, ' ') - 1) AS own FROM artists)
       WHERE own <> '' AND (substr(?1, 1, length(own)) = own OR substr(?1, -length(own)) = own) ORDER BY length(own) DESC, name LIMIT 20`, text),
    searchArtists(words: readonly string[], limit: number) {
```

### 단계 6. `server/search-intent.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// Names of artists as people type them, and what a query says about a song: is it the title, the artist, or both
// (docs/impl/v2/4-search-intent.md)? The decision itself is in src/core/intent.ts.
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import { KOREAN_NAMES } from '../src/core/index.ts';
import type { Evidence } from '../src/core/index.ts';
import type { Db, SongRow } from './db.ts';
import { isVariantSong, isVariantTitle } from './variants.ts';

/**
 * More Korean names and short names, for search only: name in the data source -> what people type. Unlike KOREAN_NAMES they are
 * not part of the stored search text, so this list can grow without rebuilding the store.
 */
const MORE_NAMES: Record<string, string[]> = {
  BTS: ['방탄'], BLACKPINK: ['블핑'], 'Stray Kids': ['스트레이 키즈', '스키즈'], SEVENTEEN: ['세븐틴'], EXO: ['엑소'], BIGBANG: ['빅뱅'], '2NE1': ['투애니원'],
  PSY: ['싸이'], ZICO: ['지코'], AKMU: ['악동뮤지션', '악뮤'], DAY6: ['데이식스'], '10cm': ['십센치'], 'Zion.T': ['자이언티'], Crush: ['크러쉬'], 'Epik High': ['에픽하이'], 'Dynamic Duo': ['다이나믹 듀오', '다듀'], Beenzino: ['빈지노'], STAYC: ['스테이씨'],
  NMIXX: ['엔믹스'], GFRIEND: ['여자친구'], 'OH MY GIRL': ['오마이걸'], Apink: ['에이핑크'], "Girls' Generation": ['소녀시대'], 'NCT DREAM': ['엔시티 드림'],
  Heize: ['헤이즈'], MeloMance: ['멜로망스'], BOL4: ['볼빨간사춘기'], TXT: ['투모로우바이투게더'], 'G-DRAGON': ['지드래곤'], ROSÉ: ['로제'], JENNIE: ['제니'],
  'The Beatles': ['비틀즈', '비틀스'], Radiohead: ['라디오헤드'], Coldplay: ['콜드플레이'], Adele: ['아델'], Nirvana: ['너바나'], Metallica: ['메탈리카'], Oasis: ['오아시스'],
  'Taylor Swift': ['테일러 스위프트'], 'Bruno Mars': ['브루노 마스'], 'Justin Bieber': ['저스틴 비버'], 'Ed Sheeran': ['에드 시런'], 'Billie Eilish': ['빌리 아일리시'],
  'Ariana Grande': ['아리아나 그란데'], 'Michael Jackson': ['마이클 잭슨'], 'Maroon 5': ['마룬 파이브'], 'Dua Lipa': ['두아 리파'], 'The Weeknd': ['위켄드', '더 위켄드'],
};

/** Korean name (plain) -> name in the data source, and the other way round with every Korean name. */
export const KOREAN_TO_ENGLISH = new Map<string, string>();
export const ENGLISH_TO_KOREAN = new Map<string, string[]>();
const learn = (english: string, names: string[]) => {
  const usable = names.map(plain).filter((name) => [...name].length >= 2);
  for (const name of usable) if (!KOREAN_TO_ENGLISH.has(name)) KOREAN_TO_ENGLISH.set(name, english);
  ENGLISH_TO_KOREAN.set(plain(english), [...new Set([...(ENGLISH_TO_KOREAN.get(plain(english)) ?? []), ...usable])]);
};
for (const [english, korean] of Object.entries(KOREAN_NAMES)) {
  const parts = korean.split(' ');
  learn(english, [korean, ...(parts.length <= 2 ? parts : [])]);
}
for (const [english, names] of Object.entries(MORE_NAMES)) learn(english, names);

/** Everything an artist of this credit may be called, plain: the whole credit, its main artist, each artist in it, and their Korean names. */
export function namesOfCredit(credit: string): string[] {
  const parts = [credit, mainArtist(credit), ...credit.split(/\s(?:feat\.?|ft\.?|featuring|with|x|&|and)\s|[,;/&]/i)].map(plain);
  return [...new Set([...parts, ...parts.flatMap((part) => ENGLISH_TO_KOREAN.get(part) ?? [])])].filter((name) => name !== '');
}

/** The plain name of the artist that a query is, in the data source's spelling when it was typed in Korean. */
export const artistNameOf = (whole: string) => plain(KOREAN_TO_ENGLISH.get(whole) ?? whole);

/** A title with only a part of the artist's name on the other side of it: "blinding lights weeknd", "brubeck take five"; not "wonderwall acoustic". */
export function bothInPart(q: string, row: Pick<SongRow, 'title' | 'artist'>): boolean {
  const words = q.trim().split(/\s+/).map(plain).filter((word) => word !== '');
  const titles = [plain(row.title), plainTitle(row.title)].filter((title) => title !== '');
  const names = row.artist.split(/\s+/).map(plain);
  return words.some((_, i) => i > 0 && [[words.slice(0, i), words.slice(i)], [words.slice(i), words.slice(0, i)]].some(([title, rest]) =>
    titles.includes(title!.join('')) && rest!.every((word) => names.includes(word)) && rest!.some((word) => [...word].length >= 3)
    && !isVariantTitle(`song (${rest!.join(' ')})`)));
}

export type Reading = Record<keyof Evidence, 0 | 1>;

/** How one song fits the query (`whole`: plain text of it, without spaces, so that spaces never matter). */
export function readingOf(whole: string, row: Pick<SongRow, 'title' | 'artist'>): Reading {
  const titles = [plain(row.title), plainTitle(row.title)].filter((title) => title !== '');
  const names = namesOfCredit(row.artist);
  const song = titles.includes(whole);
  const artist = names.includes(whole);
  /** The artist's name at one end of the query, and the title (or, from two letters on, its beginning) is the rest. */
  const both = !song && !artist && names.some((name) => {
    if ([...name].length < 2) return false;
    const rests = [whole.startsWith(name) ? whole.slice(name.length) : '', whole.endsWith(name) ? whole.slice(0, -name.length) : ''];
    return rests.some((rest) => rest !== '' && titles.some((title) => title === rest || ([...rest].length >= 2 && title.startsWith(rest))));
  });
  const start = whole !== '';
  return {
    both: both ? 1 : 0, song: song ? 1 : 0, artist: artist ? 1 : 0,
    songStart: start && titles.some((title) => title.startsWith(whole)) ? 1 : 0, artistStart: start && names.some((name) => name.startsWith(whole)) ? 1 : 0,
  };
}

/** The best known match of every kind among the found songs; `named`: an artist of exactly this name is known, even without songs. */
export function evidenceOf(q: string, rows: readonly SongRow[], named: boolean): Evidence {
  const whole = plain(q);
  const found: Evidence = { both: 0, song: 0, artist: named ? 1 : 0, songStart: 0, artistStart: 0 };
  for (const row of rows) {
    const reading = readingOf(whole, row);
    const listens = Math.max(1, row.listens ?? 0);
    // A cover or a remix does not make the title well known; the artist of it is one all the same.
    const variant = isVariantSong(row, q);
    for (const key of Object.keys(found) as (keyof Evidence)[]) {
      if (reading[key] && !(variant && (key === 'song' || key === 'songStart'))) found[key] = Math.max(found[key], listens);
    }
  }
  // A part of a name counts only when nothing is named exactly like the query: "dancing queen" is a song, not "Dancing" by Queen.
  if (!found.both && !found.song && !found.artist) {
    for (const row of rows) if (bothInPart(q, row)) found.both = Math.max(found.both, row.listens ?? 0, 1);
  }
  return found;
}

/**
 * A query written without spaces ("아이유밤편지", "newjeansditto") cut into an artist that is known and the title: the longest name first.
 * Null when there are spaces, or no known name stands at one end. korean: the name is a Korean one of three letters or more.
 */
export function cutOff(q: string, db: Db): { artist: string; title: string; korean: boolean } | null {
  if (/\s/.test(q.trim())) return null;
  const whole = plain(q);
  const known = [
    ...[...KOREAN_TO_ENGLISH].map(([name, artist]) => ({ name, artist, korean: [...name].length >= 3 })),
    ...db.artistsAtEnds(whole).map(({ name }) => ({ name: plain(name), artist: name, korean: false })),
  ];
  const fits = known.filter(({ name }) => [...name].length >= (/^[\x20-\x7e]+$/.test(name) ? 3 : 2) && name.length < whole.length && (whole.startsWith(name) || whole.endsWith(name)))
    .sort((a, b) => b.name.length - a.name.length || (a.artist < b.artist ? -1 : 1));
  const [best] = fits;
  return best ? { artist: best.artist, korean: best.korean, title: whole.startsWith(best.name) ? whole.slice(best.name.length) : whole.slice(0, -best.name.length) } : null;
}
```

### 단계 7. `server/search.ts`

**7.1 찾기**

<!-- find -->
```ts
import { GENRES, KOREAN_NAMES } from '../src/core/index.ts';
import type { GenreId, Taste } from '../src/core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import { GENRES, readIntent } from '../src/core/index.ts';
import type { Evidence, GenreId, Taste } from '../src/core/index.ts';
```

**7.2 찾기**

<!-- find -->
```ts
import type { SongRow } from './db.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { SongRow } from './db.ts';
import { artistNameOf, bothInPart, cutOff, evidenceOf, KOREAN_TO_ENGLISH, namesOfCredit, readingOf } from './search-intent.ts';
```

**7.3 찾기**

<!-- find -->
```ts

const KOREAN_TO_ENGLISH = new Map<string, string>();
const ENGLISH_TO_KOREAN = new Map<string, string>();
for (const [english, korean] of Object.entries(KOREAN_NAMES)) {
  const parts = korean.split(' ');
  const names = [korean, ...(parts.length <= 2 ? parts : [])].map(plain).filter((name) => [...name].length >= 2);
  for (const name of names) if (!KOREAN_TO_ENGLISH.has(name)) KOREAN_TO_ENGLISH.set(name, english);
  ENGLISH_TO_KOREAN.set(plain(english), plain(korean));
}

```

**바꾸기**

<!-- replace -->
```ts

```

**7.4 찾기**

<!-- find -->
```ts
function artistText(credit: string): string {
  const korean = credit.split(/\s(?:feat\.?|ft\.?|featuring|with|x|&|and)\s|[,;/&]/i)
    .map((part) => ENGLISH_TO_KOREAN.get(plain(part))).filter((name): name is string => name !== undefined);
  return [plain(credit), ...korean].join(' ');
}
```

**바꾸기**

<!-- replace -->
```ts
const artistText = (credit: string) => namesOfCredit(credit).join(' ');
```

**7.5 찾기**

<!-- find -->
```ts
  function localSongs(q: string, english: string | null = null): SongRow[] {
    const rows = db.searchSongs(searchWords(q), LOCAL_CANDIDATES);
    if (!english) return rows;
    const ids = new Set(rows.map((row) => row.id));
    return [...rows, ...db.searchSongs(searchWords(english), LOCAL_CANDIDATES).filter((row) => !ids.has(row.id))];
```

**바꾸기**

<!-- replace -->
```ts
  /** Stored songs that hold every word, and those a common word would crowd out: songs of exactly this title, songs of the artist of this name. */
  function localSongs(q: string, english: string | null = null): SongRow[] {
    const whole = plain(q);
    const rows = [
      ...db.searchSongs(searchWords(q), LOCAL_CANDIDATES), ...(english ? db.searchSongs(searchWords(english), LOCAL_CANDIDATES) : []),
      ...db.songsTitled(whole, 20), ...db.artistsNamed(artistNameOf(whole)).flatMap((artist) => db.songsOfArtist(artist.id)),
    ];
    return [...new Map(rows.map((row) => [row.id, row])).values()];
```

**7.6 찾기**

<!-- find -->
```ts
  /**
   * Songs that hold every word of the query come first; then the song itself before covers, remixes and the like
```

**바꾸기**

<!-- replace -->
```ts
  /**
   * When the query is a title with its artist (in any order), the songs that match both come first; when it is an artist, its songs.
   * Songs that hold every word of the query come first; then the song itself before covers, remixes and the like
```

**7.7 찾기**

<!-- find -->
```ts
  function rankSongs(q: string, rows: SongRow[], alternative?: string | null): SongBrief[] {
```

**바꾸기**

<!-- replace -->
```ts
  function rankSongs(q: string, rows: SongRow[], alternative: string | null, intent: string): SongBrief[] {
    const typed = plain(q);
```

**7.8 찾기**

<!-- find -->
```ts
      return best!;
```

**바꾸기**

<!-- replace -->
```ts
      const reading = readingOf(typed, row);
      const first = intent === 'both' ? reading.both || bothInPart(q, row) : intent === 'artist' ? reading.artist : intent === 'song' ? reading.song : 0;
      return [first ? 0 : 1, ...best!];
```

**7.9 찾기**

<!-- find -->
```ts

  async function search(q: string, mode: SearchMode, signal?: AbortSignal): Promise<SearchResponse> {
```

**바꾸기**

<!-- replace -->
```ts

  /** Nothing is said when nothing speaks for any reading. */
  const told = (evidence: Evidence) => (Object.values(evidence).some((listens) => listens > 0) ? { evidence } : {});

  /** The songs in the order of what the query is for, and what speaks for it. */
  function songsFor(q: string, rows: SongRow[], alternative: string | null) {
    const evidence = evidenceOf(q, rows, db.artistsNamed(artistNameOf(plain(q))).length > 0);
    return { songs: rankSongs(q, rows, alternative, readIntent(evidence).intent), ...told(evidence) };
  }

  async function search(q: string, mode: SearchMode, signal?: AbortSignal): Promise<SearchResponse> {
```

**7.10 찾기**

<!-- find -->
```ts
    const english = withEnglishArtists(q);
    const outsideQuery = english ?? q;
```

**바꾸기**

<!-- replace -->
```ts
    // A title and an artist without a space between them are looked for as two words. The services are asked that way only when
    // it is sure ("goosebumps" is no song of Goose): a long Korean name, or a stored song that fits.
    const named = withEnglishArtists(q);
    const cut = named === null ? cutOff(q, db) : null;
    const apart = cut && `${cut.title} ${cut.artist}`;
    const english = named ?? apart;
    const outsideQuery = named ?? (apart && (cut.korean || evidenceOf(q, localSongs(q, apart), false).both > 0) ? apart : q);
```

**7.11 찾기**

<!-- find -->
```ts
      return { songs: rankSongs(q, localSongs(q, english), english), artists: rankArtists(q, localArtists) };
```

**바꾸기**

<!-- replace -->
```ts
      return { ...songsFor(q, localSongs(q, english), english), artists: rankArtists(q, localArtists) };
```

**7.12 찾기**

<!-- find -->
```ts
      return { songs: rankSongs(q, rows, english), artists: [] };
```

**바꾸기**

<!-- replace -->
```ts
      return { ...songsFor(q, rows, english), artists: [] };
```

**7.13 찾기**

<!-- find -->
```ts
    return { songs: [], artists: rankArtists(q, found) };
```

**바꾸기**

<!-- replace -->
```ts
    const artists = rankArtists(q, found);
    // An artist that only the outside service knew counts as well, and so does what the song search has stored meanwhile.
    return { songs: [], artists, ...told(evidenceOf(q, localSongs(q, english), artists.some((a) => isNamed(a.name, plain(q))))) };
```

### 단계 8. `src/ui/search.ts`

**8.1 찾기**

<!-- find -->
```ts
import type { Api, SearchMode, SongBrief } from '../api/types';
```

**바꾸기**

<!-- replace -->
```ts
import type { Api, SearchMode, SearchResponse, SongBrief } from '../api/types';
import { mergeEvidence, readIntent } from '../core/intent';
```

**8.2 찾기**

<!-- find -->
```ts
const MAX_ARTIST_SONGS = 10;
```

**바꾸기**

<!-- replace -->
```ts
const MAX_ARTIST_SONGS = 10;
/** An artist was searched and fewer songs of it than this were found: its most listened songs are asked for. */
const FEW_SONGS = 3;
```

**8.3 찾기**

<!-- find -->
```ts
  let parts: Partial<Record<SearchMode, { songs: SongBrief[]; artists: { id: string; name: string }[] }>> = {};
  let waiting = new Set<SearchMode>();
```

**바꾸기**

<!-- replace -->
```ts
  let parts: Partial<Record<SearchMode, Pick<SearchResponse, 'songs' | 'artists' | 'evidence'>>> = {};
  /** More songs of the artist that was searched; null until they were asked for. */
  let extra: SongBrief[] | null = null;
  let waiting = new Set<SearchMode | 'more'>();
```

**8.4 찾기**

<!-- find -->
```ts
  function render(): void {
    const artists = unique(parts.artists?.artists ?? parts.local?.artists ?? []).slice(0, MAX_ARTISTS);
    const songs = unique(parts.songs?.songs ?? parts.local?.songs ?? []).slice(0, MAX_SONGS);
    rows = [
      ...artists.map(({ id, name }): Row => ({ key: `artist:${id}`, kind: 'artist', id, title: name, artist: '' })),
      ...songs.map(songRow),
    ];
```

**바꾸기**

<!-- replace -->
```ts
  /**
   * What the query is for decides the order (core/intent.ts): a song or a song with its artist: the songs first;
   * an artist: that artist, its songs, then other artists. Without evidence the artists stand first.
   */
  function render(): void {
    const artists = unique(parts.artists?.artists ?? parts.local?.artists ?? []).slice(0, MAX_ARTISTS);
    const evidence = mergeEvidence([parts.local?.evidence, parts.songs?.evidence, parts.artists?.evidence]);
    const { first } = readIntent(evidence);
    const isArtist = first === 'artists' && (evidence?.artist ?? 0) > 0 && artists.length > 0;
    const found = unique(parts.songs?.songs ?? parts.local?.songs ?? []);
    if (isArtist && found.length < FEW_SONGS && !waiting.size && extra === null) askMore(artists[0]!.id);
    const songs = unique([...found, ...(extra ?? [])]).slice(0, MAX_SONGS).map(songRow);
    const people = artists.map(({ id, name }): Row => ({ key: `artist:${id}`, kind: 'artist', id, title: name, artist: '' }));
    rows = first === 'songs' ? [...songs, ...people] : isArtist ? [people[0]!, ...songs, ...people.slice(1)] : [...people, ...songs];
```

**8.5 찾기**

<!-- find -->
```ts
    paint(busy ? SEARCHING : allFailed ? ([...failed.values()].every((code) => code === 'offline') ? FAILED_OFFLINE : FAILED) : NOTHING, busy);
```

**바꾸기**

<!-- replace -->
```ts
    paint(busy ? SEARCHING : allFailed ? ([...failed.values()].every((code) => code === 'offline') ? FAILED_OFFLINE : FAILED) : NOTHING, busy);
  }

  /** Only after everything else has answered, so that the first results come as fast as ever. */
  function askMore(artistId: string): void {
    const mine = controller;
    if (!mine) return;
    extra = [];
    waiting.add('more');
    const finish = (songs: SongBrief[]) => {
      if (mine !== controller) return;
      extra = songs;
      waiting.delete('more');
      render();
    };
    // What is there is enough when this fails.
    api.artistSongs(artistId, mine.signal).then(finish, () => finish([]));
```

**8.6 찾기**

<!-- find -->
```ts
    parts = {};
```

**바꾸기**

<!-- replace -->
```ts
    parts = {};
    extra = null;
```

### 단계 9. `test/fixtures/search-queries.json` (새 파일)

전체 내용:

<!-- new -->
```json
[
  { "q": "밤편지", "kind": "song", "song": ["밤편지", "IU"] },
  { "q": "봄날", "kind": "song", "song": ["봄날", "BTS"] },
  { "q": "삐삐", "kind": "song", "song": ["삐삐", "IU"] },
  { "q": "벚꽃 엔딩", "kind": "song", "song": ["벚꽃 엔딩", "버스커 버스커"] },
  { "q": "벚꽃엔딩", "kind": "song", "song": ["벚꽃 엔딩", "버스커 버스커"] },
  { "q": "사건의 지평선", "kind": "song", "song": ["사건의 지평선", "윤하"] },
  { "q": "주저하는 연인들을 위해", "kind": "song", "song": ["주저하는 연인들을 위해", "잔나비"] },
  { "q": "가시나", "kind": "song", "song": ["가시나", "SUNMI"] },
  { "q": "빨간 맛", "kind": "song", "song": ["빨간 맛", "Red Velvet"] },
  { "q": "퀸카", "kind": "song", "song": ["퀸카", "(G)I‐DLE"] },
  { "q": "Dynamite", "kind": "song", "song": ["Dynamite", "BTS"] },
  { "q": "hype boy", "kind": "song", "song": ["Hype boy", "NewJeans"] },
  { "q": "bohemian rhapsody", "kind": "song", "song": ["Bohemian Rhapsody", "Queen"] },
  { "q": "dancing queen", "kind": "song", "song": ["Dancing Queen", "ABBA"] },
  { "q": "smells like teen spirit", "kind": "song", "song": ["Smells Like Teen Spirit", "Nirvana"] },
  { "q": "someone like you", "kind": "song", "song": ["Someone Like You", "Adele"] },
  { "q": "africa", "kind": "song", "song": ["Africa", "Toto"] },
  { "q": "more than a feeling", "kind": "song", "song": ["More Than a Feeling", "Boston"] },

  { "q": "아이유", "kind": "artist", "artist": "IU" },
  { "q": "IU", "kind": "artist", "artist": "IU" },
  { "q": "방탄", "kind": "artist", "artist": "BTS" },
  { "q": "방탄소년단", "kind": "artist", "artist": "BTS" },
  { "q": "bts", "kind": "artist", "artist": "BTS" },
  { "q": "에스파", "kind": "artist", "artist": "aespa" },
  { "q": "뉴진스", "kind": "artist", "artist": "NewJeans" },
  { "q": "레드 벨벳", "kind": "artist", "artist": "Red Velvet" },
  { "q": "블핑", "kind": "artist", "artist": "BLACKPINK" },
  { "q": "콜드플레이", "kind": "artist", "artist": "Coldplay" },
  { "q": "잔나비", "kind": "artist", "artist": "잔나비" },
  { "q": "Queen", "kind": "artist", "artist": "Queen" },
  { "q": "Radiohead", "kind": "artist", "artist": "Radiohead" },
  { "q": "metallica", "kind": "artist", "artist": "Metallica" },
  { "q": "miles davis", "kind": "artist", "artist": "Miles Davis" },

  { "q": "밤편지 아이유", "kind": "both", "song": ["밤편지", "IU"] },
  { "q": "아이유 밤편지", "kind": "both", "song": ["밤편지", "IU"] },
  { "q": "iu 밤편지", "kind": "both", "song": ["밤편지", "IU"] },
  { "q": "아이유밤편지", "kind": "both", "song": ["밤편지", "IU"] },
  { "q": "밤편지아이유", "kind": "both", "song": ["밤편지", "IU"] },
  { "q": "방탄 봄날", "kind": "both", "song": ["봄날", "BTS"] },
  { "q": "봄날 방탄소년단", "kind": "both", "song": ["봄날", "BTS"] },
  { "q": "aespa supernova", "kind": "both", "song": ["Supernova", "aespa"] },
  { "q": "supernova 에스파", "kind": "both", "song": ["Supernova", "aespa"] },
  { "q": "creep radiohead", "kind": "both", "song": ["Creep", "Radiohead"] },
  { "q": "라디오헤드 creep", "kind": "both", "song": ["Creep", "Radiohead"] },
  { "q": "뉴진스 hype boy", "kind": "both", "song": ["Hype boy", "NewJeans"] },
  { "q": "newjeansditto", "kind": "both", "song": ["Ditto", "NewJeans"] },
  { "q": "queen bohemian rhapsody", "kind": "both", "song": ["Bohemian Rhapsody", "Queen"] },
  { "q": "someone like you adele", "kind": "both", "song": ["Someone Like You", "Adele"] },
  { "q": "레드벨벳 빨간 맛", "kind": "both", "song": ["빨간 맛", "Red Velvet"] },

  { "q": "karma police", "kind": "unsure", "first": "song", "song": ["Karma Police", "Radiohead"], "artist": "Karma Police" },
  { "q": "weekend", "kind": "unsure", "first": "song", "song": ["Weekend", "Mac Miller feat. Miguel"], "artist": "Weekend" },
  { "q": "dua lipa", "kind": "unsure", "first": "artist", "song": ["Dua Lipa", "Jack Harlow"], "artist": "Dua Lipa" },
  { "q": "post malone", "kind": "unsure", "first": "artist", "song": ["Post Malone", "Sam Feldt feat. RANI"], "artist": "Post Malone" },
  { "q": "the cure", "kind": "unsure", "first": "artist", "song": ["The Cure", "Lady Gaga"], "artist": "The Cure" },
  { "q": "boston", "kind": "unsure", "first": "artist", "song": ["Boston", "Augustana"], "artist": "Boston" }
]
```

### 단계 10. `test/server-search-intent.test.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// @vitest-environment node
/** What a search is for: 55 queries with the right answer (test/fixtures/search-queries.json), on the shipped songs, without internet. */
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { plain, plainTitle } from '../scripts/select.mjs';
import type { Bootstrap } from '../server/db.ts';
import { artistNameOf, bothInPart, cutOff, namesOfCredit, readingOf } from '../server/search-intent.ts';
import { createSearch } from '../server/search.ts';
import type { SearchService } from '../server/search.ts';
import { mergeEvidence, NO_EVIDENCE, readIntent } from '../src/core/index.ts';
import { addSong, aid, setup, sid } from './server-world.ts';
import type { Setup } from './server-world.ts';

interface Query { q: string; kind: 'song' | 'artist' | 'both' | 'unsure'; first?: 'song' | 'artist'; song?: [string, string]; artist?: string }
const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
const QUERIES = read<Query[]>('./fixtures/search-queries.json');

/** Songs that are not shipped, and the listens of those that decide (as ListenBrainz had them in December 2026, rounded). */
const EXTRA: [title: string, artist: string, listens: number][] = [
  ['Karma Police (cover)', 'Someone', 9_000_000], ['Cuba', 'Karma Police', 900], ['Weekend', 'Mac Miller feat. Miguel', 41_000], ['Prom', 'Weekend', 3000],
  ['Dua Lipa', 'Jack Harlow', 9600], ['Levitating', 'Dua Lipa', 900_000], ['Post Malone', 'Sam Feldt feat. RANI', 26_000], ['Circles', 'Post Malone', 800_000],
  ['The Cure', 'Lady Gaga', 35_000], ['Boys Don’t Cry', 'The Cure', 1_500_000], ['Boston', 'Augustana', 90_000], ['봄날', '다른 가수', 10],
  ['Dynamite', 'Taio Cruz', 5000], ['Bohemian Rhapsody', 'Some Orchestra', 100],
];
const LISTENS: Record<string, number> = {
  'Karma Police|Radiohead': 3_900_000, 'Creep|Radiohead': 2_900_000, 'More Than a Feeling|Boston': 700_000, 'Weekend|TAEYEON': 18_000, 'Dynamite|BTS': 90_000,
  '봄날|BTS': 22_000, '밤편지|IU': 2000, 'Bohemian Rhapsody|Queen': 4_000_000, 'Hype boy|NewJeans': 60_000,
};

async function store(): Promise<{ t: Setup; search: SearchService }> {
  const bootstrap = read<Bootstrap>('../server/data/bootstrap.json');
  const t = setup({ auto: true, bootstrap });
  EXTRA.forEach(([title, name, listens], i) => {
    const main = name.split(' feat. ')[0]!;
    const known = [...t.world.artistNames].find(([, other]) => other === main)?.[0] ?? aid(700 + i);
    t.world.artistNames.set(known, main);
    const song = addSong(t.world, 700 + i, 700 + i, { title, listens });
    Object.assign(song, { artist: name, artists: [{ id: known, name: main }] });
  });
  const ids = EXTRA.map((_, i) => sid(700 + i));
  await t.catalog.loadSongs(ids, 'user');
  await t.catalog.loadListens(ids, 'user');
  t.db.setListens(bootstrap.songs.map((s) => [s.id, LISTENS[`${s.title}|${s.artist}`] ?? 100] as const), t.clock.now());
  t.world.down = true; // from here on nothing but the store answers
  return { t, search: createSearch(t.catalog) };
}

let t: Setup;
let search: SearchService;
beforeAll(async () => { ({ t, search } = await store()); });

/** The answer with its reading, as src/ui/search.ts orders the two groups. */
async function firstRows(q: string) {
  const answer = await search.search(q, 'local');
  const { intent, first } = readIntent(mergeEvidence([answer.evidence]));
  return { intent, first, ...answer };
}
const isSong = ([title, artist]: [string, string]) => (s: { title: string; artist: string }) => plainTitle(s.title) === plain(title) && s.artist === artist;

describe('the reading of a query', () => {
  it('has at least 40 labelled queries of every kind, Korean and English', () => {
    expect(QUERIES.length).toBeGreaterThanOrEqual(40);
    for (const kind of ['song', 'artist', 'both', 'unsure']) expect(QUERIES.filter((x) => x.kind === kind).length).toBeGreaterThanOrEqual(5);
    expect(new Set(QUERIES.map((x) => x.q)).size).toBe(QUERIES.length);
  });

  it.each(QUERIES.map((x) => [x.q, x.kind, x] as const))('%s: %s', async (q, kind, want) => {
    const got = await firstRows(q);
    expect(got.intent).toBe(kind);
    if (kind === 'song' || kind === 'both') {
      expect(got.first).toBe('songs');
      expect(got.songs[0]).toSatisfy(isSong(want.song!));
    } else if (kind === 'artist') {
      expect(got.first).toBe('artists');
      expect(got.artists[0]!.name).toBe(want.artist);
      // Then the songs of that artist.
      expect(got.songs.length).toBeGreaterThan(0);
      expect(namesOfCredit(got.songs[0]!.artist)).toContain(plain(want.artist!));
    } else {
      expect(got.first).toBe(want.first === 'song' ? 'songs' : 'artists');
      expect(got.artists.map((a) => a.name)).toContain(want.artist);
      expect(got.songs.some(isSong(want.song!))).toBe(true);
    }
  });

  it('is the same whichever word comes first', async () => {
    for (const [a, b] of [['밤편지 아이유', '아이유 밤편지'], ['creep radiohead', 'radiohead creep'], ['hype boy 뉴진스', '뉴진스 hype boy']] as const) {
      const [x, y] = [await search.search(a, 'local'), await search.search(b, 'local')];
      expect(x.songs[0]).toEqual(y.songs[0]);
      expect(x.evidence!.both).toBe(y.evidence!.both);
    }
  });

  it('a title with a part of the name of its artist: that song first, but never before a song that is named so', async () => {
    const { t: own, search: mine } = await store();
    const add = async (n: number, title: string, artist: string, listens: number) => {
      own.world.down = false;
      own.world.artistNames.set(aid(n), artist);
      addSong(own.world, n, n, { title, listens });
      await own.catalog.loadSongs([sid(n)], 'user');
      await own.catalog.loadListens([sid(n)], 'user');
      own.world.down = true;
    };
    await add(800, 'Blinding Lights', 'The Weeknd', 900_000);
    await add(801, 'Take Five', 'Dave Brubeck Quartet', 80_000);
    await add(802, 'Dancing', 'Queen Someone', 9_000_000);
    await add(803, 'Fly', 'Epik High', 5000);
    for (const [q, title] of [['blinding lights weeknd', 'Blinding Lights'], ['weeknd blinding lights', 'Blinding Lights'], ['brubeck take five', 'Take Five'], ['에픽하이 fly', 'Fly'], ['dancing queen', 'Dancing Queen']] as const) {
      const answer = await mine.search(q, 'local');
      expect(readIntent(answer.evidence ?? null).first).toBe('songs');
      expect(answer.songs[0]!.title).toBe(title);
    }
    expect(bothInPart('wonderwall acoustic', { title: 'Wonderwall', artist: 'Acoustic Covers' })).toBe(false);
  });

  it('says nothing when nothing speaks for any reading', async () => {
    expect(await search.search('zzz qqq', 'local')).toEqual({ songs: [], artists: [] });
  });
});

describe('the parts of the reading', () => {
  it('one song: the title, the artist, both in any order, or the beginning', () => {
    const song = { title: '밤편지 (Through the Night)', artist: 'IU' };
    const at = (q: string) => Object.entries(readingOf(plain(q), song)).filter(([, yes]) => yes).map(([key]) => key);
    expect(at('밤편지')).toEqual(['song', 'songStart']);
    expect(at('아이유')).toEqual(['artist', 'artistStart']);
    expect(at('밤편지 IU')).toEqual(['both']);
    for (const q of ['아이유 밤편지', '밤편지아이유', 'iu밤편', '밤편 아이유']) expect(at(q)).toContain('both');
    expect(at('아이유 밤')).not.toContain('both'); // one letter of a title says too little
    expect(at('아이유 노래')).not.toContain('both');
  });

  it('knows short and Korean names', () => {
    expect(artistNameOf('방탄')).toBe('bts');
    expect(artistNameOf('라디오헤드')).toBe('radiohead');
    expect(artistNameOf('queen')).toBe('queen');
    expect(namesOfCredit('IU feat. SUGA')).toEqual(expect.arrayContaining(['iu', '아이유', 'suga']));
  });

  it('cuts a query without spaces where a known name stands at an end', () => {
    expect(cutOff('아이유밤편지', t.db)).toEqual({ artist: 'IU', title: '밤편지', korean: true });
    expect(cutOff('newjeansditto', t.db)).toMatchObject({ artist: 'NewJeans', title: 'ditto' });
    expect(cutOff('아이유 밤편지', t.db)).toBeNull();
    expect(cutOff('아이유', t.db)).toBeNull();
  });

  it('the more known one comes first; answers that come later add what they know', () => {
    const e = (part: Partial<typeof NO_EVIDENCE>) => ({ ...NO_EVIDENCE, ...part });
    expect(readIntent(e({ song: 5, artist: 9 }))).toEqual({ intent: 'unsure', first: 'artists' });
    expect(readIntent(e({ song: 9, artist: 5 }))).toEqual({ intent: 'unsure', first: 'songs' });
    expect(readIntent(e({ song: 9, artist: 5, both: 1 }))).toEqual({ intent: 'both', first: 'songs' });
    expect(readIntent(e({ songStart: 2, artistStart: 1 }))).toEqual({ intent: 'unsure', first: 'songs' });
    expect(readIntent(null)).toEqual({ intent: 'unsure', first: 'artists' });
    expect(readIntent(mergeEvidence([undefined, e({ song: 3 }), e({ artist: 7 })]))).toEqual({ intent: 'unsure', first: 'artists' });
  });
});

describe('what the services are asked', () => {
  it('one request each, as before; two words for a query without spaces only when that is sure', async () => {
    const { t: own, search: mine } = await store();
    own.world.down = false;
    const asked = async (q: string) => {
      const before = own.callsTo('recording-search').length;
      await mine.search(q, 'songs');
      const calls = own.callsTo('recording-search').slice(before);
      expect(calls).toHaveLength(1);
      return (calls[0]!.body as { query: string }[])[0]!.query;
    };
    expect(await asked('아이유밤편지')).toBe('밤편지 IU');
    expect(await asked('newjeansditto')).toBe('ditto NewJeans');
    expect(await asked('방탄 봄날')).toBe('BTS 봄날');
    expect(await asked('queensomething')).toBe('queensomething');
  });
});
```

### 단계 11. `test/ui-search-intent.test.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// @vitest-environment jsdom
/** The order of the result window follows what the query is for (core/intent.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import type { ArtistBrief, SearchMode, SearchResponse, SongBrief } from '../src/api/types';
import { NO_EVIDENCE, type Evidence } from '../src/core/intent';
import { createSearch } from '../src/ui/search';
import { artistId, fakeApi, flush, offline, songId, wait, type FakeApi } from './ui-stub';

const song = (n: number, title = `노래 ${n}`): SongBrief => ({ id: songId(n), title, artist: '가수' });
const artist = (n: number, name = `가수 ${n}`): ArtistBrief => ({ id: artistId(n), name, genres: [] });
const evidence = (part: Partial<Evidence>): Evidence => ({ ...NO_EVIDENCE, ...part });

let api: FakeApi;
let answers: Record<SearchMode, SearchResponse>;
const names = () => [...document.querySelectorAll('[role="option"] .search-title')].map((el) => el.textContent);
const selected = () => document.querySelector('[role="option"][aria-selected="true"] .search-title')!.textContent;
const search = async (text: string, ms = 1000) => {
  const input = document.querySelector('input')!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(ms);
};
const SONGS = [song(1), song(2), song(3)];
const ARTISTS = [artist(1), artist(2)];

beforeEach(() => {
  vi.useFakeTimers();
  api = fakeApi();
  answers = { local: { songs: SONGS, artists: ARTISTS }, songs: { songs: SONGS, artists: [] }, artists: { songs: [], artists: ARTISTS } };
  api.handlers.search = (_q, mode) => answers[mode];
  document.body.replaceChildren(createSearch({ api, noteFor: () => '', onPick: () => {} }));
});
afterEach(() => vi.useRealTimers());

const say = (e: Evidence) => { for (const mode of ['local', 'songs', 'artists'] as const) answers[mode] = { ...answers[mode], evidence: e }; };

describe('the order of the window', () => {
  it('a song, or a song with its artist: the songs first', async () => {
    say(evidence({ song: 5 }));
    await search('밤편지');
    expect(names()).toEqual(['노래 1', '노래 2', '노래 3', '가수 1', '가수 2']);
    expect(selected()).toBe('노래 1');
    say(evidence({ both: 5, artist: 9 }));
    await search('밤편지 아이유');
    expect(names()[0]).toBe('노래 1');
  });

  it('an artist: the artist, its songs, then other artists', async () => {
    say(evidence({ artist: 5 }));
    await search('아이유');
    expect(names()).toEqual(['가수 1', '노래 1', '노래 2', '노래 3', '가수 2']);
    expect(api.of('artistSongs')).toHaveLength(0);
  });

  it('both a song and an artist: both, the better known one first', async () => {
    say(evidence({ song: 9, artist: 5 }));
    await search('karma police');
    expect(names()[0]).toBe('노래 1');
    expect(names()).toContain('가수 1');
    say(evidence({ song: 5, artist: 9 }));
    await search('dua lipa');
    expect(names()[0]).toBe('가수 1');
    expect(names()).toContain('노래 1');
  });

  it('without evidence it is as before: the artists, then the songs', async () => {
    await search('무엇');
    expect(names()).toEqual(['가수 1', '가수 2', '노래 1', '노래 2', '노래 3']);
  });

  it('an answer that comes later adds what it knows; the highlighted row stays the same one', async () => {
    answers.local = { songs: SONGS, artists: ARTISTS, evidence: evidence({ song: 3 }) };
    answers.artists = { songs: [], artists: ARTISTS, evidence: evidence({ artist: 8 }) };
    await search('이름', 100);
    expect(names()[0]).toBe('노래 1');
    await wait(1000);
    expect(names()[0]).toBe('가수 1');
    expect(selected()).toBe('노래 1');
  });
});

describe('an artist with few known songs', () => {
  beforeEach(() => {
    answers = { local: { songs: [], artists: [] }, songs: { songs: [song(1)], artists: [] }, artists: { songs: [], artists: ARTISTS, evidence: evidence({ artist: 1 }) } };
  });

  it('gets its most listened songs once, after everything else has answered', async () => {
    api.handlers.artistSongs = () => [song(7), song(1), song(8)];
    api.hold.add('artistSongs');
    await search('새 가수');
    expect(names()).toEqual(['가수 1', '노래 1', '가수 2']);
    expect(document.querySelector<HTMLElement>('.search-more')!.hidden).toBe(false);
    expect(api.of('artistSongs').map((c) => c.args)).toEqual([[artistId(1)]]);
    api.open('artistSongs')[0]!.resolve();
    await flush();
    expect(names()).toEqual(['가수 1', '노래 1', '노래 7', '노래 8', '가수 2']);
    expect(document.querySelector<HTMLElement>('.search-more')!.hidden).toBe(true);
    expect(api.of('artistSongs')).toHaveLength(1);
  });

  it('keeps what there is when that fails, and stops when something else is typed', async () => {
    api.hold.add('artistSongs');
    await search('새 가수');
    api.open('artistSongs')[0]!.reject(offline);
    await flush();
    expect(names()).toEqual(['가수 1', '노래 1', '가수 2']);
    await search('새 가수 이름');
    const call = api.open('artistSongs')[0]!;
    await search('다른 말', 50);
    expect(call.signal.aborted).toBe(true);
  });
});

describe('the client', () => {
  const ask = (body: unknown) => createApiClient((async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })) as typeof fetch)
    .search('iu', 'local', new AbortController().signal);
  it('takes evidence with the right shape only', async () => {
    const answer = { songs: [], artists: [], evidence: evidence({ artist: 3 }) };
    await expect(ask(answer)).resolves.toEqual(answer);
    await expect(ask({ songs: [], artists: [] })).resolves.toEqual({ songs: [], artists: [] });
    for (const wrong of [{ artist: 3 }, 'x', evidence({ song: -1 })]) await expect(ask({ ...answer, evidence: wrong })).rejects.toMatchObject({ code: 'bad_response' });
  });
});
```

### 단계 12. `README.md`

**12.1 찾기**

<!-- find -->
```md
| 검색 | 전체 노래와 가수를 검색합니다. 한글 이름도 됩니다(예: 방탄, 아이유) |
```

**바꾸기**

<!-- replace -->
```md
| 검색 | 전체 노래와 가수를 검색합니다. 노래, 가수, 노래+가수 중 무엇을 찾는지 판정해 그에 맞는 결과를 먼저 보여 줍니다. 한글 이름도 됩니다(예: 방탄, 아이유) |
```

### 단계 13. `docs/2026-12-26-live-catalog-design.md`

**13.1 찾기**

<!-- find -->
```md
interface SearchResponse { songs: SongBrief[]; artists: ArtistBrief[] }
```

**바꾸기**

<!-- replace -->
```md
interface SearchResponse { songs: SongBrief[]; artists: ArtistBrief[]; evidence?: Evidence }  // evidence: 20장
```

**13.2 찾기**

<!-- find -->
```md
- 결과 창에는 가수 최대 3팀이 위에, 노래 최대 8곡이 아래에 나온다. 가수는 `가수`라고 표시한다. 가수를 고르면 창이 그 가수의 인기곡 10곡으로 바뀌고, 입력 칸에 가수 이름이 남는다.
```

**바꾸기**

<!-- replace -->
```md
- 결과 창에는 가수 최대 3팀과 노래 최대 8곡이 나온다. 무엇이 먼저인지는 검색 판정(20장)이 정한다. 가수는 `가수`라고 표시한다. 가수를 고르면 창이 그 가수의 인기곡 10곡으로 바뀌고, 입력 칸에 가수 이름이 남는다.
```

**13.3 찾기**

<!-- find -->
```md
- **측정 (공개 계정 하나):** 올해 349번 172곡 → 4초, 장르·연도 98.6%. 전체는 통계로 66,555번(1,000곡) 10초, 63%. 통계 없이 10,000번(3,481곡)을 세면 32초, 51%.

```

**바꾸기**

<!-- replace -->
```md
- **측정 (공개 계정 하나):** 올해 349번 172곡 → 4초, 장르·연도 98.6%. 전체는 통계로 66,555번(1,000곡) 10초, 63%. 통계 없이 10,000번(3,481곡)을 세면 32초, 51%.

## 20. 검색 판정 (2026-12-26)

구현 지시서: `docs/impl/v2/4-search-intent.md`. 근거는 `server/search-intent.ts`, 판정은 `src/core/intent.ts`(서버와 화면이 함께 씀).

- **근거(`Evidence`):** 찾은 노래마다 띄어쓰기를 없앤 검색어가 제목과 같은지(`song`), 가수 이름과 같은지(`artist`), 한쪽 끝이 가수 이름이고 나머지가 제목이나 제목의 앞부분(2자 이상)인지(`both`), 앞부분만 맞는지(`songStart`, `artistStart`)를 본다. 값은 맞는 노래의 청취 수 중 가장 큰 것이다. 커버·리믹스는 `song`에 넣지 않는다.
- **판정:** `both` → 노래+가수. `song`과 `artist`가 함께면 큰 쪽이 먼저. 하나만 있으면 그것. 없으면 앞부분 일치가 큰 쪽. 세 답(`local`, `songs`, `artists`)의 근거는 항목마다 큰 값으로 합친다.
- **순서:** 노래·노래+가수·노래가 큰 쪽 → 노래, 가수. 가수 → 그 가수, 그 가수의 노래, 다른 가수.
- **띄어쓰기 없는 검색어:** 아는 가수 이름이 한쪽 끝에 있으면 둘로 나눠 저장된 노래를 찾는다. 외부에는 3자 이상 한글 이름이거나 저장된 노래로 확인됐을 때만 나눠서 묻는다. 검색 하나의 외부 요청 수는 전과 같다.
- **이름:** `KOREAN_NAMES`에 더해 줄임말과 한글 이름(`방탄`, `블핑`, `라디오헤드` 등)을 `search-intent.ts`에 둔다. 저장된 검색 글에는 넣지 않으므로 DB를 다시 만들지 않는다.
- **정확도 (정답이 있는 검색어 55개, 실제 서비스):** 첫 줄이 맞은 것 27 → 53. 노래 10→17/18, 가수 13→15/15, 노래+가수 1→16/16, 겹치는 이름 3→5/6. 저장된 노래 검색은 중앙값 3ms → 7ms.

```

### 단계 14. `docs/2026-12-26-work-log.md`

**14.1 찾기**

<!-- find -->
```md
- 바뀐 기존 테스트 1개: `ui-connect.test.ts`의 연동 해제 문구.

```

**바꾸기**

<!-- replace -->
```md
- 바뀐 기존 테스트 1개: `ui-connect.test.ts`의 연동 해제 문구.

---

## 검색 판정 (2026-12-26)

지시서: `docs/impl/v2/4-search-intent.md`. 규칙: 설계 문서 20장.

- 새 파일: `src/core/intent.ts`, `server/search-intent.ts`, `test/fixtures/search-queries.json`, 테스트 `server-search-intent`, `ui-search-intent`.
- 고친 파일: `server/{search,db}.ts`, `src/core/index.ts`, `src/api/{types,client}.ts`, `src/ui/search.ts`.
- 기존 테스트는 바꾸지 않았다. 근거가 하나도 없으면 답에 `evidence`가 없고 순서도 전과 같다(가수 먼저).
- 남은 것: 영어 제목으로만 아는 한국 노래(`through the night`)는 찾지 못한다. `봄날`은 청취 수 자료 때문에 다른 가수의 노래가 먼저 나온다.

```

### 단계 15. `docs/backlog.md`

**15.1 찾기**

<!-- find -->
```md
- **검색 판정 개선: 노래 / 가수 / 노래 + 가수** (2026-12-26 요청). 검색어가 셋 중 무엇인지 먼저 판정하고, 그에 맞게 결과를 보여 준다.
  1. 노래를 검색한다: 제목이 맞는 노래를 먼저.
  2. 가수를 검색한다: 그 가수와 그 가수의 노래를 먼저.
  3. 노래 + 가수를 검색한다(예: `밤편지 아이유`, `아이유 밤편지`): 제목과 가수가 둘 다 맞는 노래를 먼저. 순서가 바뀌어도 같게.
  - 지금: 종류를 따로 판정하지 않는다. 항상 가수 최대 3팀을 위에, 노래 최대 8곡을 아래에 보여 주고, 노래는 제목과 가수가 얼마나 맞는지로 줄 세운다(`server/search.ts`의 `rankSongs`, `namesQuery`).
  - 시작 전에 정할 것: 제목과 가수 이름이 같을 때(예: `karma police`는 노래이면서 밴드 이름) 무엇을 먼저 보일지, 판정이 애매하면 지금처럼 둘 다 보일지, 한글·영문 이름(방탄, BTS)과 띄어쓰기 없는 검색어를 어떻게 나눌지.
  - 확인할 것: 외부 검색은 최대 10개만 주므로 노래 + 가수는 나눠서 찾아야 할 수 있다. 요청 간격(호스트당 1.1초)을 지키면서 느려지지 않게 한다. 세 종류마다 정답이 있는 검색어 목록으로 전후를 비교한다.
```

**바꾸기**

<!-- replace -->
```md
- **검색 판정 개선: 노래 / 가수 / 노래 + 가수** (완료, 2026-12-26): 검색어 55개로 첫 줄 정확도 27 → 53. 설계 문서 20장, [impl/v2/4-search-intent.md](impl/v2/4-search-intent.md).
```

### 단계 16. `docs/user-guide.md`

**16.1 찾기**

<!-- find -->
```md
**검색** (맨 위)
```

**바꾸기**

<!-- replace -->
```md
**검색** (맨 위)
- **무엇을 찾는지 먼저 판정합니다.** 노래 제목이면 제목이 맞는 노래가 먼저, 가수면 그 가수와 그 가수의 노래가 먼저, 노래+가수면(`밤편지 아이유`, `아이유 밤편지`, `아이유밤편지` 모두 같음) 둘 다 맞는 노래가 먼저 나옵니다. 노래이면서 가수 이름이거나(`karma police`, `dua lipa`) 판정이 애매하면 둘 다 보여 주고 더 많이 들은 쪽을 먼저 둡니다.
- 가수를 찾았는데 아는 노래가 3곡보다 적으면 그 가수의 인기곡을 더 받아 붙입니다.
```

## 7. 확인

```bash
npx tsc --noEmit          # 출력 없음
npm test                  # 1215 + 새 72 = 1287 통과(3번 지시서가 더한 테스트는 따로 더한다). 바꾼 기존 테스트는 없다
npm run build             # built
```

시간을 재는 테스트 2개(`core-real-data`, `ui-layout-pools`)는 컴퓨터가 바쁘면 시간 초과로 실패할 수 있다. 그때는 그 파일만 다시 돌린다.

서버 띄우기와 끄기:

```bash
D=$(mktemp -d); PORT=5402 DATA_DIR=$D node --disable-warning=ExperimentalWarning server/index.ts > $D/log 2>&1 & P=$!
# … 확인 …
kill $P
```

브라우저: `밤편지` → 첫 줄 밤편지(IU). `아이유` → IU, 그 아래 IU의 노래. `밤편지 아이유`, `아이유 밤편지`, `아이유밤편지` → 모두 첫 줄 밤편지(IU). `karma police` → 첫 줄 Radiohead의 노래. 콘솔 오류 0.

## 8. 하지 말 것

- 외부 요청을 늘리거나 간격을 줄이지 않는다.
- `KOREAN_NAMES`에 이름을 더하지 않는다(DB를 다시 만들어야 한다).
- 늦게 온 답으로 강조된 줄을 옮기지 않는다.

## 9. 알려진 한계와 겹치는 곳

- 영어 제목으로만 아는 한국 노래(`through the night`)는 찾지 못한다.
- `MORE_NAMES`에 없는 한글 가수 이름은 외부 가수 검색이 별명으로 찾을 때만 된다.
- 3, 5, 6번 지시서와 함께 고치는 파일은 `src/core/index.ts`(export 줄)와 문서뿐이다.
