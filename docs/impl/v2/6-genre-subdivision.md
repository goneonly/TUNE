# 6. 장르 세분화 (MusicBrainz 표준)

작성일: 2026-12-26. 적용 순서: 1 → 2 → 3 → 4 → 5 → **6**. **1~5번이 적용된 상태를 전제로 한다**(1번의 `engine()`, 2번의 `playedRecap`, 5번의 `genresNow()`를 쓴다).

## Sonnet에게

1. 이 문서와 저장소만으로 그대로 구현한다. 정해지지 않은 것은 없다. 코드는 동작을 확인한 시제품에서 그대로 옮긴 것이므로 고쳐 쓰지 않는다.
2. `찾을 글`은 그 파일에 **정확히 한 번** 나온다. 앞 단계부터 차례로 바꾼다. 못 찾으면 추측하지 말고, 같은 뜻의 자리를 찾아 가장 작게 고친 뒤 작업 로그에 적는다. 줄 번호는 쓰지 않는다.
3. **git 쓰기 금지**(commit, push, branch, PR). 사용자가 한다.
4. 개인정보를 요청, 로그, 코드에 넣지 않는다. 외부 요청은 호스트당 1.1초에 1번(iTunes 3.1초), 봇 차단은 우회하지 않는다. 새 의존성, 내려받기, 브랜드 로고 금지.
5. 확인용 서버는 포트 5403과 임시 `DATA_DIR`로 띄우고 그 pid만 끈다. 5173은 사용자의 것이다. 시험용 브라우저는 `--mute-audio`.

## 1. 요청과 완료 기준

사용자: "장르를 좀 더 세분화하되 표준을 준수하는 선에서."

- [ ] 큰 장르 12개의 id와 이름은 그대로, 그 아래에 MusicBrainz 공식 이름의 세부 장르 61개.
- [ ] 가입 2단계에서 고른 장르 아래에 **접힌** `세부 장르까지 고르기 (선택)`. 건너뛰는 사람에게는 단계도 누르는 횟수도 늘지 않는다.
- [ ] 설명창, 추천된 까닭, 리캡의 장르 줄, 내 취향에 나온다. 세부 장르를 모르는 노래는 큰 장르만 나온다.
- [ ] 하나도 고르지 않은 사람의 추천은 이전과 똑같다.
- [ ] 옛 저장 자료를 읽고, 옛 코드도 새 자료를 읽는다. 서버로 보내지 않는다.
- [ ] `npm test`, `npx tsc --noEmit`, `npm run build` 통과.

## 2. 표준과 고른 근거

- 출처: MusicBrainz 공식 장르 목록 `https://musicbrainz.org/ws/2/genre/all?fmt=txt`, 2026-12-26에 받음, 2,232개. 주소와 형식은 `https://musicbrainz.org/doc/MusicBrainz_API`에 있다. 라이선스는 `https://musicbrainz.org/doc/MusicBrainz_Database`: 핵심 자료 CC0, 태그와 장르 연결 등 보조 자료 CC BY-NC-SA 3.0. 이름 목록이 어느 쪽인지 따로 적혀 있지 않아 더 엄격한 CC BY-NC-SA 3.0으로 다룬다(README가 이미 표시함).
- 빈도: 앱이 실제로 받아 둔 노래 3,243곡 중 태그가 있는 2,783곡에서 센 곡 수. 큰 장르마다 15곡 이상 나온 공식 이름을 많은 순으로 최대 6개 골랐다. 큰 장르 이름과 같은 것(`pop`, `rock`, `jazz`, `ballad`, `dance` 등)은 뺐다.

| 큰 장르 | 세부 장르(곡 수) |
|---|---|
| K-pop | 없음. 공식 목록의 `korean ballad`는 4곡, `trot`은 0곡이다 |
| 팝 | pop rock 395, dance-pop 341, synth-pop 235, electropop 166, indie pop 130, alternative pop 88 |
| 록 | classic rock 222, hard rock 138, blues rock 63, arena rock 53, art rock 38, progressive rock 26 |
| 얼터너티브·인디 | alternative rock 285, indie rock 124, new wave 89, grunge 31, dream pop 30, indietronica 24 |
| 힙합 | pop rap 201, trap 165, hardcore hip hop 53, conscious hip hop 51, cloud rap 44, alternative hip hop 38 |
| R&B·소울 | contemporary r&b 301, soul 119, funk 87, alternative r&b 86, neo soul 70, pop soul 38 |
| 일렉트로닉·댄스 | house 169, disco 110, electro 108, electronica 64, electro house 54, downtempo 53 |
| 재즈 | hard bop 72, cool jazz 63, bebop 59, post-bop 40, modal jazz 21, jazz fusion 17 |
| 컨트리·포크 | folk rock 86, folk 50, folk pop 37, country rock 31, country pop 21, indie folk 21 |
| 메탈 | heavy metal 108, alternative metal 42, thrash metal 25, nu metal 17, speed metal 16, glam metal 15 |
| 레게 | roots reggae 68, dancehall 20, ska 18, dub 16 |
| 발라드·싱어송라이터 | soft rock 136, singer-songwriter 64, piano rock 15 |

부모가 둘인 것: `pop rock`(팝, 록), `indie pop`(팝, 얼터너티브·인디), `soft rock`(발라드, 록). 두 부모를 다 고르면 첫 줄에 한 번만 보인다.

## 3. 결정과 이유

| 항목 | 결정 | 이유 |
|---|---|---|
| 노래의 세부 장르 | 주 장르 아래 태그 중 가장 많이 달린 것 하나 | 큰 장르와 늘 맞는다. 노래의 68%에 있다(K-pop 0%, 나머지 78~100%) |
| 가입 화면 | `<details>`로 접음, 알약 버튼(`aria-pressed`, 높이 44px), 강도 없음 | 원하는 사람만 펼친다 |
| 큰 장르를 해제하면 | 그 아래 고른 것도 사라진다 | 부모 없는 세부 장르는 뜻이 없다 |
| 추천 | 고른 태그를 취향 벡터에 `부모 강도 × 1`만큼 더한다 | 0.3~2.5를 재 보았다. 1에서 취향 곡 중 그 장르가 21 → 37%, 추천 5곡 중 21 → 35%, 추천의 81%는 그대로. 더 세면 큰 장르가 묻힌다 |
| 안 고른 사람 | 54가지 경우 결과가 이전 코드와 완전히 같음 | 필드가 없으면 계산이 같다 |
| 서버 | 보내지 않는다 | 서버는 모르는 항목을 거절한다. 노래 모음은 큰 장르로 모은다 |
| 저장 | 프로필의 `small`, 비면 필드 없음, 버전 3 그대로 | 옛 코드는 모르는 필드를 무시한다. 다만 옛 코드가 다시 저장하면 `small`은 사라진다 |
| 색과 영역, 배치 | 큰 장르 그대로 | 색 61개는 구별할 수 없다 |

## 4. 지금 있는 것과 공유 파일

- `src/core/genres.ts`(`GENRES`, 바꾸지 않음), `src/core/taste.ts`(`tasteVector`, `pickTasteSongs`), `src/ui/signup.ts`(2단계 `genreBubbles`), `src/ui/profile.ts`(`cleanProfile`, `tasteOf`), `src/ui/tree.ts`(`showTooltip`), `src/ui/panel.ts`(노래 화면, 내 취향).
- **다른 지시서와 겹치는 곳:** `src/core/recap.ts`의 `listenRecap`과 2번이 만든 `playedRecap`(둘 다 `smallTally()`를 쓴다), `src/ui/recap.ts`의 장르 설명 문장, `src/ui/panel.ts`와 `src/ui/app.ts`의 `createPanel({`(1번), `src/core/index.ts`. `기존 테스트`는 고치지 않는다.

## 5. 코드

#### 6-1. 새 파일 `src/core/small-genres.ts` (전체)

````ts
// Small genres below the 12 big ones. The names are the official genre names of MusicBrainz, exactly as its genre list spells them
// (https://musicbrainz.org/ws/2/genre/all?fmt=txt, 2,232 names, read on 2026-12-26; tags and genres of MusicBrainz: CC BY-NC-SA 3.0,
// https://musicbrainz.org/doc/MusicBrainz_Database). Only the names that the app needs are kept here; nothing is asked for at run time.
// Chosen by how often they occur among the 2,783 tagged songs of the app's real data: at most the 6 most frequent per big genre, each in
// 15 songs or more. K-pop has none: MusicBrainz knows no small genre of it that our songs carry.
import { GENRES } from './genres.ts';
import type { GenreId } from './genres.ts';
import type { Tag } from './types.ts';

/** id = the MusicBrainz name = the tag of the songs. parents: the big genres it belongs to, the main one first. */
export const SMALL_GENRES = [
  { id: 'pop rock', label: '팝 록', parents: ['pop', 'rock'] },
  { id: 'dance-pop', label: '댄스 팝', parents: ['pop'] },
  { id: 'synth-pop', label: '신스팝', parents: ['pop'] },
  { id: 'electropop', label: '일렉트로팝', parents: ['pop'] },
  { id: 'indie pop', label: '인디 팝', parents: ['pop', 'alternative'] },
  { id: 'alternative pop', label: '얼터너티브 팝', parents: ['pop'] },
  { id: 'classic rock', label: '클래식 록', parents: ['rock'] },
  { id: 'hard rock', label: '하드 록', parents: ['rock'] },
  { id: 'blues rock', label: '블루스 록', parents: ['rock'] },
  { id: 'arena rock', label: '아레나 록', parents: ['rock'] },
  { id: 'art rock', label: '아트 록', parents: ['rock'] },
  { id: 'progressive rock', label: '프로그레시브 록', parents: ['rock'] },
  { id: 'alternative rock', label: '얼터너티브 록', parents: ['alternative'] },
  { id: 'indie rock', label: '인디 록', parents: ['alternative'] },
  { id: 'new wave', label: '뉴 웨이브', parents: ['alternative'] },
  { id: 'grunge', label: '그런지', parents: ['alternative'] },
  { id: 'dream pop', label: '드림 팝', parents: ['alternative'] },
  { id: 'indietronica', label: '인디트로니카', parents: ['alternative'] },
  { id: 'pop rap', label: '팝 랩', parents: ['hiphop'] },
  { id: 'trap', label: '트랩', parents: ['hiphop'] },
  { id: 'hardcore hip hop', label: '하드코어 힙합', parents: ['hiphop'] },
  { id: 'conscious hip hop', label: '컨셔스 힙합', parents: ['hiphop'] },
  { id: 'cloud rap', label: '클라우드 랩', parents: ['hiphop'] },
  { id: 'alternative hip hop', label: '얼터너티브 힙합', parents: ['hiphop'] },
  { id: 'contemporary r&b', label: '컨템퍼러리 R&B', parents: ['rnb'] },
  { id: 'soul', label: '소울', parents: ['rnb'] },
  { id: 'funk', label: '펑크(funk)', parents: ['rnb'] },
  { id: 'alternative r&b', label: '얼터너티브 R&B', parents: ['rnb'] },
  { id: 'neo soul', label: '네오 소울', parents: ['rnb'] },
  { id: 'pop soul', label: '팝 소울', parents: ['rnb'] },
  { id: 'house', label: '하우스', parents: ['electronic'] },
  { id: 'disco', label: '디스코', parents: ['electronic'] },
  { id: 'electro', label: '일렉트로', parents: ['electronic'] },
  { id: 'electronica', label: '일렉트로니카', parents: ['electronic'] },
  { id: 'electro house', label: '일렉트로 하우스', parents: ['electronic'] },
  { id: 'downtempo', label: '다운템포', parents: ['electronic'] },
  { id: 'hard bop', label: '하드 밥', parents: ['jazz'] },
  { id: 'cool jazz', label: '쿨 재즈', parents: ['jazz'] },
  { id: 'bebop', label: '비밥', parents: ['jazz'] },
  { id: 'post-bop', label: '포스트 밥', parents: ['jazz'] },
  { id: 'modal jazz', label: '모달 재즈', parents: ['jazz'] },
  { id: 'jazz fusion', label: '재즈 퓨전', parents: ['jazz'] },
  { id: 'folk rock', label: '포크 록', parents: ['country'] },
  { id: 'folk', label: '포크', parents: ['country'] },
  { id: 'folk pop', label: '포크 팝', parents: ['country'] },
  { id: 'country rock', label: '컨트리 록', parents: ['country'] },
  { id: 'country pop', label: '컨트리 팝', parents: ['country'] },
  { id: 'indie folk', label: '인디 포크', parents: ['country'] },
  { id: 'heavy metal', label: '헤비메탈', parents: ['metal'] },
  { id: 'alternative metal', label: '얼터너티브 메탈', parents: ['metal'] },
  { id: 'thrash metal', label: '스래시 메탈', parents: ['metal'] },
  { id: 'nu metal', label: '뉴 메탈', parents: ['metal'] },
  { id: 'speed metal', label: '스피드 메탈', parents: ['metal'] },
  { id: 'glam metal', label: '글램 메탈', parents: ['metal'] },
  { id: 'roots reggae', label: '루츠 레게', parents: ['reggae'] },
  { id: 'dancehall', label: '댄스홀', parents: ['reggae'] },
  { id: 'ska', label: '스카', parents: ['reggae'] },
  { id: 'dub', label: '덥', parents: ['reggae'] },
  { id: 'soft rock', label: '소프트 록', parents: ['ballad', 'rock'] },
  { id: 'singer-songwriter', label: '싱어송라이터', parents: ['ballad'] },
  { id: 'piano rock', label: '피아노 록', parents: ['ballad'] },
] as const satisfies readonly { id: string; label: string; parents: readonly GenreId[] }[];

export type SmallGenreId = (typeof SMALL_GENRES)[number]['id'];

const BY_ID = new Map<string, (typeof SMALL_GENRES)[number]>(SMALL_GENRES.map((g) => [g.id, g]));
export const smallGenreLabel = (id: SmallGenreId): string => BY_ID.get(id)!.label;
const belongsTo = (id: SmallGenreId, big: GenreId) => (BY_ID.get(id)!.parents as readonly GenreId[]).includes(big);

/** The small genres of a big one, in the order they are shown: its own first, then those it shares with another. */
export function smallGenresOf(big: GenreId): SmallGenreId[] {
  const own = SMALL_GENRES.filter((g) => g.parents[0] === big);
  return [...own, ...SMALL_GENRES.filter((g) => g.parents[0] !== big && belongsTo(g.id, big))].map((g) => g.id);
}

/** Known names only, each once, in the order of SMALL_GENRES, and only below a chosen big genre. */
export function cleanSmall(value: unknown, isChosen: (big: GenreId) => boolean): SmallGenreId[] {
  if (!Array.isArray(value)) return [];
  return SMALL_GENRES.filter((g) => value.includes(g.id) && g.parents.some(isChosen)).map((g) => g.id);
}

/** The small genre of a song within its big one (mainGenres): the most used of its tags that lies there; null when none does. */
export function smallGenreOf(tags: readonly Tag[], big: GenreId | undefined): SmallGenreId | null {
  if (big === undefined) return null;
  let small: SmallGenreId | null = null;
  let most = 0;
  for (const id of smallGenresOf(big)) {
    const count = tags.find((t) => t.name === id)?.count ?? 0;
    if (count > most) [small, most] = [id, count];
  }
  return small;
}

/** "팝 · 댄스 팝", or "팝" when no small genre is known; null without a genre. */
export function genreText(tags: readonly Tag[], big: GenreId | undefined): string | null {
  if (big === undefined) return null;
  const small = smallGenreOf(tags, big);
  const name = GENRES.find((g) => g.id === big)!.label;
  return small === null ? name : `${name} · ${smallGenreLabel(small)}`;
}
````

#### 6-2. 바꾸기 `src/core/types.ts`

찾을 글:

````ts
import type { EraId, GenreId } from './genres.ts';
````

바꿀 글:

````ts
import type { EraId, GenreId } from './genres.ts';
import type { SmallGenreId } from './small-genres.ts';
````

#### 6-3. 바꾸기 `src/core/types.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  eras: EraId[];
}

export const NO_TASTE
````

바꿀 글:

````ts
  eras: EraId[];
  /** Small genres below the chosen big ones (small-genres.ts). Optional: without any, everything is as if there were none. Stays in the browser. */
  small?: readonly SmallGenreId[];
}

export const NO_TASTE
````

#### 6-4. 바꾸기 `src/core/taste.ts`

찾을 글:

````ts
/** Step 1. Follows the order of GENRES, so the order of the answers never matters. */
export function tasteVector(genres: Taste['genres']): TagVector {
````

바꿀 글:

````ts
/** How much a chosen small genre adds to the taste, for a strength of 1; a tag of a big genre has about 0.3. */
const SMALL_LIFT = 1;

/** Step 1. Follows the order of GENRES, so the order of the answers never matters. `small`: chosen small genres (small-genres.ts). */
export function tasteVector(genres: Taste['genres'], small: Taste['small'] = []): TagVector {
````

#### 6-5. 바꾸기 `src/core/taste.ts`

찾을 글:

````ts
    if (strength > 0) for (const [tag, x] of unit) vector.set(tag, (vector.get(tag) ?? 0) + strength * x);
  }
````

바꿀 글:

````ts
    if (strength > 0) for (const [tag, x] of unit) vector.set(tag, (vector.get(tag) ?? 0) + strength * x);
  }
  for (const { id, parents } of small.length ? SMALL_GENRES : []) {
    const strength = Math.max(...parents.map((big) => genres[big] ?? 0));
    if (strength > 0 && small.includes(id)) vector.set(id, (vector.get(id) ?? 0) + strength * SMALL_LIFT);
  }
````

#### 6-6. 바꾸기 `src/core/taste.ts`

찾을 글:

````ts
  const wanted = tasteVector(taste.genres);
````

바꿀 글:

````ts
  const wanted = tasteVector(taste.genres, taste.small);
````

#### 6-7. 바꾸기 `src/core/taste.ts`

찾을 글:

````ts
import { byValueThenId } from './order.ts';
````

바꿀 글:

````ts
import { byValueThenId } from './order.ts';
import { SMALL_GENRES } from './small-genres.ts';
````

#### 6-8. 바꾸기 `src/core/index.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
tasteVector(taste.genres),
````

바꿀 글:

````ts
tasteVector(taste.genres, taste.small),
````

#### 6-9. 바꾸기 `src/core/index.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
export { KOREAN_NAMES }
````

바꿀 글:

````ts
export { cleanSmall, genreText, SMALL_GENRES, smallGenreLabel, smallGenreOf, smallGenresOf } from './small-genres.ts';
export type { SmallGenreId } from './small-genres.ts';
export { KOREAN_NAMES }
````

#### 6-10. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
import { vectorsOf } from './shares.ts';
````

바꿀 글:

````ts
import { vectorsOf } from './shares.ts';
import { smallGenreLabel, smallGenreOf } from './small-genres.ts';
import type { SmallGenreId } from './small-genres.ts';
import type { GenreId } from './genres.ts';
````

#### 6-11. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
import type { Song } from './types.ts';
````

바꿀 글:

````ts
import type { Song, Tag } from './types.ts';
````

#### 6-12. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
  /** songs: Song.artist (the credit as it came); albums: the main artist's name; otherwise null. */
````

바꿀 글:

````ts
  /** songs: Song.artist (the credit as it came); albums: the main artist's name; genres: the 2 small genres heard most in it, or null; otherwise null. */
````

#### 6-13. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
export function listenRecap(
````

바꿀 글:

````ts
/** Listens per small genre, below the big genre that fits a song best: the two heard most are written below the big one. */
function smallTally() {
  const found = new Map<string, Map<SmallGenreId, number>>();
  return {
    add(tags: readonly Tag[], big: GenreId | undefined, n: number): void {
      const small = smallGenreOf(tags, big);
      if (big === undefined || small === null) return;
      const within = found.get(big) ?? new Map<SmallGenreId, number>();
      found.set(big, within.set(small, (within.get(small) ?? 0) + n));
    },
    name(genres: readonly Entry[]): void {
      for (const genre of genres) {
        const most = [...(found.get(genre.key) ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 2);
        if (most.length) genre.sub = most.map(([id]) => smallGenreLabel(id)).join(', ');
      }
    },
  };
}

export function listenRecap(
````

#### 6-14. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
  listens.forEach((id, i) => {
    const song = songs.get(id)!;
````

바꿀 글:

````ts
  const smalls = smallTally();
  listens.forEach((id, i) => {
    const song = songs.get(id)!;
````

#### 6-15. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
    const fits = genresOf(vector).map((genre) => ({ genre, fit: genreFit(genre, vector) }));
````

바꿀 글:

````ts
    const fits = genresOf(vector).map((genre) => ({ genre, fit: genreFit(genre, vector) }));
    smalls.add(song.tags, fits[0]?.genre, 1);
````

#### 6-16. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
  const eras = byEra.entries(), genres = byGenre.entries();
  return {
````

바꿀 글:

````ts
  const eras = byEra.entries(), genres = byGenre.entries();
  smalls.name(genres);
  return {
````

#### 6-17. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
  for (const song of [...songs].sort((a, b) => a.last - b.last)) {
````

바꿀 글:

````ts
  const smalls = smallTally();
  for (const song of [...songs].sort((a, b) => a.last - b.last)) {
````

#### 6-18. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
    const fits = genresOf(song.vector).map((genre) => ({ genre, fit: genreFit(genre, song.vector) }));
````

바꿀 글:

````ts
    const fits = genresOf(song.vector).map((genre) => ({ genre, fit: genreFit(genre, song.vector) }));
    // The vector is all that is known of these songs; its values rank the tags well enough.
    smalls.add([...song.vector].map(([name, count]) => ({ name, count })), fits[0]?.genre, count);
````

#### 6-19. 바꾸기 `src/core/recap.ts`

찾을 글:

````ts
  const [genreSum, eraSum] = [sum(genres), sum(eras)];
````

바꿀 글:

````ts
  smalls.name(genres);
  const [genreSum, eraSum] = [sum(genres), sum(eras)];
````

#### 6-20. 바꾸기 `src/ui/recap.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
한 노래가 여러 장르에 걸치면 나눠서 셌어요. 장르를 모르는 노래는 뺐어요.
````

바꿀 글:

````ts
한 노래가 여러 장르에 걸치면 나눠서 셌어요. 장르를 모르는 노래는 뺐어요. 이름 아래는 그 안에서 많이 들은 세부 장르예요.
````

#### 6-21. 바꾸기 `src/ui/profile.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
import { ERAS, GENRES, MAX_ARTISTS,
````

바꿀 글:

````ts
import { cleanSmall } from '../core/small-genres';
import { ERAS, GENRES, MAX_ARTISTS,
````

#### 6-22. 바꾸기 `src/ui/profile.ts`

찾을 글:

````ts
/** What may be sent to the server: the taste, and nothing else from the profile (no name, no year of birth, no artist names). */
````

바꿀 글:

````ts
/** What may be sent to the server: the taste, and nothing else from the profile (no name, no year of birth, no artist names, no small genres). */
````

#### 6-23. 바꾸기 `src/ui/profile.ts`

찾을 글:

````ts
  const names = isRecord(value.artistNames) ? value.artistNames : {};
````

바꿀 글:

````ts
  const names = isRecord(value.artistNames) ? value.artistNames : {};
  const small = cleanSmall(value.small, (big) => genres.some(([id]) => id === big));
````

#### 6-24. 바꾸기 `src/ui/profile.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
    // Profiles saved before there was a choice have no platform
````

바꿀 글:

````ts
    // Left out when nothing was chosen, as in profiles saved before there were small genres.
    ...(small.length ? { small } : {}),
    // Profiles saved before there was a choice have no platform
````

#### 6-25. 바꾸기 `src/ui/signup.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
import { ERAS, GENRES, MAX_ARTISTS, erasForBirthYear,
````

바꿀 글:

````ts
import { cleanSmall, smallGenreLabel, smallGenresOf, type SmallGenreId } from '../core/small-genres';
import { ERAS, GENRES, MAX_ARTISTS, erasForBirthYear,
````

#### 6-26. 바꾸기 `src/ui/signup.ts`

찾을 글:

````ts
const SKELETONS = 12;
````

바꿀 글:

````ts
const SKELETONS = 12;
export const SMALL_TEXTS = {
  title: '세부 장르까지 고르기 (선택)',
  chosen: (count: number) => `세부 장르까지 고르기 (${count}개 골랐어요)`,
  note: '고르지 않아도 돼요. 고르면 그 장르의 노래를 더 앞에 둬요.',
  group: (genre: string) => `${genre}의 세부 장르`,
};
````

#### 6-27. 바꾸기 `src/ui/signup.ts`

찾을 글:

````ts
  /** Names of every artist seen or chosen, by id. */
````

바꿀 글:

````ts
  let small: readonly SmallGenreId[] = profile?.small ?? [];
  /** Names of every artist seen or chosen, by id. */
````

#### 6-28. 바꾸기 `src/ui/signup.ts`

찾을 글:

````ts
    say('');
    drawGenres();
  });
````

바꿀 글:

````ts
    small = cleanSmall(small, (big) => genres[big] !== undefined);
    say('');
    drawGenres();
  });
  // Below the bubbles and folded, so that the question is not longer for those who do not need it.
  const smallTitle = h('summary', {});
  const smallGroups = h('div', { class: 'small-groups' });
  const smallFold = h('details', { class: 'small-genres' }, smallTitle, h('p', { class: 'note' }, SMALL_TEXTS.note), smallGroups);
  smallGroups.addEventListener('click', (e) => {
    const id = (e.target as Element).closest('button')?.dataset.key as SmallGenreId | undefined;
    if (!id) return;
    small = cleanSmall(small.includes(id) ? small.filter((other) => other !== id) : [...small, id], (big) => genres[big] !== undefined);
    drawSmall();
  });
  /** One row per chosen big genre. A small genre of two chosen ones stands once, in the first row. */
  function drawSmall(): void {
    const shown = new Set<SmallGenreId>();
    const rows = GENRES.filter(({ id }) => genres[id]).map(({ id, label }) => {
      const own = smallGenresOf(id).filter((s) => !shown.has(s));
      own.forEach((s) => shown.add(s));
      return { label, own };
    }).filter(({ own }) => own.length);
    smallFold.hidden = !rows.length;
    smallTitle.textContent = small.length ? SMALL_TEXTS.chosen(small.length) : SMALL_TEXTS.title;
    syncRows(smallGroups, rows, () => h('div', { class: 'small-group', role: 'group' }, h('h2'), h('div', { class: 'small-chips' })), (el, { label, own }) => {
      el.setAttribute('aria-label', SMALL_TEXTS.group(label));
      el.children[0]!.textContent = label;
      syncRows(el.children[1] as HTMLElement, own, () => h('button', { type: 'button', class: 'small-chip' }), (chip, s) => {
        chip.dataset.key = s;
        chip.textContent = smallGenreLabel(s);
        chip.setAttribute('aria-pressed', String(small.includes(s)));
      });
    });
  }
````

#### 6-29. 바꾸기 `src/ui/signup.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
genres[id] ? MARKS[genres[id]] : ''));
  }

  // ---- Step 3
````

바꿀 글:

````ts
genres[id] ? MARKS[genres[id]] : ''));
    drawSmall();
  }

  // ---- Step 3
````

#### 6-30. 바꾸기 `src/ui/signup.ts`

찾을 글:

````ts
      [genreBubbles],
````

바꿀 글:

````ts
      [genreBubbles, smallFold],
````

#### 6-31. 바꾸기 `src/ui/signup.ts`

찾을 글:

````ts
      // Choosing the taste again keeps the music platform.
````

바꿀 글:

````ts
      ...(small.length ? { small } : {}),
      // Choosing the taste again keeps the music platform.
````

#### 6-32. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
  onPress: (id: string, look: Look) => void;
````

바꿀 글:

````ts
  /** Big and small genre of a song in words; null when unknown. */
  genre?: (id: string) => string | null;
  onPress: (id: string, look: Look) => void;
````

#### 6-33. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
export function createTree({ song, name, reason, onPress,
````

바꿀 글:

````ts
export function createTree({ song, name, reason, genre, onPress,
````

#### 6-34. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
      tooltip.replaceChildren(h('strong', {}, title), h('span', {}, artist), ...states
````

바꿀 글:

````ts
      const kind = genre?.(card.node.id);
      tooltip.replaceChildren(h('strong', {}, title), h('span', {}, artist), kind ? h('span', { class: 'genre' }, kind) : '', ...states
````

#### 6-35. 바꾸기 `src/ui/panel.ts`

찾을 글:

````ts
  onSelect: (id: string, formula: Formula) => void;
````

바꿀 글:

````ts
  /** Big and small genre of a song in words; null when unknown. */
  genre?: (id: string) => string | null;
  onSelect: (id: string, formula: Formula) => void;
````

#### 6-36. 바꾸기 `src/ui/panel.ts`

찾을 글:

````ts
  const songRank = h('p', { class: 'song-rank' });
````

바꿀 글:

````ts
  const songGenre = h('p', { class: 'song-facts song-genre' });
  const songRank = h('p', { class: 'song-rank' });
````

#### 6-37. 바꾸기 `src/ui/panel.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
songArtist, songFactsLine)),
````

바꿀 글:

````ts
songArtist, songGenre, songFactsLine)),
````

#### 6-38. 바꾸기 `src/ui/panel.ts`

찾을 글:

````ts
      songFactsLine.textContent = songFacts(song(rec.id));
````

바꿀 글:

````ts
      songGenre.textContent = options.genre?.(rec.id) ?? '';
      songGenre.hidden = !songGenre.textContent;
      songFactsLine.textContent = songFacts(song(rec.id));
````

#### 6-39. 바꾸기 `src/ui/panel.ts`

찾을 글:

````ts
      block('가수', artists.length ? chips(artists) : none()),
````

바꿀 글:

````ts
      ...(profile.small?.length ? [block('세부 장르', chips(profile.small.map((id) => [smallGenreLabel(id), null])))] : []),
      block('가수', artists.length ? chips(artists) : none()),
````

#### 6-40. 바꾸기 `src/ui/panel.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
import { h, setAttrs, svg, syncRows } from './dom';
import './feedback.css';
````

바꿀 글:

````ts
import { smallGenreLabel } from '../core/small-genres';
import { h, setAttrs, svg, syncRows } from './dom';
import './feedback.css';
````

#### 6-41. 바꾸기 `src/ui/app.ts`

찾을 글:

````ts
import { createLogo } from './logo';
````

바꿀 글:

````ts
import { genreText } from '../core/small-genres';
import { createLogo } from './logo';
````

#### 6-42. 바꾸기 `src/ui/app.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  const songName = (id: string) =>
````

바꿀 글:

````ts
  /** "팝 · 댄스 팝" for a song of the pool; null when its genre is unknown. */
  const genreOf = (id: string) => {
    const found = engine()?.songs.get(id) ?? recommender?.songs.get(id);
    return found ? genreText(found.tags, genresNow().get(id)) : null;
  };
  const songName = (id: string) =>
````

#### 6-43. 바꾸기 `src/ui/app.ts`

찾을 글:

````ts
    song, onPress, onResize, isNarrow,
````

바꿀 글:

````ts
    song, onPress, onResize, isNarrow, genre: genreOf,
````

#### 6-44. 바꾸기 `src/ui/app.ts`

찾을 글:

````ts
  const panel = createPanel({
    song,
````

바꿀 글:

````ts
  const panel = createPanel({
    song, genre: genreOf,
````

#### 6-45. 바꾸기 `src/ui/style.css`

찾을 글:

````css
/* ---- Page ---- */
````

바꿀 글:

````css
/* ---- Small genres in the sign-up (signup.ts) ---- */

.small-genres { margin: 16px auto 0; max-width: 640px; }
.small-genres > summary { display: inline-flex; align-items: center; min-height: 44px; padding: 0 12px; color: var(--accent-strong); border-radius: 8px; font-size: 15px; cursor: pointer; list-style: none; }
.small-genres > summary::-webkit-details-marker { display: none; }
.small-genres > summary:hover { background: var(--fill); }
.small-genres > summary::after { flex: none; width: 7px; height: 7px; margin: -4px 0 0 10px; border: solid currentcolor; border-width: 0 2px 2px 0; content: ""; transform: rotate(45deg); }
.small-genres[open] > summary::after { margin-top: 4px; transform: rotate(-135deg); }
.small-group { margin-top: 12px; }
.small-group h2 { margin-bottom: 6px; font-size: 13px; font-weight: 600; letter-spacing: 0; }
.small-chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.small-chip { min-height: 44px; padding: 0 14px; background: var(--fill); border: 1.5px solid transparent; border-radius: 999px; }
.small-chip:hover { background: var(--fill-hover); }
.small-chip[aria-pressed="true"] { color: var(--accent-strong); background: #fff; border-color: var(--accent); font-weight: 600; }
.small-chip[aria-pressed="true"]::before { margin-right: 4px; content: "✓"; }

/* ---- Page ---- */
````

## 6. 테스트

바뀌는 기존 테스트는 없다. 시제품(1~5번 위에 적용) 결과: 1326개 통과.

#### 6-46. 새 파일 `test/core-small-genres.test.ts` (전체)

````ts
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PoolResponse } from '../src/api/types';
import { cleanSmall, createRecommender, DEFAULT_SETTINGS, GENRES, genreText, listenRecap, playedRecap, SMALL_GENRES, smallGenreOf, smallGenresOf } from '../src/core';
import type { Song, Taste } from '../src/core';
import { tasteVector } from '../src/core/taste';

interface Scenario { request: { taste: Taste; history: string[] }; response: PoolResponse }
const dir = new URL('./fixtures/api/pools/', import.meta.url);
const pools: Scenario[] = readdirSync(dir).filter((f) => /^scenario-\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));

describe('the list', () => {
  it('has 61 names, each once, all below one of the 12 big genres; every big one but K-pop has at least three', () => {
    expect(SMALL_GENRES).toHaveLength(61);
    expect(new Set(SMALL_GENRES.map((g) => g.id)).size).toBe(61);
    expect(new Set(SMALL_GENRES.map((g) => g.label)).size).toBe(61);
    const big = GENRES.map((g) => g.id);
    for (const g of SMALL_GENRES) for (const parent of g.parents) expect(big).toContain(parent);
    for (const id of big) {
      if (id === 'kpop') expect(smallGenresOf(id)).toEqual([]);
      else expect(smallGenresOf(id).length).toBeGreaterThanOrEqual(3);
      expect(smallGenresOf(id).length).toBeLessThanOrEqual(8);
    }
  });

  it('gives a genre that fits two parents to both, its main one first', () => {
    expect(smallGenresOf('pop')[0]).toBe('pop rock');
    expect(smallGenresOf('rock')).toEqual(['classic rock', 'hard rock', 'blues rock', 'arena rock', 'art rock', 'progressive rock', 'pop rock', 'soft rock']);
    expect(smallGenresOf('alternative').at(-1)).toBe('indie pop');
  });
});

describe('the small genre of a song', () => {
  it('is its most used tag below its big genre', () => {
    const tags = [{ name: 'pop', count: 9 }, { name: 'synth-pop', count: 2 }, { name: 'dance-pop', count: 5 }, { name: 'hard rock', count: 7 }];
    expect(smallGenreOf(tags, 'pop')).toBe('dance-pop');
    expect(smallGenreOf(tags, 'rock')).toBe('hard rock');
    expect(genreText(tags, 'pop')).toBe('팝 · 댄스 팝');
  });
  it('is nothing when no tag names one: only the big genre is shown', () => {
    expect(smallGenreOf([{ name: 'jazz', count: 3 }], 'jazz')).toBeNull();
    expect(genreText([{ name: 'jazz', count: 3 }], 'jazz')).toBe('재즈');
    expect(genreText([{ name: 'k-pop', count: 3 }], 'kpop')).toBe('K-pop');
    expect(genreText([], undefined)).toBeNull();
  });
  it('is kept only below a chosen big genre', () => {
    expect(cleanSmall(['house', 'pop rock', 'nonsense', 'house', 3], (big) => big === 'rock')).toEqual(['pop rock']);
    expect(cleanSmall('house', () => true)).toEqual([]);
  });
});

describe('the recommendation', () => {
  it('is exactly the same for people who choose none', () => {
    for (const { request: { taste, history }, response: p } of pools) {
      const r = createRecommender({ nodes: p.songs, edges: p.edges, listenCounts: p.listenCounts, relations: p.relations });
      expect(r.recommend({ ...taste, small: [] }, history, DEFAULT_SETTINGS)).toEqual(r.recommend(taste, history, DEFAULT_SETTINGS));
    }
    expect([...tasteVector({ jazz: 2 }).values()]).toEqual(Array.from({ length: 10 }, () => 2 / Math.sqrt(10)));
  });

  it('moves towards a chosen small genre, and one below no chosen genre does nothing', () => {
    let before = 0;
    let after = 0;
    for (const { request: { taste, history }, response: p } of pools.slice(0, 2)) {
      const genres = { ...taste.genres, pop: 1 as const, jazz: 1 as const };
      const r = createRecommender({ nodes: p.songs, edges: p.edges, listenCounts: p.listenCounts });
      for (const id of ['hard bop', 'cool jazz', 'dance-pop', 'electropop'] as const) {
        const having = (small?: (typeof id)[]) => r.recommend({ ...taste, genres, ...(small ? { small } : {}) }, history, DEFAULT_SETTINGS)
          .tasteSongs.filter((s) => r.songs.get(s.id)!.tags.some((t) => t.name === id)).length;
        before += having();
        after += having([id]);
      }
      expect(r.recommend({ ...taste, small: ['roots reggae'] }, history, DEFAULT_SETTINGS)).toEqual(r.recommend(taste, history, DEFAULT_SETTINGS));
    }
    expect(after).toBeGreaterThan(before);
  });
});

describe('the recap', () => {
  it('names the small genres heard most below a big one', () => {
    const song = (id: string, ...names: string[]): Song => ({ id, title: id, artist: 'A', region: 'OTHER', releaseDate: null, tagOnly: false, tags: names.map((name) => ({ name, count: 1 })), artists: [{ id: 'a', name: 'A' }] });
    const songs = new Map([song('a', 'jazz', 'bebop'), song('b', 'jazz', 'cool jazz'), song('c', 'jazz', 'cool jazz'), song('d', 'reggae')].map((s) => [s.id, s]));
    const { genres } = listenRecap(['a', 'b', 'c', 'd'], songs);
    expect(genres.map((g) => [g.label, g.sub])).toEqual([['재즈', '쿨 재즈, 비밥'], ['레게', null]]);
  });
  it('does so for the songs of a music platform too, by the number of their listens', () => {
    const played = (title: string, count: number, ...names: string[]) => ({ title, artist: 'A', artists: [{ id: 'a', name: 'A' }], album: null, count, last: 0, releaseDate: null, vector: new Map(names.map((name) => [name, 1])) });
    const { recap } = playedRecap([played('x', 5, 'jazz', 'bebop'), played('y', 2, 'jazz', 'cool jazz'), played('z', 1, 'reggae')]);
    expect(recap.genres.map((g) => [g.label, g.sub])).toEqual([['재즈', '비밥, 쿨 재즈'], ['레게', null]]);
  });
});
````

#### 6-47. 새 파일 `test/ui-small-genres.test.ts` (전체)

````ts
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanProfile, tasteOf } from '../src/ui/profile';
import { SMALL_TEXTS } from '../src/ui/signup';
import { load, save as store } from '../src/ui/storage';
import { parseTaste } from '../server/routes';
import { $, all, byText, card, fakeApi, poolFor, PROFILE, S, start, startSignedUp, stored, type } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const fold = () => $<HTMLDetailsElement>('.small-genres');
const bubble = (key: string) => $(`.bubbles .slot[data-key="${key}"]`);
const chip = (key: string) => $(`.small-chip[data-key="${key}"]`);
const next = () => $('.signup-bottom .primary').click();
const toGenres = async () => {
  await start();
  type('#signup-name', '지원');
  next();
};

describe('the sign-up', () => {
  it('shows nothing before a genre with small ones is chosen, and then a folded offer', async () => {
    await toGenres();
    expect(fold().hidden).toBe(true);
    bubble('kpop').click();
    expect(fold().hidden).toBe(true);
    bubble('jazz').click();
    expect(fold().hidden).toBe(false);
    expect(fold().open).toBe(false);
    expect(fold().querySelector('summary')!.textContent).toBe(SMALL_TEXTS.title);
    expect(all('.small-group').map((g) => g.getAttribute('aria-label'))).toEqual(['재즈의 세부 장르']);
  });

  it('without a choice the profile is what it always was', async () => {
    await toGenres();
    bubble('jazz').click();
    next(); next(); next();
    expect(Object.keys(stored().profile)).not.toContain('small');
  });

  it('keeps the chosen ones, drops them with their big genre, and never sends them', async () => {
    const api = fakeApi();
    await start(true, api);
    type('#signup-name', '지원');
    next();
    bubble('jazz').click();
    bubble('rock').click();
    chip('bebop').click();
    chip('hard rock').click();
    expect(chip('bebop').getAttribute('aria-pressed')).toBe('true');
    expect(fold().querySelector('summary')!.textContent).toBe(SMALL_TEXTS.chosen(2));
    // 좋아요 -> 정말 좋아요 -> off
    bubble('rock').click();
    bubble('rock').click();
    expect(all('.small-group')).toHaveLength(1);
    next(); next(); next();
    expect(stored().profile.small).toEqual(['bebop']);
    expect(JSON.stringify(api.of('pool').map((c) => c.args))).not.toContain('bebop');
  });

  it('shows a small genre of two chosen genres once', async () => {
    await toGenres();
    bubble('pop').click();
    bubble('rock').click();
    expect(all('.small-chip[data-key="pop rock"]')).toHaveLength(1);
  });
});

describe('storage', () => {
  it('reads profiles without the field, with it, and with nonsense in it', () => {
    expect(cleanProfile(PROFILE)).toEqual(PROFILE);
    expect(cleanProfile({ ...PROFILE, small: ['cool jazz'] })).toEqual({ ...PROFILE, small: ['cool jazz'] });
    expect(cleanProfile({ ...PROFILE, small: ['hard rock', 'x', 1] })).toEqual(PROFILE);
    expect(cleanProfile({ ...PROFILE, small: { a: 1 } })).toEqual(PROFILE);
  });
  it('stays version 3 and survives a round trip; the server gets a taste that it accepts', () => {
    const profile = { ...PROFILE, small: ['cool jazz' as const] };
    store(() => localStorage, { profile, history: [], settings: { alpha: 0.25, d: 0.86, lambda: 0.7 } });
    expect(stored().version).toBe(3);
    expect(load(() => localStorage).profile).toEqual(profile);
    expect(parseTaste(JSON.parse(JSON.stringify(tasteOf(profile))))).toEqual(tasteOf(PROFILE));
  });
});

describe('in the app', () => {
  it('the tooltip, the details and my taste show the genres', async () => {
    const api = fakeApi();
    api.handlers.pool = (request) => {
      const pool = poolFor(request, api.catalog);
      return { ...pool, songs: pool.songs.map((s) => (s.id === S.s03 ? { ...s, tags: [{ name: 'jazz', count: 3 }, { name: 'bebop', count: 2 }] } : s)) };
    };
    localStorage.setItem('tune:v3', JSON.stringify({ version: 3, profile: { ...PROFILE, small: ['cool jazz'] }, history: [], settings: {} }));
    await start(true, api);
    card(S.s03).focus();
    card(S.s03).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect($('.tooltip .genre').textContent).toBe('재즈 · 비밥');
    $<HTMLButtonElement>(`.recs .rec-row[data-id="${S.s03}"]`).click();
    expect($('.song-genre').textContent).toBe('재즈 · 비밥');
    byText('추천 5곡').click();
    $<HTMLButtonElement>(`.recs .rec-row[data-id="${S.s02}"]`).click();
    expect($('.song-genre').hidden).toBe(true);
    byText('추천 5곡').click();
    $('.balance').click();
    expect(all('.me .block h3').map((el) => el.textContent)).toContain('세부 장르');
    expect($('.me').textContent).toContain('쿨 재즈');
  });
  it('without small genres my taste has no such block', async () => {
    await startSignedUp();
    $('.balance').click();
    expect(all('.me .block h3').map((el) => el.textContent)).not.toContain('세부 장르');
  });
});
````

## 7. 문서

#### 6-48. 바꾸기 `docs/user-guide.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
고른 정도는 색, 크기, 하트와 글자로 함께 나타납니다 |
````

바꿀 글:

````md
고른 정도는 색, 크기, 하트와 글자로 함께 나타납니다. 고른 장르 아래 `세부 장르까지 고르기 (선택)`를 펼치면 `쿨 재즈`, `신스팝` 같은 세부 장르도 고를 수 있습니다(안 골라도 됨, K-pop은 세부 장르 없음) |
````

#### 6-49. 바꾸기 `docs/user-guide.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- 마우스를 올리거나 키보드로 옮겨 가면 제목, 가수, 상태가 나옵니다.
````

바꿀 글:

````md
- 마우스를 올리거나 키보드로 옮겨 가면 제목, 가수, 장르(`팝 · 댄스 팝`, 세부 장르를 모르면 `팝`), 상태가 나옵니다. 장르는 추천된 까닭 화면에도 나옵니다.
````

#### 6-50. 바꾸기 `docs/user-guide.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
한 노래가 여러 장르면 나눠서 셉니다.
````

바꿀 글:

````md
한 노래가 여러 장르면 나눠서 셉니다. 장르 이름 아래에는 그 안에서 많이 들은 세부 장르가 최대 2개 나옵니다.
````

#### 6-51. 바꾸기 `docs/2026-12-26-live-catalog-design.md`

찾을 글:

````md
### 16.2 장르 영역
````

바꿀 글:

````md
### 16.1.1 세부 장르 (`src/core/small-genres.ts`)

- **표준:** MusicBrainz 공식 장르 목록(`https://musicbrainz.org/ws/2/genre/all?fmt=txt`, 2,232개, 2026-12-26 확인, 태그·장르 자료는 CC BY-NC-SA 3.0). 필요한 이름 61개만 소스에 적고 실행 중에는 요청하지 않는다.
- **두 단계:** 큰 장르 12개의 id와 이름은 그대로다. 세부 장르는 그 아래에 있고, 큰 장르마다 앱의 실제 노래(태그 있는 2,783곡)에서 15곡 이상 나온 것 중 많은 순으로 최대 6개다. K-pop은 해당하는 세부 장르가 없다. `pop rock`, `indie pop`, `soft rock`은 부모가 둘이다.
- **노래의 세부 장르:** 노래의 주 장르 아래에 있는 태그 중 가장 많이 달린 것. 없으면 큰 장르만 보인다. 색과 영역은 큰 장르의 것을 쓴다.
- **추천:** 고른 세부 장르의 태그를 가입 취향 벡터에 `강도 × 1`만큼 더한다. 아무것도 고르지 않으면 결과가 이전과 똑같다.
- **저장:** 프로필의 `small`(없으면 필드도 없음). `tune:v3`의 버전은 그대로이고, 옛 코드는 이 필드를 무시한다. 서버에는 보내지 않는다.

### 16.2 장르 영역
````

#### 6-52. 바꾸기 `docs/backlog.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- **딥러닝 기반 취향 알고리즘** (2026-12-26 요청
````

바꿀 글:

````md
- **장르 세분화** (2026-12-26 요청, **완료**: 지시서 `docs/impl/v2/6-genre-subdivision.md`). MusicBrainz 공식 장르 이름으로 세부 장르 61개를 큰 장르 12개 아래에 두었다. 남은 후보: 서버의 노래 모음도 세부 장르에 맞춰 모으기, 블루스·J-pop처럼 큰 장르 12개에 맞는 곳이 없는 장르.
- **딥러닝 기반 취향 알고리즘** (2026-12-26 요청
````

#### 6-53. 바꾸기 `README.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
| 가입과 취향 | 이름, 태어난 해(선택), 장르, 가수, 시대.
````

바꿀 글:

````md
| 가입과 취향 | 이름, 태어난 해(선택), 장르(원하면 세부 장르까지), 가수, 시대.
````

#### 6-54. 맨 끝에 덧붙이기 `docs/2026-12-26-work-log.md`

앞에 빈 줄, `---`, 빈 줄을 하나씩 둔다.

````md
## 장르 세분화 (2026-12-26)

- **바꾼 것:** 새 `src/core/small-genres.ts`(MusicBrainz 공식 이름 61개). 가입 2단계의 접힌 `세부 장르까지 고르기`, 설명창과 추천된 까닭의 장르 줄, 리캡 장르의 작은 글씨, 내 취향의 `세부 장르`.
- **측정:** 큰 장르가 있는 노래의 68%에 세부 장르가 있다(K-pop 0%, 나머지 78~100%). 세부 장르를 고르지 않은 54가지 경우의 추천은 이전 코드와 한 글자도 다르지 않다. 하나를 고르면 추천 5곡 중 그 세부 장르의 몫이 평균 21%에서 35%로 늘고, 5곡 중 81%는 그대로다(132가지 경우).
- **테스트:** 새 `test/core-small-genres.test.ts`, `test/ui-small-genres.test.ts`.
````

## 8. 확인

```bash
npx tsc --noEmit && npm test && npm run build
DATA_DIR=$(mktemp -d) PORT=5403 npm start
```

가입 2단계에서 재즈를 고르면 아래에 접힌 줄이 하나 생긴다. 펼쳐서 `쿨 재즈`를 고르고 끝까지 가입한다. 개발자 도구의 `/api/pool` 요청에 `cool jazz`가 없다. 추천된 까닭 화면에 `재즈 · …`가 나온다. 폭 390px에서도 본다. 시제품은 Chrome과 WebKit(1280×800, 390×844)에서 콘솔 오류 0.

## 9. 하지 말 것

`GENRES`의 id, 이름, 태그를 바꾸지 않는다. 목록에 없는 이름을 만들지 않는다. 실행 중에 MusicBrainz에 장르를 묻지 않는다. `tasteOf`에 `small`을 넣지 않는다.

## 10. 알려진 한계

- K-pop은 세분화되지 않는다. MusicBrainz 태그에 근거가 없다.
- `blues`(68곡), `j-pop`(44곡)은 12개 중 맞는 부모가 없어 뺐다.
- 세부 장르는 받아 온 노래(최대 150곡) 안에서만 순서를 바꾼다. 모음에 그 장르의 노래가 적으면 효과도 작다.
- 큰 장르가 `록`인 노래의 `heavy metal` 태그처럼 다른 큰 장르 아래의 태그는 보이지 않는다.
