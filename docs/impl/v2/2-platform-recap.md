# 2. 연결한 플랫폼의 리캡

작성일 2026-12-26. 먼저 적용할 지시서: 1번(`찾기` 글이 1번을 적용한 뒤의 코드다).

## 1. Sonnet에게

1. **git 쓰기 금지.** commit, push, branch, PR은 사용자가 한다.
2. **개인정보 금지.** 이름, 이메일, 사용자 이름, 태어난 해를 요청, 로그, 코드에 넣지 않는다.
3. **외부 서비스 예절.** 호스트마다 1.1초(iTunes 3.1초)에 한 번. 봇 확인 페이지는 우회하지 않는다. 자동 테스트는 인터넷을 쓰지 않는다.
4. 새 의존성, 다운로드, 로고는 쓰지 않는다.
5. 확인용 서버는 포트 **5402**와 임시 `DATA_DIR`로 띄우고 **그 pid만** 끈다. 5173은 사용자가 쓴다. 테스트 브라우저는 `--mute-audio`로 띄운다.
6. **순서:** v2 지시서는 1 → 6 순서로 적용한다. 자리는 줄 번호가 아니라 `찾기` 글로 찾는다. `찾기` 글이 한 번이 아니면 멈추고, 앞 지시서가 바꾼 것인지 본 뒤 뜻을 지키는 가장 작은 변경을 하고 작업 로그에 적는다.
7. 아래 코드는 시제품에서 옮긴 것이다. 고쳐 쓰지 말고 그대로 넣는다. 정해지지 않은 것은 없다.

## 2. 요청과 끝났을 때 참이어야 하는 것

> recap 은 음악 플랫폼에서 api 를 연결했을때 그 플랫폼 api 로 받는 정보를 기반으로 recap 을 제공해줘.

- [ ] ListenBrainz를 연결하면 `리캡 보기`가 ListenBrainz가 알려 준 것만 세고, 그 이름을 적는다. 이 앱에서 누른 노래는 넣지 않는다.
- [ ] 연결하지 않으면 리캡이 전과 똑같다.
- [ ] 기간 `이번 달`·`올해`·`전체`, 처음은 `올해`.
- [ ] 우리 노래 모음에 없는 노래도 센다.
- [ ] 받는 동안 진행을 보이고, 다 세지 못했으면 어디까지인지 적는다. 장르와 시대는 몇 %를 알았는지 적는다.
- [ ] `새로 받기`가 있다. `연동 해제`·`기록 지우기`·`프로필 삭제`가 받아 둔 리캡을 지운다.
- [ ] 서버는 사용자 이름과 기록을 저장하지도 로그에 남기지도 않는다.

## 3. 결정과 이유

**통계 주소 확인 (2026-12-26):** `api.listenbrainz.org/1/stats/user/<이름>/recordings`는 전에 봇 확인 페이지를 줬지만 이번에는 200 JSON을 줬다(`count=1000` 한 번에 86KB, 2초). 노래마다 횟수, 가수 id, 앨범이 있고 합계가 들은 기록을 직접 센 값(349)과 같았다. 통계가 없으면 204다. 다시 막힐 수 있으므로 대신할 방법을 함께 둔다.

| 항목 | 결정 | 이유 |
|---|---|---|
| 자료 | ① 통계(노래 1,000곡까지) ② 못 쓰면 들은 기록을 1,000번씩 최대 10번 | 통계는 요청 1번으로 정확하다. 기록 세기는 1만 번에 32초 |
| 통계를 쓰는 조건 | 기간의 시작이 맞고, 7일 안에 계산됐거나 그 뒤로 들은 것이 없을 때(기록 1개만 확인) | ListenBrainz는 듣지 않는 사용자의 통계를 다시 계산하지 않는다 |
| 막혔을 때 | 통계 주소만 10분 쉰다(`area: 'stats'`). 우회하지 않는다 | 전체를 쉬게 하면 추천까지 멈춘다 |
| 연달아 같은 곡 | 모두 센다 | 플랫폼의 숫자와 같아야 한다 |
| 같은 노래 | `trackKey`(제목 + 주 가수)가 같으면 한 곡 | 리마스터가 나뉘지 않는다 |
| 장르·시대 | 많이 들은 500곡을 노래 정보(④, 최대 5번)로. 노래 id가 없으면 저장된 노래에서 이름으로(100곡까지) | 태그와 연도는 MusicBrainz 것이다. 저장된 것은 다시 묻지 않는다 |
| 진행 | 서버가 1초 안에 답하고 화면이 다시 묻는다. 8초 묻지 않으면 멈춘다 | 창을 닫으면 요청도 끝난다 |
| 저장 | 브라우저 `tune:recap`에 Top 10과 숫자만. 6시간은 다시 묻지 않고 30일 뒤 버린다 | 통계는 하루 한 번쯤 바뀐다. 서버에는 사용자 정보가 없다 |
| 기간의 시작 | UTC 0시 | ListenBrainz 통계와 같다 |

**측정 (공개 계정 하나):** 올해 349번·172곡: 4초, 장르와 연도를 아는 비율 98.6%. 전체, 통계: 66,555번(1,000곡) 10초, 63%. 전체, 기록 세기: 10,000번(3,481곡) 32초, 51%.

**화면 글(정확히):** `src/ui/recap.ts`의 `PLATFORM_RECAP_TEXTS`에 있다.

## 4. 지금 있는 것

- `src/ui/recap.ts` `createRecapView({ read, returnTo })`, `src/core/recap.ts` `listenRecap()`, `rows()`, `tally()`.
- `server/connect.ts` `CONNECT_MESSAGES`, `ConnectError`, `trackKey`. `server/upstream.ts`의 `blockedUntil`, `failHost`.
- `src/ui/app.ts` `link`, `changeLink()`, `clearHistory()`, `forget()`.

## 5. 바꿀 파일

| 파일 | 종류 |
|---|---|
| `src/core/index.ts` | 수정 |
| `src/core/recap.ts` | 수정 |
| `src/api/client.ts` | 수정 |
| `src/api/types.ts` | 수정 |
| `server/config.ts` | 수정 |
| `server/index.ts` | 수정 |
| `server/platform-recap.ts` | 새 파일 |
| `server/routes.ts` | 수정 |
| `server/upstream.ts` | 수정 |
| `src/ui/app.ts` | 수정 |
| `src/ui/connect.ts` | 수정 |
| `src/ui/platform-recap.ts` | 새 파일 |
| `src/ui/recap-store.ts` | 새 파일 |
| `src/ui/recap.css` | 수정 |
| `src/ui/recap.ts` | 수정 |
| `src/ui/storage.ts` | 수정 |
| `test/server-platform-recap.test.ts` | 새 파일 |
| `test/ui-connect.test.ts` | 수정 |
| `test/ui-platform-recap.test.ts` | 새 파일 |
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
export { listenRecap, RECAP_KINDS, RECAP_SIZE } from './recap.ts';
export type { Recap, RecapKind, RecapRow } from './recap.ts';
```

**바꾸기**

<!-- replace -->
```ts
export { listenRecap, playedRecap, RECAP_KINDS, RECAP_SIZE } from './recap.ts';
export type { PlayedSong, Recap, RecapKind, RecapRow } from './recap.ts';
```

### 단계 2. `src/core/recap.ts`

**2.1 찾기**

<!-- find -->
```ts
    albums: rows(byAlbum.entries(), counted, recent),
  };
}

```

**바꾸기**

<!-- replace -->
```ts
    albums: rows(byAlbum.entries(), counted, recent),
  };
}

/** A song with the number of its listens, as a music platform reports it. */
export interface PlayedSong {
  title: string;
  /** The credit as it came. */
  artist: string;
  /** Credited artists, the main one first; `id` null when the platform does not say. */
  artists: readonly { id: string | null; name: string }[];
  album: string | null;
  count: number;
  /** Bigger = heard later: decides ties. */
  last: number;
  /** From the catalog; null or empty when unknown. */
  releaseDate: string | null;
  vector: TagVector;
}

/** The recap of a platform's songs: every listen counts, also the same song twice in a row, as on the platform. */
export function playedRecap(songs: readonly PlayedSong[]): { recap: Recap; genreShare: number; eraShare: number } {
  const counted = songs.reduce((s, song) => s + song.count, 0);
  const nameKey = (name: string) => name.normalize('NFKC').trim().toLowerCase();
  // An artist that has an id somewhere is the same one where only the name came.
  const idOfName = new Map(songs.flatMap((song) => song.artists.flatMap((a) => (a.id ? [[nameKey(a.name), a.id] as const] : []))));
  const keyOf = (artist: { id: string | null; name: string }) => artist.id ?? idOfName.get(nameKey(artist.name)) ?? nameKey(artist.name);

  const bySong = tally(), byArtist = tally(), byAlbum = tally(), byEra = tally(), byGenre = tally();
  for (const song of [...songs].sort((a, b) => a.last - b.last)) {
    const { count, last } = song;
    const main = song.artists[0] ?? { id: null, name: song.artist };
    const mainKey = keyOf(main);
    bySong.add(`${song.title.trim().toLowerCase()}|${mainKey}`, song.title, song.artist, last, count);
    for (const [key, name] of new Map(song.artists.map((a) => [keyOf(a), a.name.trim()]))) {
      if (name !== '' && !/^\[unknown\]$/i.test(name)) byArtist.add(key, name, null, last, count);
    }
    const album = song.album?.trim();
    if (album) byAlbum.add(`${album.toLowerCase()}|${mainKey}`, album, main.name, last, count);
    const era = eraOf(song.releaseDate);
    if (era !== null) byEra.add(era, ERAS.find((e) => e.id === era)!.label, null, last, count);
    const fits = genresOf(song.vector).map((genre) => ({ genre, fit: genreFit(genre, song.vector) }));
    const fitSum = fits.reduce((s, f) => s + f.fit, 0);
    for (const { genre, fit } of fits) byGenre.add(genre, GENRES.find((g) => g.id === genre)!.label, null, last, (count * fit) / fitSum);
  }
  const genreAt = (e: Entry) => GENRES.findIndex((g) => g.id === e.key);
  const eraAt = (e: Entry) => ERAS.findIndex((x) => x.id === e.key);
  const eras = byEra.entries(), genres = byGenre.entries();
  const [genreSum, eraSum] = [sum(genres), sum(eras)];
  return {
    recap: {
      total: counted, counted,
      artists: rows(byArtist.entries(), counted, recent),
      songs: rows(bySong.entries(), counted, recent),
      genres: rows(genres, genreSum, (a, b) => genreAt(a) - genreAt(b)),
      eras: rows(eras, eraSum, (a, b) => eraAt(a) - eraAt(b)),
      albums: rows(byAlbum.entries(), counted, recent),
    },
    genreShare: counted > 0 ? Math.min(1, genreSum / counted) : 0,
    eraShare: counted > 0 ? Math.min(1, eraSum / counted) : 0,
  };
}

```

### 단계 3. `src/api/client.ts`

**3.1 찾기**

<!-- find -->
```ts
import { GENRES, RELATION_KINDS } from '../core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import { GENRES, RECAP_KINDS, RECAP_SIZE, RELATION_KINDS } from '../core/index.ts';
```

**3.2 찾기**

<!-- find -->
```ts
import { ID_PATTERN } from './types.ts';
import type { ImportedListen, ImportRequest, ImportResponse, PreviewResponse } from './types.ts';
```

**바꾸기**

<!-- replace -->
```ts
import { ID_PATTERN, RECAP_PERIODS } from './types.ts';
import type { ImportedListen, ImportRequest, ImportResponse, PlatformRecap, PreviewResponse, RecapAnswer, RecapRequest } from './types.ts';
```

**3.3 찾기**

<!-- find -->
```ts

// ---- The client ---------------------------------------------------------------
```

**바꾸기**

<!-- replace -->
```ts

const isShare = (v: unknown): v is number => isNumber(v) && v >= 0 && v <= 1 + 1e-9;
const isRecapRow = (v: unknown) => isObject(v) && isString(v.key) && isString(v.label) && (v.sub === null || isString(v.sub)) && isNumber(v.count) && v.count > 0 && isShare(v.share);

/** A platform's recap with the right shape, from the server or from what is stored (recap-store.ts); null otherwise. */
export function readPlatformRecap(value: unknown): PlatformRecap | null {
  if (!isObject(value) || !(RECAP_PERIODS as readonly unknown[]).includes(value.period) || (value.source !== 'stats' && value.source !== 'listens')) return null;
  const { recap } = value;
  if (!isObject(recap) || !isCount(recap.total) || !isCount(recap.counted) || !isCount(value.songs) || typeof value.capped !== 'boolean'
    || typeof value.degraded !== 'boolean' || !isShare(value.genreShare) || !isShare(value.eraShare) || !(value.updatedAt === null || isNumber(value.updatedAt))) return null;
  if (!RECAP_KINDS.every((kind) => { const rows = recap[kind]; return Array.isArray(rows) && rows.length <= RECAP_SIZE && rows.every(isRecapRow); })) return null;
  return value as unknown as PlatformRecap;
}

function recapAnswer(value: unknown): RecapAnswer {
  if (!isObject(value)) throw bad();
  if (value.done === false && (value.step === 'stats' || value.step === 'listens' || value.step === 'songs') && isCount(value.counted)) {
    return { done: false, step: value.step, counted: value.counted };
  }
  const recap = value.done === true ? readPlatformRecap(value.recap) : null;
  if (!recap) throw bad();
  return { done: true, recap };
}

// ---- The client ---------------------------------------------------------------
```

**3.4 찾기**

<!-- find -->
```ts
    },
  };
```

**바꾸기**

<!-- replace -->
```ts
    },
    platformRecap(request: RecapRequest, signal) {
      return call(`/api/connect/${encodeURIComponent(request.platform)}/recap`,
        { method: 'POST', body: { user: request.user, period: request.period } }, signal, recapAnswer);
    },
  };
```

### 단계 4. `src/api/types.ts`

**4.1 찾기**

<!-- find -->
```ts
import type { CoListen, GenreId, GenreSongs, Relation, Song, Taste } from '../core/index.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { CoListen, GenreId, GenreSongs, Recap, Relation, Song, Taste } from '../core/index.ts';
```

**4.2 찾기**

<!-- find -->
```ts
  importListens?(request: ImportRequest, signal: AbortSignal): Promise<ImportResponse>;
```

**바꾸기**

<!-- replace -->
```ts
  importListens?(request: ImportRequest, signal: AbortSignal): Promise<ImportResponse>;
  /** POST /api/connect/<platform>/recap. Optional so that fakes without it still fit; the recap then counts the listens of this app. */
  platformRecap?(request: RecapRequest, signal: AbortSignal): Promise<RecapAnswer>;
```

**4.3 찾기**

<!-- find -->
```ts
  degraded: boolean;
}

```

**바꾸기**

<!-- replace -->
```ts
  degraded: boolean;
}

/** The periods of a platform's recap: this month, this year, everything. Months and years begin at 0:00 UTC, as on ListenBrainz. */
export const RECAP_PERIODS = ['month', 'year', 'all'] as const;
export type RecapPeriod = (typeof RECAP_PERIODS)[number];
/** POST /api/connect/<platform>/recap with the body { user, period }. Nothing about the user is stored on the server. */
export interface RecapRequest { platform: LinkPlatform; user: string; period: RecapPeriod }

/** What a platform reported about one period (docs/impl/v2/2-platform-recap.md). */
export interface PlatformRecap {
  period: RecapPeriod;
  /** stats: the platform's own statistics. listens: the listens themselves, counted here. */
  source: 'stats' | 'listens';
  /** The Top 10 lists. total and counted are the listens that were counted. */
  recap: Recap;
  /** Different songs that were counted. */
  songs: number;
  /** There is more than was counted: only the most played 1,000 songs (stats) or the latest 10,000 listens (listens). */
  capped: boolean;
  /** Share of the listens (0..1) whose song has a genre, and a release year. */
  genreShare: number;
  eraShare: number;
  /** When the platform calculated its statistics (epoch ms); null for counted listens. */
  updatedAt: number | null;
  /** Tags and years of some songs could not be looked up now. */
  degraded: boolean;
}
/** Counting can take a while: until it is done the answer is how far it is, and the screen asks again. */
export type RecapAnswer =
  | { done: true; recap: PlatformRecap }
  | { done: false; step: 'stats' | 'listens' | 'songs'; counted: number };

```

### 단계 5. `server/config.ts`

**5.1 찾기**

<!-- find -->
```ts
export const IMPORT_DEADLINE_MS = 30_000;

```

**바꾸기**

<!-- replace -->
```ts
export const IMPORT_DEADLINE_MS = 30_000;

// The recap of a connected platform (docs/impl/v2/2-platform-recap.md). No table, no stored user.
/** Most played songs asked for with the one request for the statistics (what ListenBrainz gives at most). */
export const RECAP_TOP_SONGS = 1000;
/** Statistics calculated longer ago than this are used only when no listen is newer; otherwise the listens are counted. */
export const RECAP_STATS_AGE_MS = 7 * DAY;
/** Without statistics: listens per request, and requests at most. Together the most listens that are counted (10,000). */
export const RECAP_PAGE = 1000;
export const RECAP_PAGES = 10;
/** Most played songs whose tags and release year are looked up (100 per request, stored ones are not asked for again). */
export const RECAP_LOOKUPS = 500;
/** Songs without an id that are looked for in the store by title and artist. */
export const RECAP_MATCHES = 100;
/** One question of the screen is answered after this long at the latest, with the progress. */
export const RECAP_WAIT_MS = 1000;
/** Nobody asked for this long: the counting stops. */
export const RECAP_IDLE_MS = 8000;
/** The counting ends after this long, with what has come. */
export const RECAP_DEADLINE_MS = 90_000;
/** Recaps counted at the same time (a person who tries all periods leaves some behind until they are idle). */
export const RECAP_JOBS = 6;

```

### 단계 6. `server/index.ts`

**6.1 찾기**

<!-- find -->
```ts
import type { Bootstrap } from './db.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { Bootstrap } from './db.ts';
import { createRecapService } from './platform-recap.ts';
```

**6.2 찾기**

<!-- find -->
```ts
  covers, cache, connect: createConnectService({ catalog, upstream }),
```

**바꾸기**

<!-- replace -->
```ts
  covers, cache, connect: createConnectService({ catalog, upstream }), recaps: createRecapService({ catalog, upstream }),
```

### 단계 7. `server/platform-recap.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// The recap of a connected ListenBrainz account (docs/impl/v2/2-platform-recap.md): the platform's own statistics when they are
// there, otherwise the public listens counted here. Nothing about the user is stored or logged; a count that is under way is
// kept in memory until it is fetched or nobody asks for it any more.
import { chooseTags, mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import type { PlatformRecap, RecapAnswer, RecapPeriod } from '../src/api/types.ts';
import { ID_PATTERN } from '../src/api/types.ts';
import { playedRecap, vectorizeTags } from '../src/core/index.ts';
import type { PlayedSong, Song } from '../src/core/index.ts';
import type { Catalog } from './catalog.ts';
import {
  LB, RECAP_DEADLINE_MS, RECAP_IDLE_MS, RECAP_JOBS, RECAP_LOOKUPS, RECAP_MATCHES, RECAP_PAGE, RECAP_PAGES, RECAP_STATS_AGE_MS, RECAP_TOP_SONGS, RECAP_WAIT_MS,
} from './config.ts';
import { CONNECT_MESSAGES, ConnectError, trackKey } from './connect.ts';
import type { SongRow, StoredTags } from './db.ts';
import { withAlbumTags } from './evidence.ts';
import { UpstreamError } from './upstream.ts';
import type { Upstream } from './upstream.ts';

/** One song as the platform reports it, with the number of its listens. */
export interface Played {
  id: string | null; title: string; artist: string; artists: { id: string | null; name: string }[]; album: string | null; count: number; last: number;
}

export interface RecapService {
  /** The recap, or how far the counting is. The same question again goes on waiting for the same count. */
  recap(user: string, period: RecapPeriod, signal: AbortSignal): Promise<RecapAnswer>;
}

export interface RecapOptions {
  catalog: Catalog;
  upstream: Upstream;
  /** Resolves after `ms`, or at once when the signal aborts; tests give their own. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);
const badAnswer = (what: string) => new UpstreamError('bad-response', `bad-response: ${what}`);

const RANGES: Record<RecapPeriod, string> = { month: 'this_month', year: 'this_year', all: 'all_time' };
/** When the period began, in seconds: months and years begin at 0:00 UTC, as in the statistics of ListenBrainz. */
export function periodStart(period: RecapPeriod, now: number): number {
  const at = new Date(now);
  if (period === 'all') return 0;
  return Date.UTC(at.getUTCFullYear(), period === 'month' ? at.getUTCMonth() : 0, 1) / 1000;
}

/** Credited artists of a row: names with ids, else the one name of the credit without its guests. */
function creditsOf(artists: unknown, ids: unknown, credit: string): Played['artists'] {
  const listed = (Array.isArray(artists) ? artists as unknown[] : []).flatMap((a) => {
    const name = isRecord(a) ? text(a.artist_credit_name) : null;
    return name ? [{ id: isRecord(a) && isId(a.artist_mbid) ? a.artist_mbid : null, name }] : [];
  });
  if (listed.length > 0) return listed;
  const known = Array.isArray(ids) ? (ids as unknown[]).filter(isId) : [];
  return [{ id: known.length === 1 ? known[0]! : null, name: mainArtist(credit) }];
}

export interface Stats { songs: Played[]; total: number; from: number; updatedAt: number }
/** GET LB/stats/user/<name>/recordings. Null for a user without statistics (204) or an answer without the times that say what it is about. */
export function parseStats(answer: unknown): Stats | null {
  if (answer === null) return null;
  if (!isRecord(answer) || !isRecord(answer.payload) || !Array.isArray(answer.payload.recordings)) throw badAnswer('statistics');
  const { payload } = answer;
  if (!Number.isFinite(payload.last_updated) || !Number.isFinite(payload.from_ts)) return null;
  const rows = payload.recordings as unknown[];
  const songs = rows.flatMap((row, i): Played[] => {
    if (!isRecord(row) || !Number.isSafeInteger(row.listen_count) || (row.listen_count as number) <= 0) return [];
    const [title, artist] = [text(row.track_name), text(row.artist_name)];
    if (!title || !artist) return [];
    // The statistics do not say when a song was heard: ties keep the order of the platform.
    return [{
      id: isId(row.recording_mbid) ? row.recording_mbid : null, title, artist, artists: creditsOf(row.artists, row.artist_mbids, artist),
      album: text(row.release_name), count: row.listen_count as number, last: rows.length - i,
    }];
  });
  const total = Number.isSafeInteger(payload.total_recording_count) ? payload.total_recording_count as number : rows.length;
  return { songs, total, from: payload.from_ts as number, updatedAt: (payload.last_updated as number) * 1000 };
}

export interface ListensPage { listens: Played[]; oldest: number | null; first: number }
/** GET LB/user/<name>/listens. oldest: the time of the oldest listen of the page; first: that of the user's very first listen. */
export function parseListensPage(answer: unknown): ListensPage {
  if (!isRecord(answer) || !isRecord(answer.payload) || !Array.isArray(answer.payload.listens)) throw badAnswer('listens');
  const { payload } = answer;
  let oldest: number | null = null;
  const listens: Played[] = [];
  for (const row of payload.listens as unknown[]) {
    if (!isRecord(row) || !Number.isSafeInteger(row.listened_at) || (row.listened_at as number) <= 0) continue;
    const at = row.listened_at as number;
    oldest = Math.min(oldest ?? at, at);
    const meta = isRecord(row.track_metadata) ? row.track_metadata : {};
    const [title, artist] = [text(meta.track_name), text(meta.artist_name)];
    if (!title || !artist) continue;
    const mapping = isRecord(meta.mbid_mapping) ? meta.mbid_mapping : {};
    const info = isRecord(meta.additional_info) ? meta.additional_info : {};
    listens.push({
      id: isId(mapping.recording_mbid) ? mapping.recording_mbid : isId(info.recording_mbid) ? info.recording_mbid : null,
      title, artist, artists: creditsOf(mapping.artists, mapping.artist_mbids, artist), album: text(meta.release_name), count: 1, last: at,
    });
  }
  return { listens, oldest, first: Number.isFinite(payload.oldest_listen_ts) ? payload.oldest_listen_ts as number : 0 };
}

/** One entry per song (plain title and main artist): counts add up, the newest names stay, an id or an album that is known somewhere is kept. */
export function mergePlayed(list: readonly Played[]): Played[] {
  const songs = new Map<string, Played>();
  for (const one of list) {
    const key = trackKey(one.title, one.artist);
    const known = songs.get(key);
    if (!known) { songs.set(key, { ...one }); continue; }
    const newer = one.last > known.last ? one : known;
    songs.set(key, { ...newer, id: newer.id ?? known.id ?? one.id, album: newer.album ?? known.album ?? one.album, count: known.count + one.count });
  }
  return [...songs.values()];
}

interface Job {
  controller: AbortController;
  step: 'stats' | 'listens' | 'songs';
  counted: number;
  result: PlatformRecap | null;
  error: unknown;
  done: Promise<void>;
  /** Ends the job when nobody has asked for RECAP_IDLE_MS. */
  idle: ReturnType<typeof setTimeout> | undefined;
}

const realSleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve(); };
  const timer = setTimeout(finish, ms);
  signal?.addEventListener('abort', finish, { once: true });
});

export function createRecapService({ catalog, upstream, sleep = realSleep }: RecapOptions): RecapService {
  const { db } = catalog;
  /** By user and period; only while a count is under way or waits to be fetched. */
  const jobs = new Map<string, Job>();

  /** What the user is told when nothing at all could be counted. */
  function refusal(error: unknown): ConnectError {
    if (error instanceof ConnectError) return error;
    if (error instanceof UpstreamError) {
      if (error.status === 404) return new ConnectError(404, 'user_not_found', CONNECT_MESSAGES.userNotFound);
      if (error.status === 401 || error.status === 403) return new ConnectError(403, 'private', CONNECT_MESSAGES.private);
      if (error.kind === 'busy' || error.kind === 'blocked') return new ConnectError(503, 'rate_limited', CONNECT_MESSAGES.rateLimited);
      if (error.kind === 'aborted') return new ConnectError(503, 'timeout', CONNECT_MESSAGES.timeout);
    }
    return new ConnectError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
  }

  /** The platform's own statistics, when they are about the present period and up to date. Any trouble means: count the listens. */
  async function fromStats(user: string, period: RecapPeriod, stop: AbortSignal): Promise<Stats | null> {
    try {
      const name = encodeURIComponent(user);
      const url = `${LB}/stats/user/${name}/recordings?range=${RANGES[period]}&count=${RECAP_TOP_SONGS}`;
      const stats = parseStats(await upstream.request(url, { priority: 'user', signal: stop, area: 'stats' }));
      if (!stats || (period !== 'all' && Math.abs(stats.from - periodStart(period, catalog.now())) >= 86_400)) return null;
      if (catalog.now() - stats.updatedAt <= RECAP_STATS_AGE_MS) return stats;
      // ListenBrainz does not calculate again for somebody who listens to nothing: old statistics are right when no listen is newer.
      const { listens } = parseListensPage(await upstream.request(`${LB}/user/${name}/listens?count=1`, { priority: 'user', signal: stop }));
      return listens[0] && listens[0].last * 1000 < stats.updatedAt - 86_400_000 ? stats : null;
    } catch {
      return null;
    }
  }

  /** The listens since the period began, newest first, RECAP_PAGES requests at most. */
  async function fromListens(user: string, period: RecapPeriod, job: Job, stop: AbortSignal) {
    const start = periodStart(period, catalog.now());
    const all: Played[] = [];
    let before: number | null = null;
    for (let page = 0; page < RECAP_PAGES; page++) {
      const url = `${LB}/user/${encodeURIComponent(user)}/listens?count=${RECAP_PAGE}${before === null ? '' : `&max_ts=${before}`}`;
      let answer: ListensPage;
      try {
        answer = parseListensPage(await upstream.request(url, { priority: 'user', signal: stop }));
      } catch (error) {
        // What came before counts; without anything there is no recap.
        if (all.length === 0) throw error;
        return { listens: all, capped: true };
      }
      all.push(...answer.listens.filter((listen) => listen.last >= start));
      job.counted = all.length;
      if (answer.oldest === null || answer.oldest < start || answer.oldest <= answer.first || answer.oldest === before) return { listens: all, capped: false };
      before = answer.oldest;
    }
    return { listens: all, capped: true };
  }

  /** Tags and release years of the most played songs, from the store or ④. */
  async function describe(songs: Played[], stop: AbortSignal): Promise<{ played: PlayedSong[]; degraded: boolean }> {
    const top = [...songs].sort((a, b) => b.count - a.count || b.last - a.last || (a.title < b.title ? -1 : 1)).slice(0, RECAP_LOOKUPS);
    const ids = new Map<Played, string>();
    let matches = 0;
    for (const song of top) {
      if (song.id) { ids.set(song, song.id); continue; }
      if (matches++ >= RECAP_MATCHES) continue;
      const words = [plainTitle(song.title), plain(mainArtist(song.artist))].filter((word) => word !== '');
      const row = db.searchSongs(words, 20).find((r) => trackKey(r.title, r.artist) === trackKey(song.title, song.artist));
      if (row) ids.set(song, row.id);
    }
    let degraded = false;
    const wanted = [...new Set(ids.values())];
    try { await catalog.loadSongs(wanted, 'user', stop); } catch { degraded = true; }
    const rows = db.getSongs(wanted);
    const credits = db.songArtists(wanted);
    const known = wanted.filter((id) => rows.get(id)?.tags && credits.get(id)?.length);
    // The same way as in a pool, so that a song has the same genres here and in the graph.
    const tags = chooseTags(new Map(known.map((id) => {
      const stored = JSON.parse(rows.get(id)!.tags!) as StoredTags;
      return [id, { tag: { recording: withAlbumTags(stored), artist: stored.artist }, artist: { artists: [{ artist_mbid: credits.get(id)![0]!.id }] } }] as const;
    })) as never) as Map<string, Song['tags']>;
    const vectors = vectorizeTags(known.map((id) => ({ id, tags: tags.get(id) ?? [] })));
    const played = songs.map((song): PlayedSong => {
      const id = ids.get(song);
      const row: SongRow | undefined = id === undefined ? undefined : rows.get(id);
      return {
        title: song.title, artist: song.artist, artists: song.artists, album: song.album, count: song.count, last: song.last,
        releaseDate: row?.release_date ?? null, vector: (id !== undefined && vectors.get(id)) || new Map(),
      };
    });
    return { played, degraded };
  }

  async function count(user: string, period: RecapPeriod, job: Job): Promise<PlatformRecap> {
    const stop = AbortSignal.any([job.controller.signal, AbortSignal.timeout(RECAP_DEADLINE_MS)]);
    const stats = await fromStats(user, period, stop);
    let songs: Played[];
    let capped: boolean;
    if (stats) {
      songs = mergePlayed(stats.songs);
      capped = stats.total > stats.songs.length;
    } else {
      job.step = 'listens';
      const found = await fromListens(user, period, job, stop);
      songs = mergePlayed(found.listens);
      capped = found.capped;
    }
    job.step = 'songs';
    job.counted = songs.reduce((sum, song) => sum + song.count, 0);
    const { played, degraded } = await describe(songs, stop);
    return { period, source: stats ? 'stats' : 'listens', songs: songs.length, capped, updatedAt: stats?.updatedAt ?? null, degraded, ...playedRecap(played) };
  }

  function start(key: string, user: string, period: RecapPeriod): Job {
    const job: Job = { controller: new AbortController(), step: 'stats', counted: 0, result: null, error: null, done: Promise.resolve(), idle: undefined };
    job.done = count(user, period, job).then((result) => { job.result = result; }, (error: unknown) => { job.error = refusal(error); });
    jobs.set(key, job);
    return job;
  }

  async function recap(user: string, period: RecapPeriod, signal: AbortSignal): Promise<RecapAnswer> {
    const key = `${user}\u0000${period}`;
    let job = jobs.get(key);
    if (!job) {
      if (jobs.size >= RECAP_JOBS) throw new ConnectError(429, 'busy', CONNECT_MESSAGES.busy);
      job = start(key, user, period);
    }
    const mine = job;
    clearTimeout(mine.idle);
    const waited = new AbortController();
    await Promise.race([mine.done, sleep(RECAP_WAIT_MS, AbortSignal.any([signal, waited.signal]))]);
    waited.abort();
    const forget = () => { clearTimeout(mine.idle); if (jobs.get(key) === mine) jobs.delete(key); };
    if (!signal.aborted && mine.result) { forget(); return { done: true, recap: mine.result }; }
    if (!signal.aborted && mine.error) { forget(); throw mine.error; }
    clearTimeout(mine.idle);
    mine.idle = setTimeout(() => { mine.controller.abort(); forget(); }, RECAP_IDLE_MS);
    mine.idle.unref?.();
    return { done: false, step: mine.step, counted: mine.counted };
  }

  return { recap };
}
```

### 단계 8. `server/routes.ts`

**8.1 찾기**

<!-- find -->
```ts
import { ID_PATTERN, USER_PATTERN } from '../src/api/types.ts';
import type { ApiErrorBody, PoolRequest, SearchMode } from '../src/api/types.ts';
```

**바꾸기**

<!-- replace -->
```ts
import { ID_PATTERN, RECAP_PERIODS, USER_PATTERN } from '../src/api/types.ts';
import type { ApiErrorBody, PoolRequest, RecapPeriod, SearchMode } from '../src/api/types.ts';
```

**8.2 찾기**

<!-- find -->
```ts
import type { ConnectService } from './connect.ts';
```

**바꾸기**

<!-- replace -->
```ts
import type { ConnectService } from './connect.ts';
import type { RecapService } from './platform-recap.ts';
```

**8.3 찾기**

<!-- find -->
```ts
  connect?: ConnectService;
}

export function createApi({ catalog, search, pool, preview, covers, cache, connect }: Services) {
```

**바꾸기**

<!-- replace -->
```ts
  connect?: ConnectService; recaps?: RecapService;
}

export function createApi({ catalog, search, pool, preview, covers, cache, connect, recaps }: Services) {
```

**8.4 찾기**

<!-- find -->
```ts
    }
    if (path === '/api/warm') {
```

**바꾸기**

<!-- replace -->
```ts
    }
    const recapPath = /^\/api\/connect\/([^/]+)\/recap$/.exec(path);
    if (recapPath && recaps) {
      need('POST');
      if (!isLocalAddress(req.socket?.remoteAddress)) throw new HttpError(403, 'local_only', '이 컴퓨터에서만 쓸 수 있어요.');
      if (recapPath[1] !== 'listenbrainz') throw new HttpError(404, 'unknown_platform', CONNECT_MESSAGES.unknownPlatform);
      const body = await readJson(req);
      if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
      onlyKeys(body, ['user', 'period'], '요청');
      const user = typeof body.user === 'string' ? body.user.normalize('NFC').trim() : '';
      if (!USER_PATTERN.test(user)) throw bad('bad_user', '사용자 이름을 확인해 주세요.');
      if (!(RECAP_PERIODS as readonly unknown[]).includes(body.period)) throw bad('bad_period', '기간이 올바르지 않아요.');
      try {
        return send(res, 200, await recaps.recap(user, body.period as RecapPeriod, signal));
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ConnectError) throw new HttpError(error.status, error.code, error.message);
        // Never the user name: only the kind of error.
        console.error('recap failed:', error instanceof Error ? error.name : 'error');
        throw new HttpError(503, 'unavailable', CONNECT_MESSAGES.unavailable);
      }
    }
    if (path === '/api/warm') {
```

### 단계 9. `server/upstream.ts`

**9.1 찾기**

<!-- find -->
```ts
  request(url: string, options: { body?: unknown; priority: Priority; signal?: AbortSignal }): Promise<unknown>;
```

**바꾸기**

<!-- replace -->
```ts
  /**
   * An answer without content (204) is null. `area` names a group of addresses that a host blocks apart from its others
   * (the statistics of ListenBrainz): when one of them answers with a block page, only that group rests.
   */
  request(url: string, options: { body?: unknown; priority: Priority; signal?: AbortSignal; area?: string }): Promise<unknown>;
```

**9.2 찾기**

<!-- find -->
```ts
  body: string | undefined;
```

**바꾸기**

<!-- replace -->
```ts
  body: string | undefined;
  area: string;
```

**9.3 찾기**

<!-- find -->
```ts
  /** Blocked as a bot: fail at once until then. */
  blockedUntil: number;
```

**바꾸기**

<!-- replace -->
```ts
  /** Blocked as a bot: fail at once until then. By area; '' is the host itself. */
  blockedUntil: Map<string, number>;
```

**9.4 찾기**

<!-- find -->
```ts
      state = { nextStart: 0, restUntil: 0, blockedUntil: 0, queue: [], pumping: false, wake: undefined };
```

**바꾸기**

<!-- replace -->
```ts
      state = { nextStart: 0, restUntil: 0, blockedUntil: new Map(), queue: [], pumping: false, wake: undefined };
```

**9.5 찾기**

<!-- find -->
```ts
  function failHost(state: HostState, error: UpstreamError) {
    for (const entry of state.queue.splice(0)) settle(entry, { error });
```

**바꾸기**

<!-- replace -->
```ts
  function failArea(state: HostState, area: string, error: UpstreamError) {
    const failed = state.queue.filter((entry) => entry.area === area);
    state.queue = state.queue.filter((entry) => entry.area !== area);
    for (const entry of failed) settle(entry, { error });
```

**9.6 찾기**

<!-- find -->
```ts
        state.blockedUntil = now() + BLOCK_PAUSE_MS;
        settle(entry, { error: outcome.error });
        failHost(state, new UpstreamError('blocked', 'blocked'));
```

**바꾸기**

<!-- replace -->
```ts
        state.blockedUntil.set(entry.area, now() + BLOCK_PAUSE_MS);
        settle(entry, { error: outcome.error });
        failArea(state, entry.area, new UpstreamError('blocked', 'blocked'));
```

**9.7 찾기**

<!-- find -->
```ts
    const { status } = response;
```

**바꾸기**

<!-- replace -->
```ts
    const { status } = response;
    if (status === 204) return { kind: 'done', value: null };
```

**9.8 찾기**

<!-- find -->
```ts
  function request(url: string, { body, priority, signal }: { body?: unknown; priority: Priority; signal?: AbortSignal }) {
```

**바꾸기**

<!-- replace -->
```ts
  function request(url: string, { body, priority, signal, area = '' }: { body?: unknown; priority: Priority; signal?: AbortSignal; area?: string }) {
```

**9.9 찾기**

<!-- find -->
```ts
    if (now() < state.blockedUntil) return Promise.reject(new UpstreamError('blocked', 'blocked: resting'));
```

**바꾸기**

<!-- replace -->
```ts
    if (now() < (state.blockedUntil.get(area) ?? 0)) return Promise.reject(new UpstreamError('blocked', 'blocked: resting'));
```

**9.10 찾기**

<!-- find -->
```ts
        key, url, host, body: text, priority, seq: seq++, attempts: 0, notBefore: 0,
```

**바꾸기**

<!-- replace -->
```ts
        key, url, host, body: text, area, priority, seq: seq++, attempts: 0, notBefore: 0,
```

### 단계 10. `src/ui/app.ts`

**10.1 찾기**

<!-- find -->
```ts
import { createRecapView, RECAP_TEXTS } from './recap';
```

**바꾸기**

<!-- replace -->
```ts
import { createRecapView, RECAP_TEXTS } from './recap';
import { clearRecaps } from './recap-store';
import { createPlatformRecap } from './platform-recap';
```

**10.2 찾기**

<!-- find -->
```ts
  const recapView = createRecapView({ read: () => listenRecap(counted(), heardSongs), returnTo: () => menu.toggle });
```

**바꾸기**

<!-- replace -->
```ts
  /** While a platform is connected the recap is only about what that platform reports (docs/impl/v2/2-platform-recap.md). */
  const platformRecap = api.platformRecap ? createPlatformRecap({
    account: () => (link ? { platform: link.platform, user: link.user, name: 'ListenBrainz' } : null),
    ask: (request, signal) => api.platformRecap!(request, signal),
    storage,
    onChange: () => recapView.refresh(),
  }) : undefined;
  const recapView = createRecapView({ read: () => listenRecap(counted(), heardSongs), returnTo: () => menu.toggle, platform: platformRecap });
  /** What the platform reported goes with the connection, with the listens and with the profile. */
  function forgetPlatformRecap(): void {
    clearRecaps(storage);
    platformRecap?.forget();
  }
```

**10.3 찾기**

<!-- find -->
```ts
    link = null;
```

**바꾸기**

<!-- replace -->
```ts
    link = null;
    forgetPlatformRecap();
```

**10.4 찾기**

<!-- find -->
```ts
    if (link) link = emptied(link);
```

**바꾸기**

<!-- replace -->
```ts
    if (link) link = emptied(link);
    forgetPlatformRecap();
```

**10.5 찾기**

<!-- find -->
```ts
    const before = JSON.stringify(counted());
```

**바꾸기**

<!-- replace -->
```ts
    const before = JSON.stringify(counted());
    if (link?.user !== next?.user) forgetPlatformRecap();
```

**10.6 찾기**

<!-- find -->
```ts
    ({ profile, settings, feedback } = latest);
```

**바꾸기**

<!-- replace -->
```ts
    ({ profile, settings, feedback } = latest);
    if (link?.user !== latest.link?.user) platformRecap?.forget();
```

### 단계 11. `src/ui/connect.ts`

**11.1 찾기**

<!-- find -->
```ts
  about: 'ListenBrainz에 공개된 최근 들은 기록 300번에서 노래를 찾아, 최근 것부터 최대 100번을 가져와요. 사용자 이름은 ListenBrainz에만 전달되고, 가져온 기록은 이 컴퓨터에만 저장돼요. ListenBrainz에는 아무것도 올리지 않아요.',
```

**바꾸기**

<!-- replace -->
```ts
  about: 'ListenBrainz에 공개된 최근 들은 기록 300번에서 노래를 찾아, 최근 것부터 최대 100번을 가져와요. 사용자 이름은 ListenBrainz에만 전달되고, 가져온 기록은 이 컴퓨터에만 저장돼요. ListenBrainz에는 아무것도 올리지 않아요. 연결한 동안 리캡은 ListenBrainz에 기록된 것으로 만들어요.',
```

**11.2 찾기**

<!-- find -->
```ts
  confirm: (n: number) => `연동을 해제하면 사용자 이름과 가져온 기록 ${n}번이 지워져요. 직접 들은 기록은 그대로예요.`,
```

**바꾸기**

<!-- replace -->
```ts
  confirm: (n: number) => `연동을 해제하면 사용자 이름, 가져온 기록 ${n}번, 받아 둔 리캡이 지워져요. 직접 들은 기록은 그대로예요.`,
```

### 단계 12. `src/ui/platform-recap.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
/** What the recap window shows while a platform is connected: its period, its recap, and asking for a new one (docs/impl/v2/2-platform-recap.md). */
import { isAbort, toApiError } from '../api/client';
import type { Api, PlatformRecap, RecapAnswer, RecapPeriod } from '../api/types';
import { isFresh, readRecaps, writeRecap, type Account } from './recap-store';

export interface PlatformView {
  /** Name of the platform, for the texts. */
  name: string;
  period: RecapPeriod;
  /** The recap to show, null while there is none for this period; `at`: when it came. */
  shown: { at: number; recap: PlatformRecap } | null;
  /** How far the counting is, null when nothing is asked for. */
  progress: Exclude<RecapAnswer, { done: true }> | null;
  /** Why there is no newer one, to show with '다시 시도'. */
  error: string | null;
}

export interface PlatformRecapOptions {
  /** The connected account, null when there is none (or the server cannot do this): then the recap counts this app's listens. */
  account: () => (Account & { name: string }) | null;
  ask: NonNullable<Api['platformRecap']>;
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Called when the view changed. */
  onChange: () => void;
}

export function createPlatformRecap({ account, ask, storage, onChange }: PlatformRecapOptions) {
  let period: RecapPeriod = 'year';
  let progress: PlatformView['progress'] = null;
  let error: string | null = null;
  let controller: AbortController | null = null;
  /** The last answer, for a browser that refuses to store it. */
  let last: PlatformView['shown'] = null;

  const stored = () => {
    const user = account();
    return user ? readRecaps(storage, user)[period] ?? null : null;
  };

  function stop(): void {
    controller?.abort();
    controller = null;
    progress = null;
  }

  /** Asks until the recap is there: the server answers each question within about a second. */
  async function load(): Promise<void> {
    const user = account();
    if (!user) return;
    stop();
    error = null;
    const mine = (controller = new AbortController());
    progress = { done: false, step: 'stats', counted: 0 };
    onChange();
    try {
      for (;;) {
        const answer = await ask({ platform: user.platform, user: user.user, period }, mine.signal);
        if (mine !== controller) return;
        if (answer.done) {
          last = { at: Date.now(), recap: answer.recap };
          writeRecap(storage, { platform: user.platform, user: user.user }, last);
          break;
        }
        progress = answer;
        onChange();
      }
    } catch (reason) {
      if (mine !== controller || isAbort(reason)) return;
      error = toApiError(reason).message;
    }
    controller = null;
    progress = null;
    onChange();
  }

  return {
    view(): PlatformView | null {
      const user = account();
      if (!user) return null;
      const shown = stored() ?? (last?.recap.period === period ? last : null);
      return { name: user.name, period, shown, progress, error };
    },
    /** The window opened or the period changed: asks only when what is stored is missing or old. */
    open(next: RecapPeriod = period): void {
      stop();
      period = next;
      error = null;
      const now = stored();
      if (now && isFresh(now)) onChange();
      else void load();
    },
    /** '새로 받기' and '다시 시도'. */
    load: () => void load(),
    /** The window closed: nothing more is asked for. */
    stop,
    /** The account is gone or another one: nothing of it is left here either. */
    forget(): void {
      stop();
      last = null;
      error = null;
      period = 'year';
    },
  };
}
export type PlatformRecapSource = ReturnType<typeof createPlatformRecap>;
```

### 단계 13. `src/ui/recap-store.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
/**
 * The recaps a connected platform gave (docs/impl/v2/2-platform-recap.md): only the Top 10 lists and a few numbers, in this browser,
 * apart from tune:v3. They go when the platform is disconnected or replaced, the listens are cleared or the profile is deleted.
 */
import { readPlatformRecap } from '../api/client';
import type { LinkPlatform, PlatformRecap, RecapPeriod } from '../api/types';
import { RECAP_PERIODS } from '../api/types';
import { isRecord } from './profile';

export const RECAP_KEY = 'tune:recap';
/** Shown without asking the platform again for this long; its statistics change about once a day. */
export const RECAP_FRESH_MS = 6 * 3_600_000;
/** Older ones are dropped. */
export const RECAP_KEEP_MS = 30 * 86_400_000;

type Source = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface StoredRecap { at: number; recap: PlatformRecap }
export type StoredRecaps = Partial<Record<RecapPeriod, StoredRecap>>;
export interface Account { platform: LinkPlatform; user: string }

/** The stored recaps of this account; those of another account, too old ones and unreadable ones do not count. */
export function readRecaps(source: Source, account: Account, now = Date.now()): StoredRecaps {
  let data: unknown;
  try { data = JSON.parse(source().getItem(RECAP_KEY) ?? 'null'); } catch { return {}; }
  if (!isRecord(data) || data.version !== 1 || data.platform !== account.platform || data.user !== account.user || !isRecord(data.periods)) return {};
  const found: StoredRecaps = {};
  for (const period of RECAP_PERIODS) {
    const entry = data.periods[period];
    if (!isRecord(entry) || typeof entry.at !== 'number' || !(entry.at <= now && now - entry.at < RECAP_KEEP_MS)) continue;
    const recap = readPlatformRecap(entry.recap);
    if (recap && recap.period === period) found[period] = { at: entry.at, recap };
  }
  return found;
}

/** A refused write is no problem: the recap is asked for again next time. */
export function writeRecap(source: Source, account: Account, entry: StoredRecap): void {
  const periods = { ...readRecaps(source, account, entry.at), [entry.recap.period]: entry };
  try { source().setItem(RECAP_KEY, JSON.stringify({ version: 1, ...account, periods })); } catch { /* full or refused */ }
}

export function clearRecaps(source: Source): void {
  try { source().removeItem(RECAP_KEY); } catch { /* refused: nothing could be stored either */ }
}

/** Fresh enough to be shown without asking again: young, and from the same month or year (UTC, like the periods) as now. */
export function isFresh({ at, recap }: StoredRecap, now = Date.now()): boolean {
  if (now - at >= RECAP_FRESH_MS) return false;
  const length = recap.period === 'month' ? 7 : recap.period === 'year' ? 4 : 0;
  return new Date(at).toISOString().slice(0, length) === new Date(now).toISOString().slice(0, length);
}
```

### 단계 14. `src/ui/recap.css`

**14.1 찾기**

<!-- find -->
```css

@media (max-width: 560px) {
```

**바꾸기**

<!-- replace -->
```css

/* The recap of a connected platform: periods, progress, and where the numbers come from. */
.rc-periods { grid-template-columns: repeat(3, 1fr); }
.rc-periods:not([hidden]) ~ .rc-switch { margin-top: 8px; }
.rc-state { margin-top: 12px; padding: 8px 12px; background: var(--fill); border-radius: 10px; font-size: 13px; }
.rc-busy::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 8px; background: var(--accent-strong); border-radius: 50%; animation: pulse 1s ease-in-out infinite; }
.rc-origin { display: flex; gap: 12px; align-items: center; justify-content: space-between; margin-top: 12px; color: var(--muted); font-size: 12px; }
.rc-again { flex: none; margin-left: auto; }

@media (max-width: 560px) {
```

**14.2 찾기**

<!-- find -->
```css
  .recap .rc-buttons { grid-template-columns: 1fr; justify-content: stretch; }
}

```

**바꾸기**

<!-- replace -->
```css
  .recap .rc-buttons { grid-template-columns: 1fr; justify-content: stretch; }
}

@media (prefers-reduced-motion: reduce) {
  .rc-busy::before { animation: none; }
}

```

### 단계 15. `src/ui/recap.ts`

**15.1 찾기**

<!-- find -->
```ts
import { RECAP_KINDS, type Recap, type RecapKind } from '../core/recap';
import { h } from './dom';
```

**바꾸기**

<!-- replace -->
```ts
import { RECAP_PERIODS, type RecapPeriod } from '../api/types';
import { RECAP_KINDS, type Recap, type RecapKind } from '../core/recap';
import { h } from './dom';
import type { PlatformRecapSource, PlatformView } from './platform-recap';
```

**15.2 찾기**

<!-- find -->
```ts

export interface RecapViewRow { rank: number; label: string; sub: string | null; value: string; spoken: string; width: number }
```

**바꾸기**

<!-- replace -->
```ts

const many = (n: number) => n.toLocaleString('ko-KR');
/** Nothing to say when (nearly) all of it is known. */
const part = (what: string, share: number) => (share > 0.995 ? '' : ` ${what} 아는 것은 들은 기록의 ${percents([share, 1 - share])[0]}예요. 나머지는 뺐어요.`);
/** While a platform is connected, the recap is only about what that platform reports. */
export const PLATFORM_RECAP_TEXTS = {
  periods: { month: '이번 달', year: '올해', all: '전체' } as Record<RecapPeriod, string>,
  group: '기간',
  lead: (name: string, period: string, listens: number) => `${name}에 기록된 들은 기록(${period}) ${many(listens)}번을 셌어요. 이 앱에서 누른 노래는 넣지 않았어요.`,
  none: (name: string, period: string) => `${name}에 기록된 들은 기록(${period})이 없어요. 다른 기간을 골라 보세요.`,
  waiting: (name: string) => `${name}에 기록된 들은 기록으로 만들어요. 이 앱에서 누른 노래는 넣지 않아요.`,
  steps: {
    stats: (name: string) => `${name}에서 통계를 받고 있어요.`,
    listens: (name: string, counted: number) => `${name}의 들은 기록을 세고 있어요.${counted ? ` 지금까지 ${many(counted)}번.` : ''}`,
    songs: () => '노래의 장르와 발매 연도를 찾고 있어요.',
  },
  /** Where the numbers come from, and what is missing. */
  source: (name: string, { source, songs, capped, updatedAt, recap }: NonNullable<PlatformView['shown']>['recap']) => (source === 'stats'
    ? `${name}가 ${date(updatedAt!)}에 계산한 통계예요.${capped ? ` 가장 많이 들은 ${many(songs)}곡까지만 셌어요.` : ''}`
    : `${name}의 들은 기록을 하나씩 셌어요.${capped ? ` 최근 ${many(recap.counted)}번까지만 셌어요.` : ''}`),
  received: (at: number) => `받은 때: ${new Date(at).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}`,
  degraded: '일부 노래의 장르와 연도는 지금 확인하지 못했어요.',
  /** Under the genres and the eras: how much of the listens they stand for. */
  genreShare: (share: number) => `한 노래가 여러 장르에 걸치면 나눠서 셌어요.${part('장르를', share)}`,
  eraShare: (share: number) => `발매 연도로 나눴어요.${part('연도를', share)}`,
  again: '새로 받기',
  retry: '다시 시도',
};
const date = (at: number) => new Date(at).toLocaleDateString('ko-KR', { dateStyle: 'long' });

export interface RecapViewRow { rank: number; label: string; sub: string | null; value: string; spoken: string; width: number }
```

**15.3 찾기**

<!-- find -->
```ts
  returnTo: () => HTMLElement | null;
```

**바꾸기**

<!-- replace -->
```ts
  returnTo: () => HTMLElement | null;
  /** The recap of the connected platform; while it has a view, `read` is not used. */
  platform?: PlatformRecapSource;
```

**15.4 찾기**

<!-- find -->
```ts
  const el = h('dialog', { class: 'dialog recap', 'aria-labelledby': 'recap-title', 'aria-describedby': 'recap-lead' },
    h('h2', { id: 'recap-title' }, RECAP_TEXTS.title),
    lead,
    h('div', { class: 'rc-switch', role: 'group', 'aria-label': RECAP_TEXTS.group }, ...buttons),
    h('section', { class: 'rc-section', 'aria-labelledby': 'recap-list-title' }, heading, list, empty, note),
```

**바꾸기**

<!-- replace -->
```ts
  const T = PLATFORM_RECAP_TEXTS;
  const periods = RECAP_PERIODS.map((p) => h('button', { type: 'button', 'aria-pressed': 'false', 'data-period': p }, T.periods[p]));
  const periodSwitch = h('div', { class: 'rc-switch rc-periods', role: 'group', 'aria-label': T.group, hidden: true }, ...periods);
  const state = h('p', { class: 'rc-state', role: 'status', hidden: true });
  const source = h('p', { class: 'rc-source' });
  const again = h('button', { type: 'button', class: 'quiet rc-again' });
  const origin = h('div', { class: 'rc-origin', hidden: true }, source, again);
  const el = h('dialog', { class: 'dialog recap', 'aria-labelledby': 'recap-title', 'aria-describedby': 'recap-lead' },
    h('h2', { id: 'recap-title' }, RECAP_TEXTS.title),
    lead, periodSwitch, state,
    h('div', { class: 'rc-switch', role: 'group', 'aria-label': RECAP_TEXTS.group }, ...buttons),
    h('section', { class: 'rc-section', 'aria-labelledby': 'recap-list-title' }, heading, list, empty, note),
    origin,
```

**15.5 찾기**

<!-- find -->
```ts
  function draw(): void {
```

**바꾸기**

<!-- replace -->
```ts
  /** The list of the chosen kind, or `nothing` when it has no rows. */
  function drawList(recap: Recap | null, nothing: string, notes: string): void {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    heading.textContent = RECAP_TEXTS.heading(RECAP_TEXTS.kinds[kind]);
    const rows = recap ? recapRows(recap, kind) : [];
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0 || nothing === '';
    empty.textContent = nothing;
    list.replaceChildren(...rows.map(row));
    note.textContent = notes;
    note.hidden = rows.length === 0 || notes === '';
  }

  function draw(): void {
    const view = options.platform?.view() ?? null;
    periodSwitch.hidden = view === null;
    if (view) return drawPlatform(view);
    state.hidden = origin.hidden = true;
```

**15.6 찾기**

<!-- find -->
```ts
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    heading.textContent = RECAP_TEXTS.heading(RECAP_TEXTS.kinds[kind]);
    const rows = recapRows(recap, kind);
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    empty.textContent = recap.total === 0 ? RECAP_TEXTS.empty : RECAP_TEXTS.none[kind];
    list.replaceChildren(...rows.map(row));
    note.textContent = RECAP_TEXTS.notes[kind];
    note.hidden = rows.length === 0 || RECAP_TEXTS.notes[kind] === '';
```

**바꾸기**

<!-- replace -->
```ts
    drawList(recap, recap.total === 0 ? RECAP_TEXTS.empty : RECAP_TEXTS.none[kind], RECAP_TEXTS.notes[kind]);
  }

  /** What the platform reported. While a newer answer is on its way the one there is stays. */
  function drawPlatform({ name, period, shown, progress, error }: PlatformView): void {
    const label = T.periods[period];
    periods.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === period)));
    const data = shown?.recap ?? null;
    const count = data?.recap.counted ?? 0;
    lead.textContent = !data ? T.waiting(name) : count === 0 ? T.none(name, label) : T.lead(name, label, count);
    const text = progress ? T.steps[progress.step](name, progress.counted) : error ?? '';
    // Set only when it changes, or a screen reader says it again with every redraw.
    if (state.textContent !== text) state.textContent = text;
    state.hidden = text === '';
    state.classList.toggle('rc-busy', progress !== null);
    const notes = data && kind === 'genres' ? T.genreShare(data.genreShare) : data && kind === 'eras' ? T.eraShare(data.eraShare) : RECAP_TEXTS.notes[kind];
    drawList(data?.recap ?? null, data && count > 0 ? RECAP_TEXTS.none[kind] : '', notes);
    source.textContent = shown ? [T.source(name, shown.recap), shown.recap.degraded ? T.degraded : '', T.received(shown.at)].filter(Boolean).join(' ') : '';
    again.textContent = error ? T.retry : T.again;
    again.hidden = progress !== null;
    origin.hidden = !shown && progress !== null;
```

**15.7 찾기**

<!-- find -->
```ts
    if (!isOpen()) return;
```

**바꾸기**

<!-- replace -->
```ts
    if (!isOpen()) return;
    options.platform?.stop();
```

**15.8 찾기**

<!-- find -->
```ts
  }));
```

**바꾸기**

<!-- replace -->
```ts
  }));
  periods.forEach((b) => b.addEventListener('click', () => options.platform?.open(b.dataset.period as RecapPeriod)));
  again.addEventListener('click', () => {
    // The button goes away while the platform is asked: the focus stays in the window, on the period.
    periods.find((b) => b.getAttribute('aria-pressed') === 'true')?.focus();
    options.platform?.load();
  });
```

**15.9 찾기**

<!-- find -->
```ts
      buttons.find((b) => b.dataset.kind === kind)?.focus();
```

**바꾸기**

<!-- replace -->
```ts
      buttons.find((b) => b.dataset.kind === kind)?.focus();
      if (options.platform?.view()) options.platform.open();
```

**15.10 찾기**

<!-- find -->
```ts
  count: (n: number) => `${n}번`,
```

**바꾸기**

<!-- replace -->
```ts
  count: (n: number) => `${n.toLocaleString('ko-KR')}번`,
```

### 단계 16. `src/ui/storage.ts`

**16.1 찾기**

<!-- find -->
```ts
import { cleanProfile, isRecord, type Profile } from './profile';
```

**바꾸기**

<!-- replace -->
```ts
import { cleanProfile, isRecord, type Profile } from './profile';
import { RECAP_KEY } from './recap-store';
```

**16.2 찾기**

<!-- find -->
```ts
    for (const key of [STORAGE_KEY, ...LEGACY_KEYS]) source().removeItem(key);
```

**바꾸기**

<!-- replace -->
```ts
    for (const key of [STORAGE_KEY, ...LEGACY_KEYS, RECAP_KEY]) source().removeItem(key);
```

### 단계 17. `test/server-platform-recap.test.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// @vitest-environment node
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createCatalog } from '../server/catalog.ts';
import { BLOCK_PAUSE_MS, RECAP_IDLE_MS, RECAP_PAGES } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { createRecapService, mergePlayed, parseListensPage, parseStats, periodStart } from '../server/platform-recap.ts';
import { createPoolService } from '../server/pool.ts';
import { createApi } from '../server/routes.ts';
import { createSearch } from '../server/search.ts';
import { createUpstream } from '../server/upstream.ts';
import type { PlatformRecap, RecapPeriod } from '../src/api/types.ts';
import { createClock, createFakeFetch, gapsOf, htmlReply, jsonReply, statusReply } from './server-helpers.ts';
import { addSong, aid, createWorld, handlerOf, setup, sid } from './server-world.ts';

/** 2026-12-26 13:00 UTC */
const NOW = Date.UTC(2026, 11, 26, 13);
const sec = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 1000;

const listen = (at: number, title: string, artist: string, extra: { id?: string; album?: string; artistId?: string } = {}) => ({
  listened_at: at,
  track_metadata: {
    track_name: title, artist_name: artist, ...(extra.album ? { release_name: extra.album } : {}),
    ...(extra.id ? { mbid_mapping: { recording_mbid: extra.id, artists: [{ artist_credit_name: artist, artist_mbid: extra.artistId ?? aid(1), join_phrase: '' }] } } : {}),
  },
});
const stat = (count: number, title: string, artist: string, extra: { id?: string; album?: string; artistId?: string } = {}) => ({
  listen_count: count, track_name: title, artist_name: artist, ...(extra.album ? { release_name: extra.album } : {}),
  ...(extra.id ? { recording_mbid: extra.id } : {}), ...(extra.artistId ? { artists: [{ artist_credit_name: artist, artist_mbid: extra.artistId, join_phrase: '' }] } : {}),
});

function setupRecap() {
  const world = createWorld();
  const clock = createClock(NOW);
  const lb = {
    stats: { rows: [] as unknown[], total: undefined as number | undefined, from: sec(2026, 1, 1), updated: NOW / 1000 - 3600 },
    /** Instead of the statistics. */
    statsReply: null as (() => Response) | null,
    listens: [] as ReturnType<typeof listen>[],
    listensReply: null as ((page: number) => Response | 'hang' | null) | null,
    pages: 0,
  };
  const base = handlerOf(world);
  const net = createFakeFetch(clock, (call) => {
    if (call.url.includes('/1/stats/user/')) {
      if (lb.statsReply) return lb.statsReply();
      return jsonReply({ payload: { recordings: lb.stats.rows, total_recording_count: lb.stats.total ?? lb.stats.rows.length, from_ts: lb.stats.from, last_updated: lb.stats.updated } });
    }
    if (/\/1\/user\/[^/]+\/listens/.test(call.url)) {
      const other = lb.listensReply?.(lb.pages++);
      if (other) return other;
      const params = new URL(call.url).searchParams;
      const before = Number(params.get('max_ts') ?? Infinity);
      const rows = lb.listens.filter((l) => l.listened_at < before).sort((a, b) => b.listened_at - a.listened_at).slice(0, Number(params.get('count')));
      return jsonReply({ payload: { count: rows.length, listens: rows, oldest_listen_ts: Math.min(...lb.listens.map((l) => l.listened_at)) } });
    }
    return base(call);
  });
  const logs: string[] = [];
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep, log: (line) => logs.push(line) });
  const db = openDb();
  const catalog = createCatalog({ db, upstream, now: clock.now });
  const service = createRecapService({ catalog, upstream, sleep: clock.sleep });
  const steps: string[] = [];
  /** Asks like the screen does, until the recap is there. */
  const ask = (period: RecapPeriod = 'year', user = 'listener') => clock.until((async (): Promise<PlatformRecap> => {
    for (;;) {
      const answer = await service.recap(user, period, new AbortController().signal);
      if (answer.done) return answer.recap;
      steps.push(`${answer.step} ${answer.counted}`);
    }
  })());
  const urls = (part: string) => net.calls.filter((c) => c.url.includes(part)).map((c) => c.url);
  return { world, clock, lb, db, catalog, upstream, service, ask, calls: net.calls, urls, logs, steps };
}

describe('the recap of a platform from its statistics', () => {
  it('counts every listen of the period, adds genres and years from the song information, and says what it could not classify', async () => {
    const t = setupRecap();
    addSong(t.world, 1, 1, { title: 'One', tags: [{ tag: 'jazz', count: 5, genre_mbid: 'g' }], artistTags: [], date: '1994-05-01' });
    addSong(t.world, 2, 2, { title: 'Two', tags: [{ tag: 'rock', count: 5, genre_mbid: 'g' }], artistTags: [], date: '2015' });
    t.lb.stats.rows = [
      stat(6, 'One', 'Alpha', { id: sid(1), album: 'First', artistId: aid(1) }), stat(3, 'Two', 'Beta', { id: sid(2), album: 'Second', artistId: aid(2) }),
      stat(1, 'Not in the catalogue', 'Gamma', { album: 'Third' }),
    ];
    const recap = await t.ask();
    expect(t.urls('/stats/')).toEqual(['https://api.listenbrainz.org/1/stats/user/listener/recordings?range=this_year&count=1000']);
    expect(t.urls('/listens')).toEqual([]);
    expect(recap).toMatchObject({ period: 'year', source: 'stats', songs: 3, capped: false, degraded: false, updatedAt: NOW - 3_600_000 });
    expect(recap.recap.counted).toBe(10);
    expect(recap.recap.songs.map((r) => [r.label, r.sub, r.count])).toEqual([['One', 'Alpha', 6], ['Two', 'Beta', 3], ['Not in the catalogue', 'Gamma', 1]]);
    expect(recap.recap.artists.map((r) => [r.label, r.count])).toEqual([['Alpha', 6], ['Beta', 3], ['Gamma', 1]]);
    expect(recap.recap.albums.map((r) => [r.label, r.sub])).toEqual([['First', 'Alpha'], ['Second', 'Beta'], ['Third', 'Gamma']]);
    // 9 of the 10 listens are of songs with information: 6 jazz of 1994, 3 rock of 2015.
    expect(recap.genreShare).toBeCloseTo(0.9);
    expect(recap.eraShare).toBeCloseTo(0.9);
    expect(recap.recap.genres.map((r) => [r.key, Math.round(r.share * 100)])).toEqual([['jazz', 67], ['rock', 33]]);
    expect(recap.recap.eras.map((r) => r.key)).toEqual(['1990s', '2010s']);
  });

  it('says so when there are more songs than the platform gives', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(6, 'One', 'Alpha')];
    t.lb.stats.total = 4000;
    expect(await t.ask()).toMatchObject({ source: 'stats', capped: true, songs: 1 });
  });

  it('asks for the range of the period', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(1, 'One', 'Alpha')];
    t.lb.stats.from = sec(2026, 12, 1);
    await t.ask('month');
    t.lb.stats.from = sec(2002, 10, 1);
    await t.ask('all');
    expect(t.urls('/stats/').map((url) => new URL(url).searchParams.get('range'))).toEqual(['this_month', 'all_time']);
    expect(t.urls('/listens')).toEqual([]);
  });
});

describe('old statistics', () => {
  it('are used when nothing was listened to since, after one look at the latest listen', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(4, 'One', 'Alpha')];
    t.lb.stats.updated = sec(2026, 9, 16);
    t.lb.listens = [listen(sec(2026, 2, 18), 'One', 'Alpha')];
    expect(await t.ask()).toMatchObject({ source: 'stats', updatedAt: sec(2026, 9, 16) * 1000, songs: 1 });
    expect(t.urls('/listens')).toEqual(['https://api.listenbrainz.org/1/user/listener/listens?count=1']);
  });
});

describe('counting the listens instead', () => {
  const cases: [string, (t: ReturnType<typeof setupRecap>) => void][] = [
    ['there are no statistics (204)', (t) => { t.lb.statsReply = () => new Response(null, { status: 204 }); }],
    ['they are old and there are newer listens', (t) => { t.lb.stats.updated = NOW / 1000 - 8 * 86_400; }],
    ['they are about another year', (t) => { t.lb.stats.from = sec(2025, 1, 1); }],
    ['the address is blocked', (t) => { t.lb.statsReply = () => htmlReply(); }],
    ['the answer makes no sense', (t) => { t.lb.statsReply = () => jsonReply({ nothing: 1 }); }],
  ];
  it.each(cases)('when %s', async (_name, change) => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(99, 'Wrong', 'Wrong')];
    change(t);
    t.lb.listens = [
      listen(sec(2026, 12, 20), 'One', 'Alpha'), listen(sec(2026, 12, 19), 'One', 'Alpha'), listen(sec(2026, 3, 1), 'Two', 'Beta'),
      listen(sec(2025, 12, 31), 'Last year', 'Old'),
    ];
    const recap = await t.ask();
    expect(recap).toMatchObject({ source: 'listens', songs: 2, capped: false, updatedAt: null });
    expect(recap.recap.songs.map((r) => [r.label, r.count])).toEqual([['One', 2], ['Two', 1]]);
  });

  it('a block page of the statistics rests only the statistics; they are not asked for again meanwhile', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => htmlReply();
    t.lb.listens = [listen(sec(2026, 12, 20), 'One', 'Alpha', { id: sid(1) })];
    addSong(t.world, 1, 1);
    await t.ask();
    expect(t.urls('/metadata/')).toHaveLength(1);
    await t.ask('month');
    expect(t.urls('/stats/')).toHaveLength(1);
    await t.clock.advance(BLOCK_PAUSE_MS);
    await t.ask('all');
    expect(t.urls('/stats/')).toHaveLength(2);
    // A block page of any other address rests the whole host, as before.
    t.lb.listensReply = () => htmlReply();
    await expect(t.ask('month', 'other')).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(t.clock.until(t.upstream.request('https://api.listenbrainz.org/1/x', { priority: 'user' }))).rejects.toMatchObject({ kind: 'blocked' });
  });

  it('reads page after page with the gap of the host, tells how far it is, and ends at the start of the period', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = Array.from({ length: 2500 }, (_, i) => listen(sec(2026, 12, 25) - i * 60, `Song ${i % 7}`, 'Alpha'));
    t.lb.listens.push(listen(sec(2020, 1, 1), 'Long ago', 'Old'));
    const recap = await t.ask();
    expect(recap.recap.counted).toBe(2500);
    expect(recap.capped).toBe(false);
    expect(t.urls('/listens')).toHaveLength(3);
    expect(t.urls('/listens')[1]).toContain(`max_ts=${sec(2026, 12, 25) - 999 * 60}`);
    expect(Math.min(...gapsOf(t.calls, 'api.listenbrainz.org'))).toBeGreaterThanOrEqual(1100);
    expect(t.steps).toContain('listens 1000');
  });

  it(`stops after ${RECAP_PAGES} pages and says so`, async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = Array.from({ length: 11_000 }, (_, i) => listen(sec(2026, 12, 25) - i * 60, `Song ${i % 7}`, 'Alpha'));
    const recap = await t.ask('all');
    expect(t.urls('/listens')).toHaveLength(RECAP_PAGES);
    expect(recap).toMatchObject({ capped: true, source: 'listens' });
    expect(recap.recap.counted).toBe(10_000);
  });

  it('a page that fails later leaves what came before, marked as not everything', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = Array.from({ length: 1500 }, (_, i) => listen(sec(2026, 12, 25) - i * 60, 'One', 'Alpha'));
    t.lb.listensReply = (page) => (page === 1 ? statusReply(400) : null);
    const recap = await t.ask();
    expect(recap).toMatchObject({ capped: true });
    expect(recap.recap.counted).toBe(1000);
  });

  it('an account without listens in the period gives an empty recap', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = [listen(sec(2020, 1, 1), 'Long ago', 'Old')];
    const recap = await t.ask('month');
    expect(recap.recap).toMatchObject({ total: 0, counted: 0, songs: [], genres: [] });
    expect(recap.genreShare).toBe(0);
  });

  it('tells apart an unknown user, a private one and a service that rests', async () => {
    for (const [status, code] of [[404, 'user_not_found'], [401, 'private']] as const) {
      const t = setupRecap();
      t.lb.statsReply = () => statusReply(status);
      t.lb.listensReply = () => statusReply(status);
      await expect(t.ask()).rejects.toMatchObject({ code });
    }
  });
});

describe('one count at a time', () => {
  it('the same question again waits for the same count', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(1, 'One', 'Alpha')];
    const [a, b] = await Promise.all([t.ask(), t.ask()]);
    expect(a.recap).toEqual(b.recap);
    expect(t.urls('/stats/')).toHaveLength(1);
  });

  it('ends when nobody has asked for some seconds; the next question starts again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const t = setupRecap();
      t.lb.statsReply = () => new Response(null, { status: 204 });
      t.lb.listensReply = () => 'hang';
      const ask = () => t.clock.until(t.service.recap('listener', 'year', new AbortController().signal));
      for (let i = 0; i < 3; i++) expect(await ask()).toMatchObject({ done: false });
      expect(t.urls('/stats/')).toHaveLength(1);
      vi.advanceTimersByTime(RECAP_IDLE_MS - 1);
      await ask();
      vi.advanceTimersByTime(RECAP_IDLE_MS);
      await t.clock.settle();
      const before = t.calls.length;
      await t.clock.advance(60_000);
      expect(t.calls.length).toBe(before); // nothing goes on in the background
      await ask();
      expect(t.urls('/stats/')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('nothing about the user is logged or stored', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(1, 'One', 'Alpha', { id: sid(1) })];
    addSong(t.world, 1, 1);
    await t.ask('year', 'secret-listener');
    expect(t.logs.join('\n')).not.toContain('secret');
    const kept = JSON.stringify([...t.db.getSongs([sid(1)]).values(), t.db.counts()]);
    expect(kept).not.toContain('secret');
  });
});

describe('reading and merging', () => {
  it('periods begin at 0:00 UTC', () => {
    expect(periodStart('month', NOW)).toBe(sec(2026, 12, 1));
    expect(periodStart('year', NOW)).toBe(sec(2026, 1, 1));
    expect(periodStart('all', NOW)).toBe(0);
  });

  it('rows without a title, an artist or a count are skipped, wrong shapes are refused', () => {
    expect(parseStats(null)).toBeNull();
    expect(parseStats({ payload: { recordings: [], last_updated: 'x' } })).toBeNull();
    expect(() => parseStats({ payload: {} })).toThrow();
    expect(() => parseListensPage([])).toThrow();
    const stats = parseStats({ payload: { recordings: [stat(2, 'A', 'B feat. C'), stat(0, 'A', 'B'), { listen_count: 3 }], last_updated: 1, from_ts: 0 } })!;
    expect(stats.songs).toHaveLength(1);
    // Without the credited artists of the platform the guests are left out.
    expect(stats.songs[0]!.artists).toEqual([{ id: null, name: 'B' }]);
  });

  it('versions of a song by the same artist are one song', () => {
    const one = { artists: [{ id: null, name: 'Alpha' }], album: null, id: null };
    const merged = mergePlayed([
      { ...one, title: 'Song', artist: 'Alpha', count: 2, last: 5, album: 'Album' }, { ...one, title: 'Song (Remastered)', artist: 'Alpha feat. Beta', count: 3, last: 9, id: sid(1) },
      { ...one, title: 'Song', artist: 'Gamma', count: 1, last: 1 },
    ]);
    expect(merged.map((s) => [s.title, s.count, s.id, s.album])).toEqual([['Song (Remastered)', 5, sid(1), 'Album'], ['Song', 1, null, null]]);
  });
});

describe('the address /api/connect/listenbrainz/recap', () => {
  it('checks the platform, the user, the period and the fields, and never says the user name in a log', async () => {
    const t = setup({ auto: true });
    const asked: unknown[] = [];
    const recaps = { recap: async (...args: unknown[]) => { asked.push(args.slice(0, 2)); return { done: false as const, step: 'listens' as const, counted: 7 }; } };
    const api = createApi({ catalog: t.catalog, search: createSearch(t.catalog), pool: createPoolService(t.catalog), recaps });
    const server = http.createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const post = (path: string, body: unknown, method = 'POST') => new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path, headers: { 'Content-Type': 'application/json' } }, (res) => {
        let text = '';
        res.on('data', (chunk: Buffer) => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(method === 'POST' ? JSON.stringify(body) : undefined);
    });
    const path = '/api/connect/listenbrainz/recap';
    try {
      expect(await post(path, { user: ' listener ', period: 'year' })).toEqual({ status: 200, json: { done: false, step: 'listens', counted: 7 } });
      expect(asked).toEqual([['listener', 'year']]);
      for (const [body, code] of [
        [{ user: 'a/b', period: 'year' }, 'bad_user'], [{ user: 'a', period: 'week' }, 'bad_period'], [{ user: 'a' }, 'bad_period'], [{ user: 'a', period: 'year', name: 'x' }, 'unknown_field'], [[], 'bad_body'],
      ] as const) expect((await post(path, body)).json.error.code).toBe(code);
      expect((await post('/api/connect/spotify/recap', { user: 'a', period: 'year' })).status).toBe(404);
      expect((await post(path, null, 'GET')).status).toBe(405);
      expect(asked).toHaveLength(1);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
```

### 단계 18. `test/ui-connect.test.ts`

**18.1 찾기**

<!-- find -->
```ts
    expect($('.connect-confirm-text').textContent).toBe('연동을 해제하면 사용자 이름과 가져온 기록 2번이 지워져요. 직접 들은 기록은 그대로예요.');
```

**바꾸기**

<!-- replace -->
```ts
    expect($('.connect-confirm-text').textContent).toBe('연동을 해제하면 사용자 이름, 가져온 기록 2번, 받아 둔 리캡이 지워져요. 직접 들은 기록은 그대로예요.');
```

### 단계 19. `test/ui-platform-recap.test.ts` (새 파일)

전체 내용:

<!-- new -->
```ts
// @vitest-environment jsdom
/** The recap while ListenBrainz is connected: only what the platform reports, for a period, with progress, failures and deletion. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, readPlatformRecap } from '../src/api/client';
import type { PlatformRecap, RecapAnswer, RecapPeriod, RecapRequest } from '../src/api/types';
import { CONNECT_TEXTS } from '../src/ui/connect';
import { PLATFORM_RECAP_TEXTS as T, RECAP_TEXTS } from '../src/ui/recap';
import { isFresh, readRecaps, RECAP_FRESH_MS, RECAP_KEEP_MS, RECAP_KEY, writeRecap } from '../src/ui/recap-store';
import { STORAGE_KEY } from '../src/ui/storage';
import { $, abortError, all, byText, fakeApi, type FakeApi, flush, offline, PROFILE, S, start } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const NOW = Date.UTC(2026, 11, 26, 13);
const row = (label: string, count: number, share: number, sub: string | null = null) => ({ key: label, label, sub, count, share });
const recapOf = (period: RecapPeriod, extra: Partial<PlatformRecap> = {}): PlatformRecap => ({
  period, source: 'stats', songs: 2, capped: false, genreShare: 0.87, eraShare: 0.5, updatedAt: Date.UTC(2026, 11, 25, 5), degraded: false,
  recap: {
    total: 1234, counted: 1234, artists: [row(`${period} 가수`, 1234, 1)], songs: [row('없는 노래', 1000, 0.81, '누군가'), row('둘째', 234, 0.19, '누군가')],
    genres: [row('재즈', 9.5, 1)], eras: [row('90년대', 6, 1)], albums: [],
  },
  ...extra,
});
const account = { platform: 'listenbrainz' as const, user: 'listener' };
const LINK = { ...account, listens: [{ id: S.s03, at: 1_700_000_000_000 }], importedAt: 1_700_000_000_000, found: 1, missed: 0, scanned: 1, degraded: false };
const source = () => localStorage;

interface Ask { request: RecapRequest; signal: AbortSignal; answer: (a: RecapAnswer) => void; fail: (e: unknown) => void }
function withRecap(api: FakeApi = fakeApi()) {
  const asks: Ask[] = [];
  api.platformRecap = (request, signal) => new Promise((resolve, reject) => {
    asks.push({ request, signal, answer: resolve, fail: reject });
    signal.addEventListener('abort', () => reject(abortError()));
  });
  return { api, asks };
}
async function begin({ link = LINK as object | null, history = [S.s07] } = {}) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: PROFILE, history, settings: {}, ...(link ? { link } : {}) }));
  const { api, asks } = withRecap();
  api.importListens = () => new Promise(() => {});
  await start(true, api);
  return { api, asks };
}
const menu = async (item: string) => {
  $('.avatar').click();
  byText(item).click();
  await flush();
};
const lead = () => $('#recap-lead').textContent;
const state = () => ($('.rc-state').hidden ? null : $('.rc-state').textContent);
const spoken = () => all('.rc-list > li .sr-only').map((s) => s.textContent);
const period = (name: string) => all('.rc-periods button').find((b) => b.textContent === name)!;
const done = (recap: PlatformRecap): RecapAnswer => ({ done: true, recap });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the recap without a platform', () => {
  it('is the same as before: this app\'s listens, no periods, no request', async () => {
    const { asks } = await begin({ link: null });
    await menu(RECAP_TEXTS.menu);
    expect(lead()).toBe(RECAP_TEXTS.lead(1));
    expect($('.rc-periods').hidden).toBe(true);
    expect($('.rc-origin').hidden).toBe(true);
    expect(asks).toHaveLength(0);
  });
});

describe('the recap of a connected platform', () => {
  it('asks for this year when it opens, shows the progress, and then only what the platform reported, with its name', async () => {
    const { asks } = await begin();
    expect(asks).toHaveLength(0);
    await menu(RECAP_TEXTS.menu);
    expect(asks.map((a) => a.request)).toEqual([{ platform: 'listenbrainz', user: 'listener', period: 'year' }]);
    expect(all('.rc-periods button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['이번 달', 'false'], ['올해', 'true'], ['전체', 'false']]);
    expect(lead()).toBe('ListenBrainz에 기록된 들은 기록으로 만들어요. 이 앱에서 누른 노래는 넣지 않아요.');
    expect(state()).toBe('ListenBrainz에서 통계를 받고 있어요.');
    expect(spoken()).toEqual([]);
    asks[0]!.answer({ done: false, step: 'listens', counted: 3000 });
    await flush();
    expect(state()).toBe('ListenBrainz의 들은 기록을 세고 있어요. 지금까지 3,000번.');
    expect(asks).toHaveLength(2);
    asks[1]!.answer({ done: false, step: 'songs', counted: 3100 });
    await flush();
    expect(state()).toBe('노래의 장르와 발매 연도를 찾고 있어요.');
    asks[2]!.answer(done(recapOf('year')));
    await flush();
    expect(state()).toBeNull();
    expect(lead()).toBe('ListenBrainz에 기록된 들은 기록(올해) 1,234번을 셌어요. 이 앱에서 누른 노래는 넣지 않았어요.');
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    expect($('.rc-source').textContent).toContain('ListenBrainz가 2026년 12월 25일에 계산한 통계예요.');
    all('.rc-switch button').find((b) => b.textContent === '노래')!.click();
    expect(spoken()[0]).toBe('1위 없는 노래, 누군가 1,000번');
    all('.rc-switch button').find((b) => b.textContent === '장르')!.click();
    expect($('.rc-note').textContent).toBe('한 노래가 여러 장르에 걸치면 나눠서 셌어요. 장르를 아는 것은 들은 기록의 87%예요. 나머지는 뺐어요.');
    all('.rc-switch button').find((b) => b.textContent === '시대')!.click();
    expect($('.rc-note').textContent).toBe('발매 연도로 나눴어요. 연도를 아는 것은 들은 기록의 50%예요. 나머지는 뺐어요.');
    expect(T.eraShare(1)).toBe('발매 연도로 나눴어요.');
  });

  it('says honestly when not everything was counted', () => {
    const { recap } = recapOf('all');
    expect(T.source('ListenBrainz', recapOf('all', { capped: true, songs: 1000 }))).toContain('가장 많이 들은 1,000곡까지만 셌어요.');
    expect(T.source('ListenBrainz', recapOf('all', { source: 'listens', capped: true, updatedAt: null, recap: { ...recap, counted: 10_000 } })))
      .toBe('ListenBrainz의 들은 기록을 하나씩 셌어요. 최근 10,000번까지만 셌어요.');
  });

  it('another period stops the first question; closing the window stops it too', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    period('이번 달').click();
    await flush();
    expect(asks[0]!.signal.aborted).toBe(true);
    expect(asks[1]!.request.period).toBe('month');
    byText(RECAP_TEXTS.close).click();
    expect(asks[1]!.signal.aborted).toBe(true);
    await flush();
    expect(asks).toHaveLength(2);
  });

  it('keeps the answer: opened again it is there without a question until it is old, and 새로 받기 asks at once', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    asks[0]!.answer(done(recapOf('year')));
    await flush();
    byText(RECAP_TEXTS.close).click();
    await menu(RECAP_TEXTS.menu);
    expect(asks).toHaveLength(1);
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    byText(T.again).click();
    await flush();
    expect(asks).toHaveLength(2);
    expect(document.activeElement).toBe(period('올해'));
    // The old one stays while a newer one is on its way.
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    asks[1]!.fail(offline);
    await flush();
    expect(state()).toBe(offline.message);
    expect(spoken()).toEqual(['1위 year 가수 1,234번']);
    byText(T.retry).click();
    await flush();
    asks[2]!.answer(done(recapOf('year', { source: 'listens', updatedAt: null })));
    await flush();
    expect($('.rc-source').textContent).toContain('들은 기록을 하나씩 셌어요.');
    byText(RECAP_TEXTS.close).click();
    vi.setSystemTime(NOW + RECAP_FRESH_MS);
    await menu(RECAP_TEXTS.menu);
    expect(asks).toHaveLength(4);
  });

  it('a failure without anything to show says why and offers to try again', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    asks[0]!.fail({ code: 'user_not_found', message: 'ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.' });
    await flush();
    expect(state()).toBe('ListenBrainz에서 이 사용자를 찾지 못했어요. 이름을 확인해 주세요.');
    expect(byText(T.retry)).toBeDefined();
    expect(spoken()).toEqual([]);
  });

  it('a period without listens says so', async () => {
    const { asks } = await begin();
    await menu(RECAP_TEXTS.menu);
    asks[0]!.answer(done(recapOf('year', { songs: 0, recap: { total: 0, counted: 0, artists: [], songs: [], genres: [], eras: [], albums: [] }, genreShare: 0, eraShare: 0 })));
    await flush();
    expect(lead()).toBe('ListenBrainz에 기록된 들은 기록(올해)이 없어요. 다른 기간을 골라 보세요.');
    expect($('.rc-empty').hidden).toBe(true);
  });
});

describe('deleting', () => {
  const loaded = async () => {
    const t = await begin();
    await menu(RECAP_TEXTS.menu);
    t.asks[0]!.answer(done(recapOf('year')));
    await flush();
    byText(RECAP_TEXTS.close).click();
    expect(localStorage.getItem(RECAP_KEY)).not.toBeNull();
    return t;
  };

  it('disconnecting deletes the recap, and the next one is about this app again', async () => {
    await loaded();
    await menu('연동하기');
    byText(CONNECT_TEXTS.disconnect).click();
    byText(CONNECT_TEXTS.confirmYes).click();
    await flush();
    expect(localStorage.getItem(RECAP_KEY)).toBeNull();
    byText(CONNECT_TEXTS.close).click();
    await menu(RECAP_TEXTS.menu);
    expect(lead()).toBe(RECAP_TEXTS.lead(1));
  });

  it('clearing the listens deletes it too; the connection stays, so it is asked for again', async () => {
    const { asks } = await loaded();
    await menu('기록 지우기');
    expect(localStorage.getItem(RECAP_KEY)).toBeNull();
    await menu(RECAP_TEXTS.menu);
    expect(asks).toHaveLength(2);
  });

  it('deleting the profile deletes it', async () => {
    await loaded();
    await menu('프로필 삭제');
    all('dialog[open] button').find((b) => b.textContent === '삭제')!.click();
    await flush();
    expect(localStorage.getItem(RECAP_KEY)).toBeNull();
  });
});

describe('what is stored', () => {
  it('belongs to one account, is dropped when it is too old, and nothing broken gets through', () => {
    writeRecap(source, account, { at: NOW, recap: recapOf('year') });
    writeRecap(source, account, { at: NOW, recap: recapOf('month') });
    expect(Object.keys(readRecaps(source, account, NOW))).toEqual(['month', 'year']);
    expect(readRecaps(source, { ...account, user: 'someone else' }, NOW)).toEqual({});
    expect(readRecaps(source, account, NOW + RECAP_KEEP_MS)).toEqual({});
    localStorage.setItem(RECAP_KEY, '{broken');
    expect(readRecaps(source, account, NOW)).toEqual({});
    localStorage.setItem(RECAP_KEY, JSON.stringify({ version: 1, ...account, periods: { year: { at: NOW, recap: { ...recapOf('year'), recap: { total: 1 } } }, all: { at: NOW, recap: recapOf('year') } } }));
    expect(readRecaps(source, account, NOW)).toEqual({});
  });

  it('is fresh for six hours, and never across the start of a month or a year', () => {
    const at = Date.UTC(2026, 11, 31, 22);
    expect(isFresh({ at, recap: recapOf('all') }, at + RECAP_FRESH_MS - 1)).toBe(true);
    expect(isFresh({ at, recap: recapOf('all') }, at + RECAP_FRESH_MS)).toBe(false);
    expect(isFresh({ at, recap: recapOf('year') }, at + 3 * 3_600_000)).toBe(false);
    expect(isFresh({ at, recap: recapOf('month') }, at + 1000)).toBe(true);
  });
});

describe('the client', () => {
  const ask = (body: unknown) => {
    const seen: [string, RequestInit][] = [];
    const client = createApiClient((async (url: string, init: RequestInit) => {
      seen.push([url, init]);
      return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch);
    return { seen, answer: client.platformRecap!({ ...account, period: 'year' }, new AbortController().signal) };
  };
  it('sends the user and the period only, and checks the answer', async () => {
    const { seen, answer } = ask({ done: true, recap: recapOf('year') });
    await expect(answer).resolves.toEqual({ done: true, recap: recapOf('year') });
    expect(seen[0]![0]).toBe('/api/connect/listenbrainz/recap');
    expect(JSON.parse(seen[0]![1].body as string)).toEqual({ user: 'listener', period: 'year' });
    await expect(ask({ done: false, step: 'listens', counted: 3 }).answer).resolves.toEqual({ done: false, step: 'listens', counted: 3 });
    for (const wrong of [{}, { done: true }, { done: false, step: 'x', counted: 1 }, { done: true, recap: { ...recapOf('year'), genreShare: 2 } }]) {
      await expect(ask(wrong).answer).rejects.toMatchObject({ code: 'bad_response' });
    }
    expect(readPlatformRecap(null)).toBeNull();
  });
});
```

### 단계 20. `README.md`

**20.1 찾기**

<!-- find -->
```md
| 리캡 | 프로필 메뉴 `리캡 보기`: 들은 기록에서 가수, 노래, 장르, 시대, 앨범마다 1~10위 |
```

**바꾸기**

<!-- replace -->
```md
| 리캡 | 프로필 메뉴 `리캡 보기`: 들은 기록에서 가수, 노래, 장르, 시대, 앨범마다 1~10위. ListenBrainz를 연결하면 ListenBrainz에 기록된 것으로 만듭니다(이번 달, 올해, 전체) |
```

**20.2 찾기**

<!-- find -->
```md
- 밖으로 나가는 것은 검색어, 노래 id, 가수 id, 그리고 ▶를 누른 노래의 제목과 가수뿐입니다. 연동하면 ListenBrainz 사용자 이름이 ListenBrainz에만 전달됩니다.
- 들은 기록을 다른 서비스에 등록하지 않습니다.
- 프로필, 기록, 추천 조정은 localStorage(`tune:v3`)에만 저장됩니다. 받아 둔 노래는 `.data/`에 있고, 지워도 프로필은 남습니다.
```

**바꾸기**

<!-- replace -->
```md
- 밖으로 나가는 것은 검색어, 노래 id, 가수 id, 그리고 ▶를 누른 노래의 제목과 가수뿐입니다. 연동하면 ListenBrainz 사용자 이름이 ListenBrainz에만 전달됩니다(기록을 가져올 때와 리캡을 열 때).
- 들은 기록을 다른 서비스에 등록하지 않습니다.
- 프로필, 기록, 추천 조정은 localStorage(`tune:v3`)에만 저장됩니다. 연동한 리캡의 순위는 `tune:recap`에 최대 30일 두고, 연동 해제·기록 지우기·프로필 삭제 때 지웁니다. 받아 둔 노래는 `.data/`에 있고, 지워도 프로필은 남습니다.
```

### 단계 21. `docs/2026-12-26-live-catalog-design.md`

**21.1 찾기**

<!-- find -->
```md
`LB/lb-radio/*`, `LB/stats/*`, `LB/popularity/top-recordings-for-artist/*`는 문서에는 있지만, 부르면 상태 200과 함께 **"Verifying your browser" HTML**이 온다. 자동 접속을 막는 것이므로 쓰지 않는다. 가수의 인기곡은 ⑦+⑤로 대신한다.
```

**바꾸기**

<!-- replace -->
```md
`LB/stats/user/<이름>/recordings`는 2026-12-26에 다시 확인하니 JSON이 와서 연동한 리캡에만 쓴다(19장). 막히면 그 주소만 10분 쉬고 우회하지 않는다. `LB/lb-radio/*`, 그 밖의 `LB/stats/*`, `LB/popularity/top-recordings-for-artist/*`는 문서에는 있지만, 부르면 상태 200과 함께 **"Verifying your browser" HTML**이 온다. 자동 접속을 막는 것이므로 쓰지 않는다. 가수의 인기곡은 ⑦+⑤로 대신한다.
```

**21.2 찾기**

<!-- find -->
```md

### 5.4 노래 모음 만들기 (`pool.ts`)
```

**바꾸기**

<!-- replace -->
````md

- **연동한 리캡 (`server/platform-recap.ts`, 19장):**

```ts
// POST /api/connect/listenbrainz/recap   { user, period: 'month' | 'year' | 'all' }  → 200 RecapAnswer (src/api/types.ts)
//   { done: false, step, counted } 이면 화면이 바로 다시 묻는다(한 번에 최대 약 1초). { done: true, recap } 이면 끝.
//   검사와 오류는 import와 같고, 기간이 다르면 400 bad_period. 8초 동안 아무도 묻지 않으면 세기를 멈춘다. 90초 제한.
```

### 5.4 노래 모음 만들기 (`pool.ts`)
````

**21.3 찾기**

<!-- find -->
```md
- **음악 플랫폼 연동(17장)을 쓴 경우에만** 사용자가 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달된다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻는다(사용자 이름은 보내지 않는다). 사용자 이름은 이 브라우저의 `tune:v3`(`link`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않는다. 가져온 기록(노래 id와 들은 시각)은 이 브라우저에만 저장되며 이 컴퓨터를 떠나지 않는다(노래 모음 요청에 노래 id로만 들어간다). **ListenBrainz에는 아무것도 올리지 않는다**(제출 API를 부르지 않는다). `연동 해제`나 `프로필 삭제`는 사용자 이름과 가져온 기록을 지우고, `기록 지우기`는 가져온 기록도 지운다. 토큰과 API 키는 받지도 저장하지도 않는다.
```

**바꾸기**

<!-- replace -->
```md
- **음악 플랫폼 연동(17장)을 쓴 경우에만** 사용자가 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달된다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻는다(사용자 이름은 보내지 않는다). 사용자 이름은 이 브라우저의 `tune:v3`(`link`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않는다. 가져온 기록(노래 id와 들은 시각)은 이 브라우저에만 저장되며 이 컴퓨터를 떠나지 않는다(노래 모음 요청에 노래 id로만 들어간다). **ListenBrainz에는 아무것도 올리지 않는다**(제출 API를 부르지 않는다). `연동 해제`나 `프로필 삭제`는 사용자 이름과 가져온 기록을 지우고, `기록 지우기`는 가져온 기록도 지운다. 토큰과 API 키는 받지도 저장하지도 않는다. 연동한 상태에서 `리캡 보기`를 열면 같은 사용자 이름으로 ListenBrainz의 통계(없으면 들은 기록 최대 10,000번)를 받는다. 서버는 세는 동안만 메모리에 두고 저장하지 않는다. 브라우저에는 순위와 숫자만 `tune:recap`에 최대 30일 두며, `연동 해제`·`기록 지우기`·`프로필 삭제`가 지운다.
```

**21.4 찾기**

<!-- find -->
```md
- **순위 조정:** `Move.list`에 옮긴 목록을 적는다(`종합`이면 없음). 정확한 자리는 그 목록에서만, 두 곡의 순서는 모든 목록에서 지킨다.

```

**바꾸기**

<!-- replace -->
```md
- **순위 조정:** `Move.list`에 옮긴 목록을 적는다(`종합`이면 없음). 정확한 자리는 그 목록에서만, 두 곡의 순서는 모든 목록에서 지킨다.

## 19. 연결한 플랫폼의 리캡 (2026-12-26)

구현 지시서: `docs/impl/v2/2-platform-recap.md`. 서버 `server/platform-recap.ts`, 계산 `playedRecap`(`src/core/recap.ts`), 화면 `src/ui/platform-recap.ts`(상태)·`recap-store.ts`(저장)·`recap.ts`(창).

- **셈:** 연결했으면 플랫폼이 준 것만 센다. 연달아 같은 곡도 모두 센다. 제목(`plainTitle`)과 주 가수가 같으면 한 곡이다. 추천 계산과 추천 카테고리는 전처럼 `counted()`를 쓴다.
- **받는 순서:** ① `GET LB/stats/user/<이름>/recordings?range=this_month|this_year|all_time&count=1000`. 기간의 시작이 맞고 7일 안에 계산된 것만 쓴다. 더 오래됐으면 마지막 들은 기록 1개를 보고, 그 뒤로 들은 것이 없을 때만 쓴다. ② 못 쓰면 `GET LB/user/<이름>/listens?count=1000&max_ts=…`를 기간의 시작까지, 최대 10번.
- **막혔을 때:** `upstream.request`의 `area: 'stats'`는 봇 확인 페이지가 와도 통계 주소만 10분 쉬게 한다. 다른 주소의 차단은 전처럼 호스트 전체를 쉬게 한다. 204는 빈 답(null)이다.
- **장르와 시대:** 많이 들은 500곡을 노래 정보(④, 100곡씩)로 찾는다. 노래 모음과 같은 방식(`chooseTags` → `vectorizeTags` → `genresOf`)이고, 저장된 노래는 다시 묻지 않는다.
- **측정 (공개 계정 하나):** 올해 349번 172곡 → 4초, 장르·연도 98.6%. 전체는 통계로 66,555번(1,000곡) 10초, 63%. 통계 없이 10,000번(3,481곡)을 세면 32초, 51%.

```

### 단계 22. `docs/2026-12-26-work-log.md`

**22.1 찾기**

<!-- find -->
```md
- `종합`의 결과는 전과 같다(같은 모음, 같은 계산). 기존 테스트는 바꾸지 않았다.

```

**바꾸기**

<!-- replace -->
```md
- `종합`의 결과는 전과 같다(같은 모음, 같은 계산). 기존 테스트는 바꾸지 않았다.

---

## 연결한 플랫폼의 리캡 (2026-12-26)

지시서: `docs/impl/v2/2-platform-recap.md`. 규칙: 설계 문서 19장.

- 새 파일: `server/platform-recap.ts`, `src/ui/platform-recap.ts`, `src/ui/recap-store.ts`, 테스트 `server-platform-recap`, `ui-platform-recap`.
- 고친 파일: `server/{upstream,config,routes,index}.ts`, `src/core/{recap,index}.ts`, `src/api/{types,client}.ts`, `src/ui/{recap,app,storage,connect}.ts`, `src/ui/recap.css`.
- `stats` 주소를 다시 확인했다: 2026-12-26에 JSON이 왔다(전에는 봇 확인 페이지). 다시 막히면 들은 기록을 센다.
- 바뀐 기존 테스트 1개: `ui-connect.test.ts`의 연동 해제 문구.

```

### 단계 23. `docs/backlog.md`

**23.1 찾기**

<!-- find -->
```md
- **음악 플랫폼 정보로 만드는 리캡** (2026-12-26 요청). 음악 플랫폼 API를 연결했을 때는 그 플랫폼 API가 주는 정보를 바탕으로 리캡을 보여 준다.
  - 지금: `리캡 보기`는 앱에서 누른 기록과 ListenBrainz에서 가져온 기록을 합쳐 센다(`src/core/recap.ts`, `app.ts`의 `counted()`). 가져온 기록은 최근 300번 중 노래를 찾은 것만, 앱 기록과 합쳐 최대 100번이라 플랫폼에서 실제로 들은 양과 다르다.
  - 바꿀 것: 연결했으면 플랫폼이 주는 들은 기록(횟수, 기간)을 바탕으로 가수·노래·장르·시대·앨범 Top 10을 만든다. 추천 계산에 쓰는 100번 한도와 따로 둔다.
  - 시작 전에 정할 것: 앱에서 누른 기록을 합칠지 뺄지, 기간(이번 달, 올해, 전체), 연결하지 않았을 때 지금 리캡을 그대로 둘지, 카탈로그에서 찾지 못한 노래도 셀지.
  - 먼저 확인할 것: 플랫폼마다 API가 주는 정보가 다르다. 지금 연결되는 것은 ListenBrainz뿐이며, 통계 주소(`stats`)는 전에 봇 차단 페이지가 나와 쓰지 않기로 했으므로 들은 기록(`listens`)을 직접 세는 방법부터 본다. 개인정보 문장(README, 설계 문서 8장)도 함께 고친다.
```

**바꾸기**

<!-- replace -->
```md
- **음악 플랫폼 정보로 만드는 리캡** (완료, 2026-12-26): 연결하면 ListenBrainz에 기록된 것만으로 이번 달·올해·전체 리캡을 만든다. 설계 문서 19장, [impl/v2/2-platform-recap.md](impl/v2/2-platform-recap.md).
```

### 단계 24. `docs/user-guide.md`

**24.1 찾기**

<!-- find -->
```md
- **`연동하기`에서 ListenBrainz를 연결했을 때만** 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달됩니다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻습니다(사용자 이름은 보내지 않습니다). 사용자 이름은 이 브라우저(`tune:v3`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않습니다. 가져온 기록(노래 id와 들은 시각)도 이 브라우저에만 저장됩니다. **ListenBrainz에는 아무것도 올리지 않으며**, 토큰과 API 키는 받지도 저장하지도 않습니다. `가져오기` 버튼을 누르기 전에는 아무 요청도 나가지 않습니다.
```

**바꾸기**

<!-- replace -->
```md
- **`연동하기`에서 ListenBrainz를 연결했을 때만** 입력한 ListenBrainz 사용자 이름이 이 서버를 거쳐 ListenBrainz(`api.listenbrainz.org`)에만 전달됩니다. 그 사용자의 공개된 최근 들은 기록 300번을 받고, 노래 id가 없는 곡은 제목과 가수 이름만 ListenBrainz Labs(`acr-lookup`)에 묻습니다(사용자 이름은 보내지 않습니다). 사용자 이름은 이 브라우저(`tune:v3`)에만 저장되고, 서버는 저장하지도 로그에 남기지도 않습니다. 가져온 기록(노래 id와 들은 시각)도 이 브라우저에만 저장됩니다. **ListenBrainz에는 아무것도 올리지 않으며**, 토큰과 API 키는 받지도 저장하지도 않습니다. `가져오기` 버튼을 누르기 전에는 아무 요청도 나가지 않습니다. 연결한 뒤 `리캡 보기`를 열면 사용자 이름으로 ListenBrainz의 통계(없으면 들은 기록 최대 10,000번)를 받습니다. 서버는 이것도 저장하지 않고, 노래의 태그와 연도만 노래 정보로 남깁니다.
```

**24.2 찾기**

<!-- find -->
```md

## 음악 플랫폼 연동
```

**바꾸기**

<!-- replace -->
```md

## 연결한 플랫폼의 리캡

ListenBrainz를 연결한 동안 `리캡 보기`는 **ListenBrainz에 기록된 것만** 셉니다. 이 앱에서 누른 노래는 넣지 않고, 창 맨 위에 그렇게 적습니다. 연결하지 않으면 리캡은 전과 같습니다.

- 기간은 `이번 달`, `올해`(처음 값), `전체`입니다. 달과 해는 ListenBrainz처럼 세계 표준시(UTC) 0시에 시작합니다.
- 같은 곡을 연달아 들은 것도 모두 셉니다. 우리 노래 모음에 없는 노래도 셉니다(이름, 가수, 앨범이 기록에 들어 있습니다).
- 먼저 ListenBrainz가 계산해 둔 통계를 받습니다(가장 많이 들은 노래 1,000곡까지). 통계가 없거나, 오래됐거나, 받을 수 없으면 들은 기록을 최근 것부터 1,000번씩 최대 10,000번까지 셉니다. 어느 쪽인지, 다 세지 못했으면 어디까지인지 창 아래에 적습니다.
- 장르와 시대는 많이 들은 500곡의 태그와 발매 연도(MusicBrainz, ListenBrainz를 거쳐 받음)로 나눕니다. 들은 기록의 몇 %를 알 수 있었는지 함께 적습니다.
- 받은 순위는 이 브라우저(`tune:recap`)에 두고 6시간 동안은 다시 묻지 않습니다. `새로 받기`로 바로 다시 받습니다. 30일이 지나거나 `연동 해제`, `기록 지우기`, `프로필 삭제`를 하면 지워집니다.

## 음악 플랫폼 연동
```

**24.3 찾기**

<!-- find -->
```md
6. `연동 해제`는 먼저 `연동을 해제하면 사용자 이름과 가져온 기록 N번이 지워져요. 직접 들은 기록은 그대로예요.`를 묻고(`취소`, `해제`), 해제하면 사용자 이름과 가져온 기록을 지웁니다.
```

**바꾸기**

<!-- replace -->
```md
6. `연동 해제`는 먼저 `연동을 해제하면 사용자 이름, 가져온 기록 N번, 받아 둔 리캡이 지워져요. 직접 들은 기록은 그대로예요.`를 묻고(`취소`, `해제`), 해제하면 사용자 이름과 가져온 기록을 지웁니다.
```

## 7. 확인

```bash
npx tsc --noEmit          # 출력 없음
npm test                  # 1180 + 새 35 = 1215 통과. 바뀐 기존 테스트 1개: `ui-connect.test.ts`의 연동 해제 문구
npm run build             # built
```

시간을 재는 테스트 2개(`core-real-data`, `ui-layout-pools`)는 컴퓨터가 바쁘면 시간 초과로 실패할 수 있다. 그때는 그 파일만 다시 돌린다.

서버 띄우기와 끄기:

```bash
D=$(mktemp -d); PORT=5402 DATA_DIR=$D node --disable-warning=ExperimentalWarning server/index.ts > $D/log 2>&1 & P=$!
# … 확인 …
kill $P
```

실제 확인(한 번만): 지시서 D가 정한 공개 계정으로 `POST /api/connect/listenbrainz/recap`에 `{"user":"rob","period":"year"}`를 `done: true`가 올 때까지 보낸다(4초쯤). 서버 로그에 사용자 이름이 없어야 한다. 브라우저에서는 연결한 상태로 `리캡 보기` → 진행 문장 → `올해` 순위와 출처 → `장르`의 비율 → `이번 달`(없으면 `…이 없어요. 다른 기간을 골라 보세요.`), 휴대폰에서 창의 가로 넘침 없음, 콘솔 오류 0.

## 8. 하지 말 것

- 봇 확인 페이지를 다시 부르거나 브라우저처럼 꾸미지 않는다. `stats`의 다른 주소는 쓰지 않는다.
- 앱에서 누른 기록을 섞지 않는다. 추천 계산에 이 숫자를 쓰지 않는다.
- 들은 기록 자체를 브라우저나 서버에 저장하지 않는다.

## 9. 알려진 한계와 겹치는 곳

- 통계는 가장 많이 들은 1,000곡까지라, 아주 많이 들은 사람의 `전체`는 그 안에서 센 값이다(창에 적는다).
- 한국 시간과 UTC의 차이로 달과 해의 첫 9시간은 앞 기간에 들어간다.
- 화면 글과 파일이 6번(장르 세분화)의 이름표를 따른다: `GENRES`의 12개 이름을 그대로 쓴다. 6번이 `recap.ts`에 둘째 단계를 넣는다면 `playedRecap`도 함께 봐야 한다.
