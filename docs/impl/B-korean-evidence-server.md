# B 트랙: 비아이돌 한국 노래의 추천 근거와 서버 정리

작성일: 2026-12-26 · 대상: Claude Sonnet (이 문서만 읽고 바로 구현) · 함께 읽을 것: [00-overview.md](00-overview.md)

## 0. Sonnet에게

1. **git 쓰기 금지.** commit, push, branch, PR은 사용자만 한다.
2. **개인정보 금지.** 이름, 이메일, 태어난 해를 요청, 로그, 코드, 테스트에 넣지 않는다. 서버로 가는 것은 취향, 노래 id, 가수 id뿐이다.
3. **외부 요청 속도.** 호스트당 1.1초에 1번(iTunes 3.1초). 봇 차단 페이지("Verifying your browser")는 절대 우회하지 않는다. `lb-radio`, `stats`, `top-recordings-for-artist`는 부르지 않는다. 이 트랙은 **새 외부 주소를 쓰지 않는다**(이미 받는 응답에서 더 읽는다).
4. **브랜드 자산 금지.** 로고, 아이콘, 플랫폼 이미지를 쓰지 않는다.
5. **명령은 1분 안쪽.** 서버는 포트 **5402**와 임시 `DATA_DIR`로만 띄우고, 끝나면 그 pid만 끈다. 5173은 사용자 것이다.
6. **테스트.** 기존 테스트는 모두 통과해야 한다. 새 동작에는 테스트를 더한다. 자동 테스트는 실제 네트워크를 쓰지 않는다.
7. **공유 파일은 작게.** 다른 에이전트(A, C, D)가 같은 시간에 고친다. 공유 파일은 **고치기 직전에 다시 읽고**, 아래 "파일 담당"에 적은 부분만 고친다. 파일 전체를 다시 쓰지 않는다.
8. 이 문서와 실제 코드가 다르면, 코드를 기준으로 가장 작은 변경을 하고 다른 점을 작업 로그에 적는다.

이 문서의 줄 번호는 2026-12-26 기준이다. 다른 에이전트가 먼저 고쳤으면 줄이 밀려 있으니 **적힌 코드 조각(앵커)으로 찾는다.**

---

## 1. 범위와 완료 기준

| # | 할 일 | 한 줄 결정 |
|---|---|---|
| 1 | 백로그 2번: 비아이돌 한국 노래 근거 보강 | 이미 받는 ④ 응답의 **앨범 태그**와 **참여 가수**를 읽고, 서버가 **가수 관계 선**(같은 가수·참여한 가수·비슷한 가수)을 보내며, 계산 코드는 함께 들은 데이터가 없는 쌍에서 `max(태그, 가수 관계)`로 잇는다 |
| 2 | 뺀 곡 id를 `/api/pool`에 보내기 | `PoolRequest.removed?`(최대 200개). 서버는 그 곡을 이웃·후보·넓히기에서 뺀다. 들은 곡·고른 가수·장르 곡은 그대로 |
| 3 | 가입 가수 추천에 두 번째 장르가 안 보임 | 원인은 서버 정렬. 장르마다 줄을 세워 **번갈아** 뽑는다(정말 좋아요 장르는 한 차례에 2팀) |
| 4 | 서버가 채워지는 동안 새로고침마다 추천이 조금 바뀜 | **고치지 않는다.** 같은 저장 상태면 이미 결정적이다. 바뀌는 것은 새 정보가 도착해서다. 회귀 테스트로 "채워지면 멈춘다"를 고정한다 |

**완료 기준 (모두 체크해야 끝)**

- [ ] `src/core`: `Relation` 형식, `Dataset.relations`, `Link.relation`, 그래프·MMR·점수 내역 반영. 관계가 없으면 결과가 지금과 **완전히 같다**(기존 테스트 그대로 통과).
- [ ] `test/core-relations.test.ts`: 손 계산 예(아래 5.6) 통과.
- [ ] `server/evidence.ts`(새 파일)와 `server/sources.ts`·`catalog.ts`·`db.ts`·`pool.ts` 변경. `SCHEMA_VERSION` +1.
- [ ] `server/data/bootstrap.json`을 `npm run bootstrap`으로 다시 만들고, 바뀐 것은 새 키(`performers`, `tags.release_group`)뿐임을 확인.
- [ ] `test/server-evidence.test.ts`(가짜 세계) 통과.
- [ ] `removed`: 경로 검사, 모음에서 빼기, 화면이 보내기. `test/server-removed.test.ts`, `test/ui-feedback.test.ts` 수정분 통과.
- [ ] `/api/artists` 번갈아 뽑기. `test/server-search.test.ts`에 테스트 추가.
- [ ] "채워지면 멈춘다" 회귀 테스트(`test/server-pool.test.ts`).
- [ ] 점수 내역(`추천된 까닭`)과 범례에 가수 관계 문구. `test/ui-relation-panel.test.ts`.
- [ ] `npm test`, `npx tsc --noEmit`, `npm run build` 통과. `npm run smoke` 6/6, 시나리오 5·6에 가수 관계 선이 1개 이상.
- [ ] 문서: 설계 문서 새 장과 해당 절, `user-guide`, `backlog`, 작업 로그 새 절, README 기능 표 한 줄.

---

## 2. 파일 담당

### 2.1 B만 고치는 파일

| 파일 | 할 일 |
|---|---|
| `server/evidence.ts` (새) | 근거 계산 순수 함수 모음 (6.2) |
| `server/pool.ts` | 다리 놓기 보강, 앨범 태그, 가수 관계, `removed` |
| `server/sources.ts` | ④에서 `tag.release_group`, `recording.rels` 읽기 |
| `server/catalog.ts` | `toSongInfo`에 앨범 태그와 참여 가수 |
| `server/search.ts` | `artists()` 번갈아 뽑기 |
| `src/core/graph.ts`, `src/core/recommend.ts` | 가수 관계 선 |
| `scripts/build-bootstrap.ts`, `scripts/select.d.mts`, `scripts/smoke.ts` | 앨범 태그·참여 가수, smoke 출력 |
| `server/data/bootstrap.json` | `npm run bootstrap`으로 다시 생성 (손으로 고치지 않는다) |
| 새 테스트: `test/core-relations.test.ts`, `test/server-evidence.test.ts`, `test/server-removed.test.ts`, `test/ui-client-relations.test.ts`, `test/ui-relation-panel.test.ts` | |
| 기존 테스트에 덧붙이기: `test/server-pool.test.ts`, `test/server-search.test.ts`, `test/server-sources.test.ts`, `test/server-db.test.ts` | 파일 끝에 `describe`를 더한다 |

### 2.2 공유 파일 (적힌 부분만, 고치기 직전에 다시 읽고)

| 파일 | B가 고치는 곳 (정확히 여기만) | 함께 고치는 트랙 |
|---|---|---|
| `server/routes.ts` | ① 5행 `import { ERAS, GENRES, MAX_ARTISTS, MAX_HISTORY } from '../src/core/index.ts';`의 중괄호에 `MAX_FEEDBACK` 추가. ② `export function parsePoolRequest(body: unknown): PoolRequest {`(79–87행) 함수 본문 전체 교체. **`route()` 함수 본문, `Services`, `createApi`의 다른 줄은 건드리지 않는다**(D가 새 주소 블록을 더한다) | D |
| `server/config.ts` | ① `export const BACKGROUND_LISTS = 16;` 줄 바로 아래에 상수 블록(6.1). ② `export const SCHEMA_VERSION = …;` 값을 **그때 값 + 1**(지금 5 → 6. D가 먼저 올렸으면 그 값 + 1) | D |
| `server/db.ts` | `SongRow`, `SongInfo`, `StoredTags`, `BootstrapSong` 형식에 필드 추가, `SCHEMA`의 `songs` 표에 열 하나, `saveSongInfo`, `importBootstrap`, 새 함수 `similarArtistRows` 하나. `TABLES`와 다른 표는 건드리지 않는다 | D |
| `src/core/types.ts` | `export interface CoListen …` 줄 바로 아래에 관계 블록, `Dataset`·`Link`·`Breakdown.link`에 선택 필드 하나씩 | (없음, 그래도 다시 읽기) |
| `src/api/types.ts` | 3행 import에 `Relation`, `PoolRequest`·`PoolResponse` 인터페이스에 선택 필드 하나씩 | D |
| `src/api/client.ts` | `isEdge` 줄 아래에 `isRelation` 한 줄, `function poolResponse(` 함수 본문, 3–4행 import | D |
| `src/ui/app.ts` | ① 5행 `../core/types` import에 `MAX_FEEDBACK`. ② `requestPool()` 안의 `const pool = await api.pool(` 한 줄. ③ `install()` 안의 `createRecommender({ … })` 한 줄. ④ `createLegend()`의 `['key-dashed', …]` 문자열 하나 | A, C, D |
| `src/ui/panel.ts` | 6–8행 `../core/types` import에 `type RelationKind`, `newDetails` 위에 상수 하나, `const connection = link.kind === 'me'` 식의 마지막 인자(269–270행) | A |
| `test/server-world.ts` | `WorldSong`에 선택 필드 2개, `metaOf`의 `recording`과 `tag` 두 줄 | D |
| `test/server-cache.test.ts` | 54–55행 `it('is version 5, …` 의 이름과 `expect(SCHEMA_VERSION).toBe(5);` 한 줄 | D |
| `test/ui-feedback.test.ts` | 167–177행 `it('nothing about the adjustments is sent to the server', …)` 한 개 | (없음) |
| 문서 | 10장에 적은 절만 | A, C, D |

`src/ui/signup.ts`는 **고치지 않는다**(3번의 원인은 서버 정렬이다). `src/core/index.ts`도 고치지 않는다(`types.ts`가 `export *`로 나간다).

---

## 3. 지금 상태와 원인 (요약)

| 항목 | 위치 | 상태 |
|---|---|---|
| 그래프 가중치 | `src/core/graph.ts:82-86` `weigh()` | 함께 들은 데이터가 한쪽이라도 없으면 `w = tagSim`. 태그도 없으면 선이 없다 |
| 떨어진 묶음 잇기 | `graph.ts:110-124` (7단계) | `tagSim > 0`인 쌍만. 태그 없는 노래는 끝까지 떨어져 있다 → 걷기가 닿지 않아 **추천 근거가 0** |
| 다리 놓기 | `server/pool.ts:170-216` | 같은 가수 3곡 + 비슷한 가수 3팀 × 2곡. 선은 만들지 않는다(`5.4` "계산 코드가 태그로 잇는다"). 비슷한 가수는 Labs 점수 순서라 **아이돌이 앞에 온다** |
| ④ 응답 | `server/sources.ts:117-160` `readMetadata` | `tag.recording`, `tag.artist`만 읽는다. **`tag.release_group`(앨범 태그)과 `recording.rels`(참여 가수)를 버린다** |
| 가입 가수 목록 | `server/search.ts:267-278` `artists()` | 맞는 장르 강도 합 → 청취 수 → 이름 순. `limit` 120에서 자른다 |
| 뺀 곡 | `src/ui/app.ts:284`, `server/routes.ts:79-87` | 화면에서만 뺀다. 요청에 `removed`가 없고, 서버는 모르는 필드를 400으로 막는다 |

---

## 4. API로 확인한 사실 (2026-12-26, B 설계 때 직접 측정)

User-Agent `tune/0.2`, 요청 사이 1.2초. Labs 약 25번, LB 2번, MB 5번(그중 2번 503). 개인정보는 보내지 않았다.

| 확인한 것 | 결과 |
|---|---|
| Labs `similar-recordings`: 밤편지, 벚꽃 엔딩, 사건의 지평선, NO PAIN, 주저하는 연인들을 위해, TOMBOY, 봄이 좋냐??, 거리에서, 김현식 곡 (9곡) | **모두 0개** |
| LB `metadata/recording` (`inc: tag artist release`)의 태그 | 대부분 가수 태그 1개, count 1 (`indie rock`, `korean ballad`, `indie folk`, TOMBOY는 `korea`뿐). **노래 태그는 벚꽃 엔딩만** |
| 같은 응답의 `tag.release_group` (지금 버림) | 사건의 지평선 `k-pop, pop`, 벚꽃 엔딩 `rock, indie rock, folk rock, k-pop`, 주저하는 연인들을 위해 `k-pop`. 없는 곡도 많다 |
| 같은 응답의 `recording.rels` (지금 버림) | 벚꽃 엔딩: `장범준`(instrument) 등 6명, 주저하는 연인들을 위해: 멤버 5명(vocal/instrument), 봄이 좋냐??: `권정열` 등. 형식 `{ artist_mbid, artist_name, type, instrument? }`, `type`은 `vocal`·`instrument`·`performer`·`conductor`·`performing orchestra` |
| `artist.artists[].rels` | 링크 주소(멜론, 위키데이터 등)뿐. 가수끼리의 관계는 없다 |
| Labs `similar-artists` | 버스커 버스커: 채지연 44, BIGBANG 42, IU 39, 2NE1 37 … 10cm 27, NELL 27. 성시경: G-DRAGON 65, PSY 54, 박정현 53. 잔나비: TWICE 35, EXO 22 … AKMU 19. 김현식: 김광석 19, 이문세 18, 김건모 18. 장범준: 볼빨간사춘기 12, 박효신 12, 백예린 11. Silica Gel: 2팀뿐(Japanese Breakfast, Olivia Rodrigo). → **인기 가수 쪽으로 쏠린다. 장르가 같은 가수를 앞으로 당기면 낫다** |
| MB `artist/<id>?inc=artist-rels` | 버스커 버스커 → 멤버 장범준·김형태·브래드. 하지만 MB는 2번 중 1번 503이고 가수마다 1번 더 불러야 해서 **쓰지 않는다**(④의 `recording.rels`로 대부분 같은 정보를 공짜로 얻는다) |
| 오프라인 `.cache/metadata` (1958곡) | 앨범 태그 있는 곡 1733, 참여 가수(`vocal`·`instrument`·`performer`, 크레딧 가수 제외) 있는 곡 1031(부트스트랩 1950곡 기준 앨범 태그 1726). → `npm run bootstrap`으로 다시 만들면 기본 노래도 새 근거를 갖는다 |

---

## 5. 1번: 비아이돌 한국 노래의 근거 보강

### 5.1 무엇을 더하나

| 근거 | 출처 | 비용 | 들어가는 곳 |
|---|---|---|---|
| A. 앨범 태그 | ④의 `tag.release_group` | 0 (이미 받는 응답) | 자기 태그가 3개 미만인 노래의 태그에 합친다 → 태그 유사도, 장르 |
| B. 참여 가수 | ④의 `recording.rels` (`vocal`, `instrument`, `performer`) | 0 (저장 열 1개) | 다리 놓기에 참여 가수의 노래 2팀 × 2곡, 가수 관계 `member` |
| C. 비슷한 가수 순서 보정 | 저장된 ③과 `artists.genres` | 0 | 다리 놓기에서 장르가 같은 가수를 앞으로 |
| D. 가수 관계 선 | 서버가 모음 안에서 계산 | 0 (네트워크 없음) | `PoolResponse.relations` → 그래프 선, MMR 유사도, 점수 내역 |

가수 관계의 세 종류와 무게(`RELATION_WEIGHT`, 세기 1일 때 선의 값):

| kind | 뜻 | 세기 | 무게 | 화면 문구 |
|---|---|---|---|---|
| `artist` | 두 노래에 같은 가수가 크레딧에 있다(피처링 포함) | 1 | 0.6 | 같은 가수의 노래라서 이어졌어요. |
| `member` | 한 노래의 참여 가수가 다른 노래의 크레딧 가수다 | 1 | 0.5 | 한쪽 노래에 연주나 노래로 참여한 가수의 노래라서 이어졌어요. |
| `similar` | 한 노래의 주 가수의 비슷한 가수 목록(③)에 다른 노래의 주 가수가 있다 | 점수 ÷ 그 목록의 최고 점수 | 0.5 | 비슷한 가수의 노래라서 이어졌어요. |

선의 값 = 무게 × 세기. 한 쌍에 여러 종류가 있으면 값이 큰 하나(같으면 `artist` → `member` → `similar` 순).

**가수 관계는 두 노래 중 하나라도 함께 들은 선이 없을 때만 쓴다.** 둘 다 함께 들은 데이터가 있으면 지금 공식 그대로다(아이돌 노래 추천은 바뀌지 않는다). 그 쌍의 가중치는 `w = max(tagSim, 무게 × 세기)`.

### 5.2 core 변경

#### 5.2.1 `src/core/types.ts` (공유)

`export interface CoListen { source: string; target: string; score: number }` 줄 **바로 아래**에 넣는다.

```ts
/** Kinds of relation between the artists of two songs (live catalog design, chapter on Korean non-idol songs). */
export const RELATION_KINDS = ['artist', 'member', 'similar'] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];
/** The value of a line from a relation of strength 1, next to tag similarity (0..1). */
export const RELATION_WEIGHT: Readonly<Record<RelationKind, number>> = { artist: 0.6, member: 0.5, similar: 0.5 };
/**
 * A relation between the artists of two songs, made by the server. source < target, 0 < strength <= 1.
 * It counts only for a pair where at least one of the two songs has no co-listen line.
 */
export interface Relation { source: string; target: string; kind: RelationKind; strength: number }
```

`Dataset`의 `listenCounts?: …;` 아래에:

```ts
  /** Artist relations (Relation). Without them the graph is exactly what it was. */
  relations?: Relation[];
```

`Link`의 `tagSim: number;` 아래에:

```ts
  /** The artist relation behind this line, when one counts (value = RELATION_WEIGHT[kind] * strength). */
  relation?: { kind: RelationKind; value: number };
```

`Breakdown.link`의 두 번째 줄을 이렇게 바꾼다:

```ts
    | { kind: 'song'; parent: string; w: number; coListen: number; tagSim: number; relation?: { kind: RelationKind; value: number } };
```

#### 5.2.2 `src/core/graph.ts` (B)

1. import: `import type { Dataset, Link } from './types.ts';` → 아래 두 줄로.
   ```ts
   import { RELATION_KINDS, RELATION_WEIGHT } from './types.ts';
   import type { Dataset, Link, RelationKind } from './types.ts';
   ```
2. `interface Graph`의 `tagSim(a: number, b: number): number;` 아래에:
   ```ts
   /** The artist relation that counts for a pair: only when one of the two songs has no co-listen line. */
   relation(a: number, b: number): { kind: RelationKind; value: number } | null;
   ```
3. Step 1의 `const normalized = …` **바로 위**(즉 `totals` 계산 직후)에:
   ```ts
   // Step 1b: artist relations. They count only where co-listening says nothing about one of the two songs.
   const relations = new Map<number, { kind: RelationKind; value: number }>();
   for (const { source, target, kind, strength } of dataset.relations ?? []) {
     const a = index.get(source);
     const b = index.get(target);
     if (a === undefined || b === undefined || a === b) continue;
     if (!(RELATION_KINDS as readonly string[]).includes(kind) || !(strength > 0)) continue;
     if (totals[a] !== 0 && totals[b] !== 0) continue;
     const value = RELATION_WEIGHT[kind] * Math.min(1, strength);
     const key = Math.min(a, b) * n + Math.max(a, b);
     const known = relations.get(key);
     if (!known || value > known.value) relations.set(key, { kind, value });
   }
   const relation = (a: number, b: number) => relations.get(Math.min(a, b) * n + Math.max(a, b)) ?? null;
   const related = (a: number, b: number) => relation(a, b)?.value ?? 0;
   ```
4. Step 4의 `for (let a = 0; a < n; a++) { … }` 반복문이 끝난 **바로 다음 줄**에:
   ```ts
   for (const key of relations.keys()) pairs.add(key);
   ```
5. Step 5 `weigh`의 첫 줄을 바꾼다:
   ```ts
   if (totals[a] === 0 || totals[b] === 0) return Math.max(tagSim(a, b), related(a, b));
   ```
6. Step 7의 조건 `if (find(a) !== find(b) && tagSim(a, b) > 0)` → `if (find(a) !== find(b) && (tagSim(a, b) > 0 || related(a, b) > 0))`.
7. 마지막 `links` 만들기:
   ```ts
   const links = [...kept].map(({ a, b, w }) => {
     const found = relation(a, b);
     const link: Link = { a: ids[a]!, b: ids[b]!, w, coListen: coListen(a, b), tagSim: tagSim(a, b), ...(found ? { relation: { ...found } } : {}) };
     …(나머지 그대로)
   ```
8. `return { ids, index, vectors, hasTags, links, neighbors, rawScores, coListen, tagSim, relation };`

`relations`가 비면 모든 값이 지금과 같다(`related`가 늘 0, 새 쌍 없음, 링크에 `relation` 키 없음). `test/core.test.ts:48`의 `toEqual`도 그대로 통과해야 한다.

#### 5.2.3 `src/core/recommend.ts` (B)

1. `pickDiverse`의 `similarity`를 바꾼다:
   ```ts
   const similarity = (a: number, b: number) =>
     Math.max(hasTags[a] && hasTags[b] ? graph.tagSim(a, b) : graph.coListen(a, b), graph.relation(a, b)?.value ?? 0);
   ```
   (태그 없는 같은 가수 두 곡이 5곡에 함께 들어가는 것을 막는다.)
2. `linkAbove`의 마지막 두 줄:
   ```ts
   const { w, coListen, tagSim, relation } = lineBetween(graph, graph.index.get(parent!)!, graph.index.get(id)!);
   return { kind: 'song', parent: parent!, w, coListen, tagSim, ...(relation ? { relation } : {}) };
   ```

`old.ts`(옛 공식)는 `rawScores`만 쓰므로 바뀌지 않는다. 나무의 `tagOnlyLink: coListen === 0`도 그대로라서 가수 관계 선은 점선으로 그려진다.

### 5.3 서버 변경

#### 5.3.1 `server/config.ts` (공유)

`export const BACKGROUND_LISTS = 16;` 바로 아래에:

```ts
/** Artists who sang or played on a song (④ recording.rels) kept per song (design: Korean non-idol songs). */
export const MAX_PERFORMERS = 4;
/** Of those, how many a bridge asks for songs (2 songs each, like a similar artist). */
export const BRIDGE_PERFORMERS = 2;
/** Similar artists a bridge ranks before it prefers the ones with stored songs. */
export const BRIDGE_ARTIST_CANDIDATES = 6;
/** A similar artist that shares a genre with the start's artist ranks (1 + this) times higher. */
export const GENRE_MATCH_BONUS = 1;
/** A song with fewer tags of its own than this also takes the tags of its album (release group). */
export const THIN_TAGS = 3;
/** Artist relations kept per song in a pool answer, strongest first. */
export const RELATIONS_PER_SONG = 6;
```

`SCHEMA_VERSION`: 고치기 직전에 다시 읽고 **그때 값 + 1**(00-overview 5절).

#### 5.3.2 `server/db.ts` (공유)

1. `export interface StoredTags { recording: RawTag[]; artist: RawTag[] }` →
   `export interface StoredTags { recording: RawTag[]; artist: RawTag[]; /** The album's (release group's) tags, when ④ gave any. */ release_group?: RawTag[] }`
2. `SongRow`의 `used_at: number | null;` 아래에: `/** JSON string[]: artists who sang or played on the song (④ recording.rels). NULL: not known. */ performers: string | null;`
3. `SongInfo`의 `artists: …;` 아래에: `/** Artists who sang or played on the song, not credited ones; at most MAX_PERFORMERS. */ performers?: string[] | null;`
4. `BootstrapSong`에 `performers?: string[];` 추가.
5. `SCHEMA`의 `songs` 표: `tags TEXT,` 줄 바로 아래에 `performers TEXT,` 한 줄.
6. `saveSongInfo`의 SQL: 열 목록에 `performers`, `VALUES`에 `?` 하나, `ON CONFLICT … DO UPDATE SET`에 `performers = excluded.performers`를 더한다. 값은 `JSON.stringify(info.tags)` 다음에 `info.performers == null ? null : JSON.stringify(info.performers)`. (열 순서와 `?` 개수를 반드시 맞춘다.)
7. `importBootstrap`의 `db.saveSongInfo({ … })`에 `performers: song.performers ?? null,` 추가.
8. `getSimilarArtists(` 함수 **바로 아래**에 새 함수(기존 `getSimilarArtists`는 바꾸지 않는다. `test/server-cache.test.ts:134`가 그 모양을 본다):
   ```ts
   /** The stored similar artists (③) of these artists, with their scores, best first. Artists without a list are left out. */
   similarArtistRows(artistIds: readonly string[]) {
     const found = new Map<string, ListRow[]>();
     for (const part of chunks([...new Set(artistIds)])) {
       const rows = all<{ artist_id: string; other_id: string; score: number }>(
         `SELECT artist_id, other_id, score FROM similar_artists WHERE artist_id IN (${marks(part.length)}) ORDER BY artist_id, score DESC, other_id`,
         ...part);
       for (const row of rows) {
         const list = found.get(row.artist_id) ?? [];
         list.push({ id: row.other_id, score: row.score });
         found.set(row.artist_id, list);
       }
     }
     return found;
   },
   ```

`server/cache.ts`는 고치지 않는다(노래 행을 지우면 `performers`도 함께 지워진다).

#### 5.3.3 `server/evidence.ts` (새, B)

```ts
// Evidence for songs without co-listen data (design: Korean non-idol songs): the album's tags, the artists who
// played on a song, the order of similar artists for a bridge, and the artist relations a pool sends.
import { GENRES, RELATION_KINDS, RELATION_WEIGHT } from '../src/core/index.ts';
import type { GenreId, Relation, RelationKind } from '../src/core/index.ts';
import { ID_PATTERN } from '../src/api/types.ts';
import { BRIDGE_ARTIST_CANDIDATES, GENRE_MATCH_BONUS, MAX_PERFORMERS, RELATIONS_PER_SONG, THIN_TAGS } from './config.ts';
import { genresFromTags } from './db.ts';
import type { RawTag, StoredTags } from './db.ts';

/** Relations of ④ recording.rels that mean someone sang or played on the recording. */
export const PERFORMER_TYPES: readonly string[] = ['vocal', 'instrument', 'performer'];
```

이 파일에 아래 함수 7개를 export한다. 모두 순수 함수이고 결정적이다.

| 함수 | 시그니처 | 규칙 |
|---|---|---|
| `pickPerformers` | `(rels: unknown, credited: ReadonlySet<string>): string[]` | 배열이 아니면 `[]`. 항목마다 `artist_mbid`가 `ID_PATTERN`에 맞고 `type`이 `PERFORMER_TYPES`에 있고 `credited`에 없고 아직 없으면 넣는다. 처음 나온 순서. `MAX_PERFORMERS`개에서 멈춘다 |
| `parsePerformers` | `(json: string \| null): string[]` | `null`이나 잘못된 JSON은 `[]`. 배열 중 `ID_PATTERN`에 맞는 문자열만 |
| `parseGenreList` | `(json: string \| null): GenreId[]` | `null`이나 잘못된 JSON은 `[]`. `GENRES`에 있는 id만 |
| `withAlbumTags` | `(tags: StoredTags): RawTag[]` | `tags.recording.length >= THIN_TAGS`이거나 앨범 태그가 없으면 `tags.recording`을 **그대로**(같은 배열) 돌려준다. 아니면 둘을 태그 이름으로 합친다: 노래 태그를 먼저 그 순서대로, 앨범에만 있는 태그는 뒤에 그 순서대로, 같은 이름이면 `count`는 큰 값(`genre_mbid`는 있는 쪽). 앨범 태그의 `artist_mbid`는 넣지 않는다 |
| `startGenres` | `(artistGenres: readonly GenreId[], tags: StoredTags \| null): GenreId[]` | `artistGenres`가 비어 있지 않으면 그 복사본. 아니면 `tags`가 `null`이면 `[]`, 있으면 `genresFromTags([...tags.recording, ...(tags.release_group ?? []), ...tags.artist])` |
| `orderSimilarArtists` | `(rows: readonly { id: string; score: number }[], genresOfArtist: (id: string) => readonly GenreId[], wanted: readonly GenreId[], hasSongs: (id: string) => boolean, count: number): string[]` | 아래 코드 |
| `buildRelations` | `(input: RelationInput): Relation[]` | 아래 코드 |

```ts
export function orderSimilarArtists(
  rows: readonly { id: string; score: number }[], genresOfArtist: (id: string) => readonly GenreId[],
  wanted: readonly GenreId[], hasSongs: (id: string) => boolean, count: number,
): string[] {
  const top = Math.max(0, ...rows.map((row) => row.score));
  if (top <= 0) return [];
  const ranked = rows.filter((row) => row.score > 0).map((row) => {
    const match = wanted.length > 0 && genresOfArtist(row.id).some((genre) => wanted.includes(genre));
    return { id: row.id, rank: (row.score / top) * (match ? 1 + GENRE_MATCH_BONUS : 1) };
  }).sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, BRIDGE_ARTIST_CANDIDATES);
  // Among the best few, artists whose songs are stored come first: no wait for MusicBrainz.
  return [...ranked.filter((row) => hasSongs(row.id)), ...ranked.filter((row) => !hasSongs(row.id))].slice(0, count).map((row) => row.id);
}

export interface RelationInput {
  /** The songs of the pool, in pool order. */
  ids: readonly string[];
  /** Credited artists per song, the main artist first. */
  credits: ReadonlyMap<string, readonly { id: string }[]>;
  /** Artists who sang or played on each song (not credited). */
  performers: ReadonlyMap<string, readonly string[]>;
  /** Stored similar artists (③) per artist, with scores. */
  similar: ReadonlyMap<string, readonly { id: string; score: number }[]>;
  /** Songs that have a co-listen line in the pool: a pair of two such songs gets no relation. */
  connected: ReadonlySet<string>;
}

export function buildRelations({ ids, credits, performers, similar, connected }: RelationInput): Relation[] {
  const order = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  const best = new Map<string, { relation: Relation; value: number }>();
  const consider = (a: string, b: string, kind: RelationKind, strength: number) => {
    if (a === b || !(strength > 0) || (connected.has(a) && connected.has(b))) return;
    const [source, target] = a < b ? [a, b] : [b, a];
    const key = `${source} ${target}`;
    const capped = Math.min(1, strength);
    const value = RELATION_WEIGHT[kind] * capped;
    const known = best.get(key);
    if (known && (known.value > value || (known.value === value && RELATION_KINDS.indexOf(known.relation.kind) <= RELATION_KINDS.indexOf(kind)))) return;
    best.set(key, { relation: { source, target, kind, strength: capped }, value });
  };
  const byArtist = new Map<string, string[]>(); // every credited artist -> its songs
  const byMain = new Map<string, string[]>();   // main artist -> its songs
  for (const id of ids) {
    const list = credits.get(id) ?? [];
    for (const { id: artist } of list) byArtist.set(artist, [...(byArtist.get(artist) ?? []), id]);
    if (list[0]) byMain.set(list[0].id, [...(byMain.get(list[0].id) ?? []), id]);
  }
  for (const songs of byArtist.values()) {
    for (let i = 0; i < songs.length; i++) for (let j = i + 1; j < songs.length; j++) consider(songs[i]!, songs[j]!, 'artist', 1);
  }
  for (const a of ids) for (const artist of performers.get(a) ?? []) for (const b of byArtist.get(artist) ?? []) consider(a, b, 'member', 1);
  for (const a of ids) {
    const main = credits.get(a)?.[0]?.id;
    const rows = main ? (similar.get(main) ?? []) : [];
    const top = Math.max(0, ...rows.map((row) => row.score));
    if (top <= 0) continue;
    for (const { id: other, score } of rows) {
      if (other === main || !(score > 0)) continue;
      for (const b of byMain.get(other) ?? []) consider(a, b, 'similar', score / top);
    }
  }
  // Each song keeps its RELATIONS_PER_SONG strongest; a pair stays when one of its two songs keeps it.
  const partners = new Map<string, { other: string; value: number; key: string }[]>();
  for (const [key, { relation, value }] of best) {
    partners.set(relation.source, [...(partners.get(relation.source) ?? []), { other: relation.target, value, key }]);
    partners.set(relation.target, [...(partners.get(relation.target) ?? []), { other: relation.source, value, key }]);
  }
  const kept = new Set<string>();
  for (const list of partners.values()) {
    list.sort((x, y) => y.value - x.value || order(x.other, y.other));
    for (const { key } of list.slice(0, RELATIONS_PER_SONG)) kept.add(key);
  }
  return [...kept].map((key) => best.get(key)!.relation).sort((x, y) => order(x.source, y.source) || order(x.target, y.target));
}
```

#### 5.3.4 `server/sources.ts` (B)

1. import에 `import { pickPerformers } from './evidence.ts';`
2. `RecordingMetadata`:
   - `tag: { recording: MetaTag[]; artist: MetaTag[] };` → `tag: { recording: MetaTag[]; artist: MetaTag[]; /** The album's (release group's) tags. */ release_group?: MetaTag[] };`
   - 그 아래에 `/** Artists who sang or played on the recording (recording.rels), credited ones left out. */ performers?: string[];`
3. `readMetadata`의 `return { … }` 바로 위에:
   ```ts
   const albumTags = tags(tag.release_group);
   const performers = pickPerformers(entry.recording.rels, new Set(artists.map((artist) => artist.artist_mbid)));
   ```
   그리고 `return`의 `tag:` 줄을 `tag: { recording: tags(tag.recording), artist: tags(tag.artist), ...(albumTags.length > 0 ? { release_group: albumTags } : {}) },`로, 그 다음 줄에 `...(performers.length > 0 ? { performers } : {}),`를 더한다.

`recordingMetadata`의 요청 본문(`inc: 'tag artist release'`)은 **바꾸지 않는다**. 이미 이 둘이 들어 있다(4장).

#### 5.3.5 `server/catalog.ts` `toSongInfo` (B)

```ts
const albumTags = best(meta.tag.release_group ?? []);
…
tags: { recording: best(meta.tag.recording), artist: best(artistTags), ...(albumTags.length > 0 ? { release_group: albumTags } : {}) },
performers: meta.performers ?? [],
```

(`artists:` 줄은 그대로. 가수 장르는 지금처럼 가수 태그로만 구한다.)

#### 5.3.6 `scripts/` (B)

- `scripts/select.d.mts`의 `ApiMetadata`: `recording`에 `rels?: unknown[]`, `tag`에 `release_group?: ApiTag[]`를 더한다.
- `scripts/build-bootstrap.ts`:
  - import에 `import { pickPerformers } from '../server/evidence.ts';`
  - 상수 `const MAX_ALBUM_TAGS = 6;` (`MAX_RAW_TAGS` 아래, 주석: 파일 크기를 줄이려고 앨범 태그는 6개까지).
  - `rawTags`의 반환: `const album = keep(meta.tag?.release_group).slice(0, MAX_ALBUM_TAGS);` 후 `return { recording: keep(meta.tag?.recording), artist: keep(meta.tag?.artist), ...(album.length > 0 ? { release_group: album } : {}) };`
  - `fromMetadata`: 끝에 `...performersOf(meta)`를 더하고, 위에 `const performersOf = (meta: ApiMetadata) => { const list = pickPerformers(meta.recording.rels, new Set(meta.artist.artists.map((a) => a.artist_mbid))); return list.length > 0 ? { performers: list } : {}; };`
- 다시 만들기 (네트워크 없음, `.cache/`가 사용자 폴더에 있다):
  ```bash
  cd /Users/jiwonhan/git/tune
  OLD=$(mktemp -d)/bootstrap.json && cp server/data/bootstrap.json "$OLD" && cp src/data/artist-ids.json "$OLD.ids"
  npm run bootstrap
  node -e '
  const a = require(process.argv[1]), b = require("./server/data/bootstrap.json");
  const strip = (s) => { const { performers, ...rest } = s; const { release_group, ...tags } = s.tags; return { ...rest, tags }; };
  console.log({
    same: JSON.stringify({ ...a, songs: a.songs.map(strip) }) === JSON.stringify({ ...b, songs: b.songs.map(strip) }),
    withAlbumTags: b.songs.filter((s) => s.tags.release_group?.length).length,
    withPerformers: b.songs.filter((s) => s.performers?.length).length,
  });' "$OLD"
  cmp "$OLD.ids" src/data/artist-ids.json && echo "artist-ids same"
  ```
  기대: `same: true`, `withAlbumTags` 약 1726, `withPerformers` 1000 안팎, `artist-ids same`. `same`이 false면 멈추고 무엇이 달라졌는지 보고한다(다른 값이 바뀌면 안 된다).

#### 5.3.7 `server/pool.ts` (B)

import에 `import { buildRelations, orderSimilarArtists, parseGenreList, parsePerformers, startGenres, withAlbumTags } from './evidence.ts';`, 설정에서 `BRIDGE_PERFORMERS`를 더하고, `import type { SongRow, StoredTags } from './db.ts';`로 바꾼다.

**(a) 다리 놓기 (3단계, `const filling = bridges.map(async (bridge) => {` … `});` 전체 교체)**

```ts
const filling = bridges.map(async (bridge) => {
  const credits = db.songArtists([bridge.start]).get(bridge.start) ?? [];
  const artistId = credits[0]?.id;
  if (!artistId) return;
  const credited = new Set(credits.map((artist) => artist.id));
  const startRow = db.getSongs([bridge.start]).get(bridge.start);
  const keep = (songs: string[]) => { for (const id of songs) if (id !== bridge.start) bridge.found.add(id); };
  // Artists who sang or played on the start (④ recording.rels): their songs are asked for at once, stored ones first.
  const performers = parsePerformers(startRow?.performers ?? null).filter((id) => !credited.has(id));
  const performerCounts = db.songCountsOf(performers);
  const chosenPerformers = [...performers.filter((id) => performerCounts.has(id)), ...performers.filter((id) => !performerCounts.has(id))]
    .slice(0, BRIDGE_PERFORMERS);
  const performerWork = Promise.all(chosenPerformers.map(async (id) =>
    keep(await catalog.topSongs(id, BRIDGE_SONGS_PER_ARTIST, 'user').catch(() => { degraded = true; return [] as string[]; }))));
  const [same, similar] = await Promise.all([
    catalog.topSongs(artistId, BRIDGE_SONGS_OF_SAME_ARTIST, 'user').catch(() => { degraded = true; return [] as string[]; }),
    catalog.similarArtists(artistId, 'user').catch(() => { degraded = true; return [] as string[]; }),
  ]);
  keep(same);
  for (const id of same) if (id !== bridge.start) bridge.sameArtist.add(id);
  const named = db.getArtists([...similar, artistId]);
  const real = new Set(similar.filter((id) => !credited.has(id) && !isPlaceholderArtist(named.get(id)?.name ?? '')));
  const rows = (db.similarArtistRows([artistId]).get(artistId) ?? []).filter((row) => real.has(row.id));
  const wanted = startGenres(parseGenreList(named.get(artistId)?.genres ?? null), tagsOf(startRow));
  const counts = db.songCountsOf([...real]);
  const ordered = orderSimilarArtists(rows, (id) => parseGenreList(named.get(id)?.genres ?? null), wanted, (id) => counts.has(id), BRIDGE_ARTISTS);
  await Promise.all([performerWork, ...ordered.map(async (id) =>
    keep(await catalog.topSongs(id, BRIDGE_SONGS_PER_ARTIST, 'user').catch(() => { degraded = true; return []; })))]);
});
```

`createPoolService` 안, `build` 위에 도우미 하나:

```ts
/** The stored tags of a row, or null. */
const tagsOf = (row: SongRow | undefined): StoredTags | null => {
  if (!row?.tags) return null;
  try { return JSON.parse(row.tags) as StoredTags; } catch { return null; }
};
```

**(b) 장르 대체 (같은 3단계, `if (effective < BRIDGE_MIN_SONGS || …) {` 블록 안)** 가수 장르만 보던 세 줄(`const artistId = …`, `let genres …`, `try { genres = JSON.parse(…) } catch …`)을 아래로 바꾼다. 가수 태그가 없는 가수(예: 버스커 버스커)도 노래·앨범 태그로 장르를 찾는다.

```ts
const startArtist = db.songArtists([start]).get(start)?.[0]?.id;
const genres: string[] = startGenres(
  parseGenreList(startArtist ? db.getArtists([startArtist]).get(startArtist)?.genres ?? null : null),
  tagsOf(db.getSongs([start]).get(start)));
```

**(c) 앨범 태그 (6단계)** `const tagInput = new Map(finalIds.map((id) => {` 안:

```ts
const stored = JSON.parse(info.get(id)!.tags!) as StoredTags;
return [id, { tag: { recording: withAlbumTags(stored), artist: stored.artist }, artist: { artists: [{ artist_mbid: pooledCredits.get(id)![0]!.id }] } }] as const;
```

**(d) 가수 관계 (7단계)** `const connected = new Set(…);` 줄 **바로 아래**:

```ts
// Artist relations for the songs that co-listening says nothing about (design: Korean non-idol songs).
const relations = buildRelations({
  ids: finalIds,
  credits: pooledCredits,
  performers: new Map(finalIds.map((id) => [id, parsePerformers(info.get(id)!.performers)])),
  similar: db.similarArtistRows([...new Set(finalIds.map((id) => pooledCredits.get(id)![0]!.id))]),
  connected,
});
```

마지막 `return`에 `relations`를 더한다: `return { songs, edges, relations, listenCounts, missing: missingHeard, pendingArtists, degraded };`

(e) `removed`는 6장.

#### 5.3.8 `src/api/types.ts`, `src/api/client.ts`, `src/ui/app.ts` (공유)

- `src/api/types.ts` 3행: `import type { CoListen, GenreId, Relation, Song, Taste } from '../core/index.ts';`
- `PoolResponse`의 `edges: CoListen[];` 아래:
  ```ts
  /** Artist relations between songs of `songs` (design: Korean non-idol songs); the server always sends them. */
  relations?: Relation[];
  ```
- `src/api/client.ts`: 3행 import에 `Relation`, 4행 `import { GENRES } …`을 `import { GENRES, RELATION_KINDS } from '../core/index.ts';`로. `isEdge` 줄 아래에:
  ```ts
  const isRelation = (v: unknown): v is Relation => isObject(v) && isString(v.source) && isString(v.target)
    && (RELATION_KINDS as readonly string[]).includes(v.kind as string) && isNumber(v.strength) && v.strength > 0 && v.strength <= 1;
  ```
  `poolResponse`: 검사 조건에 `|| (value.relations !== undefined && !isList(value.relations, isRelation))`를 더하고, 반환 객체의 `edges: value.edges,` 뒤에 `...(value.relations !== undefined ? { relations: value.relations as Relation[] } : {}),`. (`relations`가 없는 답은 키 없이 돌려준다. `test/ui-client.test.ts:52`의 `toEqual(pool)`이 그대로 통과한다.)
- `src/ui/app.ts` `install()`: `createRecommender({ nodes: pool.songs, edges: pool.edges, listenCounts: pool.listenCounts, relations: pool.relations })`.
- `src/ui/app.ts` `createLegend()`: `['key-dashed', '함께 들은 데이터가 없어 곡 정보로만 연결'],` → `['key-dashed', '함께 들은 데이터가 없어 곡 정보나 가수 관계로 연결'],`
- `scripts/smoke.ts` 63행 `createRecommender({ … })`에도 `relations: response.relations`. 68행 출력 줄 끝(괄호 안 `without lines` 뒤)에 `, ${response.relations?.length ?? 0} artist relations`를 더한다.

#### 5.3.9 점수 내역 (`src/ui/panel.ts`, 공유)

파일 위쪽 상수들 사이, `const MOVED_UP = '위로 올린 곡';` 줄 **바로 아래**(`createPanel` 밖)에:

```ts
/** Why a line rests on the artists (design: Korean non-idol songs). */
const RELATION_TEXTS: Record<RelationKind, string> = {
  artist: '같은 가수의 노래라서 이어졌어요.',
  member: '한쪽 노래에 연주나 노래로 참여한 가수의 노래라서 이어졌어요.',
  similar: '비슷한 가수의 노래라서 이어졌어요.',
};
```

`connection`의 마지막 인자(`dashed ? '함께 들은 데이터가 없어 곡 정보로만 연결했어요.' : …`)를 바꾼다:

```ts
dashed
  ? link.relation
    ? `${RELATION_TEXTS[link.relation.kind]} 가수 관계 ${num(link.relation.value, 2)}, 곡 정보(태그) 비슷함 ${num(link.tagSim, 2)}`
    : '함께 들은 데이터가 없어 곡 정보로만 연결했어요.'
  : `함께 들은 정도 ${num(link.coListen, 2)}, 곡 정보(태그) 비슷함 ${num(link.tagSim, 2)}`);
```

### 5.4 상수 정리

| 이름 | 값 | 파일 |
|---|---|---|
| `RELATION_WEIGHT` | artist 0.6, member 0.5, similar 0.5 | `src/core/types.ts` |
| `MAX_PERFORMERS` | 4 | `server/config.ts` |
| `BRIDGE_PERFORMERS` | 2 | `server/config.ts` |
| `BRIDGE_ARTIST_CANDIDATES` | 6 | `server/config.ts` |
| `GENRE_MATCH_BONUS` | 1 | `server/config.ts` |
| `THIN_TAGS` | 3 | `server/config.ts` |
| `RELATIONS_PER_SONG` | 6 | `server/config.ts` |
| `MAX_ALBUM_TAGS` | 6 (bootstrap만) | `scripts/build-bootstrap.ts` |
| `SCHEMA_VERSION` | 그때 값 + 1 | `server/config.ts` |

### 5.5 테스트: 서버 (`test/server-evidence.test.ts`, 새 파일)

머리: `// @vitest-environment node`, `import './server-setup.ts';` (`test/server-pool.test.ts`와 같다). 도우미 `none`, `request`, `run`은 `test/server-pool.test.ts:12-18`에서 이 파일로 복사한다(다른 테스트 파일을 import하지 않는다).

**`test/server-world.ts` 변경 (공유, 더하기만)**
- `WorldSong`에: `/** ④ tag.release_group */ albumTags?: { tag: string; count: number; genre_mbid?: string }[];` 와 `/** ④ recording.rels */ performers?: { id: string; name: string; type: string }[];`
- `metaOf`: `recording` 객체 끝에 `...(song.performers ? { rels: song.performers.map((p) => ({ artist_mbid: p.id, artist_name: p.name, type: p.type })) } : {})`, `tag` 객체 끝에 `...(song.albumTags ? { release_group: song.albumTags } : {})`.

**순수 함수 테스트**

| 이름 | 확인 |
|---|---|
| `pickPerformers keeps vocal, instrument and performer, without credited artists, once, at most 4` | rels: 크레딧 가수 aid(1) vocal, aid(2) instrument, aid(2) vocal(중복), aid(3) producer, `'x'` instrument(잘못된 id), aid(4) performer, aid(5) vocal, aid(6) vocal, aid(7) vocal, credited {aid(1)} → `[aid(2), aid(4), aid(5), aid(6)]`. `pickPerformers(null, new Set())` → `[]` |
| `withAlbumTags adds the album's tags to a song with fewer than 3 of its own` | `{ recording: [{tag:'rock',count:1}], artist: [], release_group: [{tag:'rock',count:2},{tag:'indie rock',count:1,genre_mbid:'g'}] }` → `[{tag:'rock',count:2},{tag:'indie rock',count:1,genre_mbid:'g'}]`. 노래 태그 3개면 결과가 `toBe(tags.recording)`(같은 배열) |
| `startGenres falls back to the song and album tags` | `startGenres([], { recording: [], artist: [], release_group: [{tag:'indie rock',count:1}] })` → `['alternative']`. `startGenres(['ballad'], null)` → `['ballad']` |
| `orderSimilarArtists puts artists of the same genre first, then stored ones among the best six` | rows `[{20,44},{21,27},{22,20},{23,12}]`(aid), 장르 20 kpop, 21 alternative, 22 rock, 23 alternative, wanted `['alternative']`. 모두 저장 → `[aid(21), aid(20), aid(23)]` (순위 27/44·2=1.227, 1, 12/44·2=0.545, 20/44=0.455). 22·23만 저장 → `[aid(23), aid(22), aid(21)]` |
| `buildRelations keeps the six strongest per song and a pair when either side keeps it` | 같은 가수 노래 sid(1)…sid(9) 9곡, 다른 근거 없음 → 33쌍, `(7,8)`, `(7,9)`, `(8,9)`는 없다(모든 값 0.6, 같으면 id 순서로 6개씩 남김: 1–7번 곡은 자기 빼고 1–7, 8·9번 곡은 1–6을 남긴다) |
| `buildRelations skips pairs of two connected songs and keeps the strongest kind` | 같은 가수이며 둘 다 `connected` → 없음. 한쪽만 `connected` → `artist` 1개. 같은 가수이면서 비슷한 가수 목록에도 있는 쌍 → `kind: 'artist'`. 결과는 `source < target`, source → target 순 |

**가짜 세계 테스트 `a Korean indie song without co-listen data gets bridges and relations` (손으로 정한 값)**

세계(모두 `addSong(t.world, n, a, extra)`):

| 노래 | 가수 | 설정 |
|---|---|---|
| sid(1) "벚꽃" | aid(10) | `tags: [], artistTags: [], albumTags: [{ tag: 'indie rock', count: 1, genre_mbid: 'g-indie' }], performers: [{ id: aid(11), name: 'Jang', type: 'instrument' }, { id: aid(19), name: 'Producer', type: 'producer' }], listens: 500` |
| sid(2), sid(3) | aid(10) | `tags: [], artistTags: [], listens: 400 / 300` |
| sid(4), sid(5) | aid(11) | `tags: [], artistTags: [{ tag: 'indie rock', count: 2, genre_mbid: 'g-indie' }], listens: 800 / 700` |
| sid(6), sid(7) | aid(20) | `artistTags: [{ tag: 'k-pop', count: 5 }]` |
| sid(8), sid(9) | aid(21) | `artistTags: [{ tag: 'indie rock', count: 5 }]` |
| sid(10), sid(11) | aid(22) | `artistTags: [{ tag: 'rock', count: 5 }]` |
| sid(12), sid(13) | aid(23) | `artistTags: [{ tag: 'indie rock', count: 5 }]` |

`t.world.artistSongs`: aid(10) → 1,2,3 / aid(11) → 4,5 / aid(20) → 6,7 / aid(21) → 8,9 / aid(22) → 10,11 / aid(23) → 12,13. `t.world.similarArtists.set(aid(10), [{ id: aid(20), score: 44 }, { id: aid(21), score: 27 }, { id: aid(22), score: 20 }, { id: aid(23), score: 12 }])`. 유사곡 목록은 하나도 없다. 풀 전에 `await t.clock.until(t.catalog.loadSongs([6,7,8,9,10,11,12,13].map(sid), 'user'))`(비슷한 가수의 장르와 "저장된 노래"를 만든다). 그리고 `request([sid(1)])`로 모음을 만든다(`PoolObserver`로 `r`을 본다).

기대(손 계산):
- `JSON.parse(t.db.getSong(sid(1))!.performers!)`가 `[aid(11)]` (producer 빠짐).
- 다리 노래 = 같은 가수 {2, 3} + 참여 가수 {4, 5} + 비슷한 가수 순서 [21, 20, 23]의 {8, 9, 6, 7, 12, 13} = 10곡. `seen.r.get(x)`가 모두 `0.5 / 10 = 0.05`(`toBeCloseTo(…, 10)`). `seen.r.has(sid(10))`, `seen.r.has(sid(11))`은 false (aid(22)는 장르가 달라 밀림. 지금 코드라면 점수 순서 20, 21, 22라서 10, 11이 들어온다).
- 응답의 sid(1) 노래 `tags`에 `{ name: 'indie rock', count: 1 }`이 있다(앨범 태그).
- `relations`에 있다: `{ source: sid(1), target: sid(2), kind: 'artist', strength: 1 }`, `{ source: sid(1), target: sid(4), kind: 'member', strength: 1 }`, `sid(1)–sid(8)`은 `kind: 'similar'`, `strength` ≈ `27 / 44`(`toBeCloseTo(0.613636, 5)`). `sid(1)–sid(6)`은 `similar` 세기 1. 모든 항목 `source < target`. sid(10)이 들어간 항목은 없다.
- 이어서 같은 응답으로 `createRecommender({ nodes: songs, edges, listenCounts, relations })`를 만들면 `recommend(NO_TASTE, [sid(1)], DEFAULT_SETTINGS).tree.has(sid(2))`가 true, `relations`를 빼고 만들면 false(태그 없는 같은 가수 노래는 이전에는 닿지 않았다).

**`test/server-sources.test.ts`에 덧붙이기:** `④ reads the album's tags and the artists who played on the recording` — 가짜 응답 한 개(`jsonReply`)로 `recordingMetadata`를 불러 `release_group`과 `performers`(5장 규칙)를 확인한다. 기존 fixture 테스트는 그대로.

**`test/server-db.test.ts`에 덧붙이기:** `stores who played on a song, and the scores of similar artists` — `saveSongInfo({ …, performers: [aid(2)] })` 후 `getSong(id)!.performers === JSON.stringify([aid(2)])`, `performers` 없이 저장하면 `null`. `saveSimilarArtists(aid(1), [{id: aid(2), score: 9}, {id: aid(3), score: 4}], 1)` 후 `similarArtistRows([aid(1), aid(9)])`가 `Map { aid(1) => [{id: aid(2), score: 9}, {id: aid(3), score: 4}] }`(aid(9) 없음). 이 파일의 기존 헬퍼를 그대로 쓴다.

**`test/server-cache.test.ts` 54–55행:** 이름을 `'is version 6 or later, frees pages …'`로, `expect(SCHEMA_VERSION).toBe(5);` → `expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(6);` (D가 먼저 고쳤으면 그 줄이 6 이상을 허용하는지만 확인).

### 5.6 테스트: core 손 계산 (`test/core-relations.test.ts`, 새 파일)

```ts
const song = (id: string, artist: string): Song => ({
  id, title: id, artist, region: 'KR', releaseDate: null, tagOnly: true, tags: [], artists: [{ id: artist, name: artist }],
});
const nodes = [song('A', 'a1'), song('B', 'a1'), song('C', 'a2'), song('D', 'a3')];
const relations: Relation[] = [
  { source: 'A', target: 'B', kind: 'artist', strength: 1 },
  { source: 'A', target: 'C', kind: 'similar', strength: 0.5 },
];
```

모든 노래에 태그와 함께 들은 선이 없다. 들은 곡 `['A']`, 취향 없음(`NO_TASTE`), `DEFAULT_SETTINGS`(α 0.25, λ 0.7).

손 계산:
- 선: A–B `w = max(0, 0.6·1) = 0.6`, A–C `w = 0.5·0.5 = 0.25`. D는 떨어져 있다.
- 취향 벡터가 비어 배율은 모두 1. A에서 B로 `0.6/0.85 = 12/17`, C로 `5/17`. B와 C는 A로만 돌아간다.
- 재시작 걷기의 정상 상태: `V_A = α / (1 − (1−α)²) = 0.25 / 0.4375 = 4/7 ≈ 0.571429`, `V_B = (1−α)·V_A·12/17 = 36/119 ≈ 0.302521`, `V_C = 15/119 ≈ 0.126050`. 출발점이 하나라 종합 점수 = V.
- MMR: B `0.7·√1 = 0.7`, C `0.7·√(15/36) ≈ 0.451848`, B와 C 사이에 관계·태그·함께 들은 값이 없어 감점 0.

| 테스트 이름 | 확인 (오차 1e-4) |
|---|---|
| `without relations a song with no tags and no co-listen data has nothing to recommend` | 관계 없이 만들면 `links`가 `[]`, 추천 `[]` |
| `relations become lines of max(tag similarity, weight × strength)` | `links`가 2개: `{ a:'A', b:'B', w:0.6, coListen:0, tagSim:0, relation:{ kind:'artist', value:0.6 } }`, `{ a:'A', b:'C', w:0.25, coListen:0, tagSim:0, relation:{ kind:'similar', value:0.25 } }` (`expect.arrayContaining` + 길이 2) |
| `hand-computed walk: B 36/119, C 15/119, ranked B then C` | 추천 id `['B', 'C']`, B `combined.value` 0.302521, C 0.126050, C `diversity.finalScore` 0.451848, B `breakdown.link`이 `{ kind:'song', parent:'A', w:0.6, coListen:0, tagSim:0, relation:{ kind:'artist', value:0.6 } }`, `tree.get('B')!.tagOnlyLink === true` |
| `a relation between two songs with co-listen data changes nothing` | edges A–B 10, B–C 10에 관계 A–C(artist)를 더해도 `links`가 관계 없을 때와 `toEqual` |
| `two songs of the same artist count as similar in the final five` | 관계 A–B, A–C, B–C 모두 artist 1 → 추천 `['B','C']`, C의 `diversity.penalty` = `0.3·0.6 = 0.18`(`toBeCloseTo(0.18, 10)`), `similarTo === 'B'` |
| `bad relations are ignored` | 모르는 id, kind `'friend'`, strength 0, −1, `NaN`만 넣으면 추천 `[]` (잘못된 항목은 `as unknown as Relation`으로 넘긴다) |

### 5.7 테스트: 점수 내역 (`test/ui-relation-panel.test.ts`, 새 파일)

`test/ui-feedback.test.ts:180-221`의 `describe('the score breakdown')`와 같은 방법(`createPanel` + `panel.update`, `PROFILE`은 `./ui-stub`에서)으로 만든다. 단 **`vi.mock`은 쓰지 않는다**(실제 패널만 쓴다). 결과 하나를 손으로 만든다: 나무에 ME → P(취향 곡, `tagOnlyLink: false`) → R(`parent: P`, `tagOnlyLink: true`), 추천 R의 `breakdown.link = { kind: 'song', parent: P, w: 0.6, coListen: 0, tagSim: 0.1, relation: { kind: 'artist', value: 0.6 } }`.
- `.steps > li` 첫 줄 글에 `같은 가수의 노래라서 이어졌어요.`와 `가수 관계 0.60`, `곡 정보(태그) 비슷함 0.10`이 있다.
- `relation`을 빼면 `함께 들은 데이터가 없어 곡 정보로만 연결했어요.`가 나온다.

---

## 6. 2번: 뺀 곡 id를 `/api/pool`에 보내기

**지금:** `src/ui/app.ts:284` `api.pool({ taste, history })`. 서버 `parsePoolRequest`(`server/routes.ts:81`)가 `taste`, `history` 밖의 필드를 400 `unknown_field`로 막는다. 뺀 곡은 화면에서만 후보에서 빠지고, 서버 모음에는 남아 자리 하나를 차지한다.

**결정**
- 요청: `PoolRequest.removed?: string[]`. 뺀 곡이 없으면 **키를 보내지 않는다**(지금 요청과 같음).
- 한도: `MAX_FEEDBACK`(200, `src/core/types.ts`). 형식은 다른 id와 같은 `ID_PATTERN`. 중복은 서버가 첫 것만 남긴다. 본문 상한 64KB 안이다(200 × 약 39바이트).
- 서버는 뺀 곡을 **이웃, 넓히기, 후보**에서 뺀다. **들은 곡, 고른 가수의 노래, 장르 대표곡은 빼지 않는다**(출발점이고, 화면이 어차피 추천에서 뺀다).
- 캐시: 서버에는 노래 모음 결과를 저장하는 캐시가 없다(id마다 저장할 뿐이다). 그래서 `removed`는 어떤 캐시 키에도 들어가지 않는다. 외부 요청 본문에도 들어가지 않으므로 `upstream.ts`의 같은 요청 합치기도 그대로다. 같은 저장 상태와 같은 요청(`removed` 포함)이면 같은 모음이다.
- 개인정보: 뺀 곡 id는 **이 컴퓨터의 서버까지만** 간다. 외부 서비스로는 "뺐다"는 사실이 나가지 않는다. 옮긴 기록(`moves`)은 보내지 않는다.
- 되돌리기와의 관계: 빼고 5초 안에 다른 노래를 들어 새 모음이 오면, 그 뒤 되돌린 곡은 그 모음에 없을 수 있다. 다음 모음부터 다시 나온다. 따로 다시 받지 않는다(문서에 적는다).

**구현**

1. `src/api/types.ts` `PoolRequest`:
   ```ts
   /** removed: songs the user took out of the recommendations (at most MAX_FEEDBACK); left out when there are none. Only song ids. */
   export interface PoolRequest { taste: Taste; history: string[]; removed?: string[] }
   ```
   위 주석 블록의 "a request that has a field Taste does not have" 문장은 그대로 둔다.
2. `server/routes.ts` `parsePoolRequest` 전체:
   ```ts
   export function parsePoolRequest(body: unknown): PoolRequest {
     if (!isRecord(body)) throw bad('bad_body', '요청 형식이 올바르지 않아요.');
     onlyKeys(body, ['taste', 'history', 'removed'], '요청');
     const taste = parseTaste(body.taste);
     const { history, removed } = body;
     if (!Array.isArray(history) || history.length > MAX_HISTORY) throw bad('bad_history', `들은 기록은 ${MAX_HISTORY}곡까지 보낼 수 있어요.`);
     if (!history.every(isId)) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
     if (removed === undefined) return { taste, history: history as string[] };
     if (!Array.isArray(removed)) throw bad('bad_removed', '뺀 곡 목록이 올바르지 않아요.');
     if (removed.length > MAX_FEEDBACK) throw bad('too_many_removed', `뺀 곡은 ${MAX_FEEDBACK}곡까지 보낼 수 있어요.`);
     if (!removed.every(isId)) throw bad('bad_id', '노래 번호가 올바르지 않아요.');
     const unique = [...new Set(removed as string[])];
     return unique.length > 0 ? { taste, history: history as string[], removed: unique } : { taste, history: history as string[] };
   }
   ```
3. `server/pool.ts`: `// ---- Step 1.` 바로 아래에 `const excluded = new Set(request.removed ?? []);`. 그리고
   - `const recommendable = (row: SongRow | undefined) =>` 식에 `&& !excluded.has(row.id)`를 더한다(이웃 순위와 넓히기에 쓰인다).
   - `const fit = (id: string) => {`의 `return` 식에 `&& !excluded.has(id)`를 더한다(이웃과 후보를 넣을 때 쓰인다).
   - `heard`, `likedIds`, `genreIds`를 넣는 `put` 호출은 그대로 둔다.
4. `src/ui/app.ts` `requestPool()`:
   ```ts
   const removed = feedback.removed.slice(-MAX_FEEDBACK);
   const pool = await api.pool({ taste: tasteOf(profile!), history: [...history], ...(removed.length > 0 ? { removed } : {}) }, mine.signal);
   ```
   (`MAX_FEEDBACK`은 5행 `../core/types` import에 더한다.) 빼기 자체는 지금처럼 모음을 다시 받지 않는다. 다음에 모음을 받을 때(듣기, 취향 변경, 기록 지우기 등) 함께 간다.
5. `src/api/client.ts`의 `pool()`은 고치지 않는다(받은 요청을 그대로 JSON으로 보낸다).

**테스트**

`test/server-removed.test.ts` (새, node 환경, `import './server-setup.ts';`). 오류 코드는 `const codeOf = (work: () => unknown) => { try { work(); return null; } catch (error) { return (error as { code?: string }).code ?? null; } };`로 본다.

| 이름 | 확인 |
|---|---|
| `accepts up to 200 removed song ids and keeps each once` | `removed: [sid(1), sid(1), sid(2)]` → 결과 `removed`가 `[sid(1), sid(2)]`. 200개는 통과 |
| `leaves the key out when nothing was removed` | `removed: []` → `toEqual({ taste, history })` |
| `refuses a removed list that is not a list, too long, or has a bad id` | `'x'` → `bad_removed`, 201개 → `too_many_removed`, `['nope']` → `bad_id` |
| `a removed neighbour is not in the pool; the rest keeps its order` | `server-pool.test.ts`의 `smallWorld()`와 같은 세계(이 파일에 복사). `removed: [sid(4)]` → id가 `[sid(1), sid(2), sid(3), sid(6), sid(5)]` |
| `a removed song is not widened` | `removed: [sid(2)]` → `[sid(1), sid(4), sid(3)]`, 그리고 `t.callsTo('similar-recordings')`의 본문에 sid(2)가 없다 |
| `a listened song stays even when it was removed` | `request([sid(1)])` + `removed: [sid(1)]` → sid(1)이 있다 |
| `nothing about removing leaves the computer` | 위 모음을 만든 뒤 `JSON.stringify(t.calls)`에 `'removed'`가 없다 |

`test/ui-feedback.test.ts` 167–177행 테스트를 바꾼다(이름과 내용):

```ts
it('sends only the ids of removed songs to the server, never the moves', async () => {
  const api = await startSignedUp([S.s07]);
  expect(api.of('pool').at(-1)!.args[0]).not.toHaveProperty('removed');
  tool(S.s00, 'remove').click();
  tool(S.s02, 'up').click();
  press(card(S.s09));
  await flush();
  const sent = JSON.stringify(api.calls.map((c) => c.args));
  expect(sent).not.toContain('moves');
  expect(api.of('pool').at(-1)!.args[0]).toEqual({ taste: expect.anything(), history: [S.s07, S.s09], removed: [S.s00] });
});
```

`test/ui-client-relations.test.ts` (새). `test/ui-client.test.ts` 1–18행의 `json`, `client`, `signal`, `pool`, `request` 도우미를 이 파일에 복사한다.

| 이름 | 확인 |
|---|---|
| `posts removed song ids as given` | `api.pool({ ...request, removed: [ID] }, signal())`의 본문이 `JSON.stringify({ ...request, removed: [ID] })` |
| `returns the artist relations of the pool` | 답에 `relations: [{ source: ID, target: ID2, kind: 'member', strength: 1 }]` → 결과에 그대로 |
| `an answer without relations has no relations key` | `pool`(관계 없음) → `not.toHaveProperty('relations')` |
| `a malformed relation is a bad answer` | `kind: 'friend'` 또는 `strength: 2` → `code: 'bad_response'`로 거절 |

---

## 7. 3번: 가입 가수 추천에 두 번째 장르가 안 보임

**원인 (확인함):** `server/search.ts:267-278` `artists()`가 "맞는 장르 강도 합 → 청취 수 → 이름" 한 줄로 정렬한 뒤 `limit`(화면은 120)에서 자른다. 화면(`src/ui/signup.ts:259-268`)은 그 순서를 그대로 쓰고, 처음에는 고른 장르에 맞는 가수만 24팀 보여 준다.
- 강도가 다르면(K-pop 정말 좋아요 2 + 록 좋아요 1) K-pop 가수가 모두 2점, 록 가수가 1점이라 K-pop 가수 136팀이 120칸을 다 채운다. 기본 노래 DB로 재현한 결과: **처음 24팀 중 록 1팀, 120팀 전체에서도 록 1팀**(그 1팀도 YENA, 록 태그가 붙은 K-pop 가수). `더 보기`로도 록 가수가 나오지 않는다.
- 강도가 같으면 지금은 청취 수가 비어 있어(기본 노래는 청취 수 없이 들어감) 이름 순서로 우연히 섞인다. 쓰다 보면 청취 수가 채워지고, 한 장르가 앞을 다 차지할 수 있다.

**고침 (`server/search.ts` `artists()`만, 화면은 그대로):**

```ts
function artists(genres: Taste['genres'], limit: number): ArtistsResponse {
  // Chosen genres, stronger first, then in the order of GENRES.
  const wanted = GENRES.map(({ id }) => id).filter((id) => genres[id]).sort((a, b) => genres[b]! - genres[a]!);
  const all = …(지금과 같은 rows → { row, fit, own } 계산과 정렬. own = parseGenres(row.genres)를 객체에 함께 둔다)…;
  if (wanted.length < 2) return { artists: all.slice(0, limit).map(({ row }) => artistBrief(row)) };
  // One line per chosen genre in the order above; a genre of strength 2 gives two artists a round, strength 1 one.
  // An artist that fits several genres stands in several lines (and comes early in each, by its fit) but is taken once.
  const lines = wanted.map((genre) => ({ genre, items: all.filter((x) => x.own.includes(genre)), next: 0 }));
  const taken = new Set<string>();
  const out: typeof all = [];
  let moved = true;
  while (out.length < limit && moved) {
    moved = false;
    for (const line of lines) {
      for (let k = 0; k < genres[line.genre]! && out.length < limit; k++) {
        while (line.next < line.items.length && taken.has(line.items[line.next]!.row.id)) line.next++;
        const item = line.items[line.next];
        if (!item) break;
        taken.add(item.row.id); out.push(item); line.next++; moved = true;
      }
    }
  }
  // Then the artists of no chosen genre, in the old order.
  for (const item of all) { if (out.length >= limit) break; if (!taken.has(item.row.id)) { taken.add(item.row.id); out.push(item); } }
  return { artists: out.map(({ row }) => artistBrief(row)) };
}
```

`wanted`의 `genres[id]`는 1 또는 2다(`parseGenreQuery`가 검사). 기존 테스트 `artists list for sign-up`(`test/server-search.test.ts:86`)의 기대값은 그대로 맞는다(`{ jazz: 1, kpop: 2 }` → `[aid(2), aid(3), aid(1), aid(4)]`).

**테스트 (`test/server-search.test.ts` 끝에 덧붙이기):** `artists list for sign-up: the chosen genres take turns, a strength-2 genre twice a round`
- K-pop 가수 6팀(aid 1–6, `artistTags: [{ tag: 'k-pop', count: 5 }]`, 청취 수 900–400), 록 가수 3팀(aid 7–9, `'rock'`, 청취 수 300–100). 노래 정보와 청취 수를 미리 받는다(기존 테스트처럼).
- `artists({ kpop: 2, rock: 1 }, 6)` → `[k1, k2, r1, k3, k4, r2]`(k1 = 청취 수가 가장 많은 K-pop 가수).
- `artists({ kpop: 1, rock: 1 }, 4)` → `[k1, r1, k2, r2]`.
- 두 장르에 다 맞는 가수(aid 10, `k-pop`과 `rock` 태그)가 있으면 맨 앞에 한 번만 나온다.

---

## 8. 4번: 서버가 채워지는 동안 추천이 조금 바뀜

**결정: 코드는 고치지 않는다.**

**이유**
- `server/pool.ts`는 같은 저장 상태와 같은 요청이면 같은 모음을 만든다. 정렬은 모두 값 → id 순서(`byWeightThenId`, `byValueThenId`)이고, 무작위가 없다. 기존 테스트 `answers the same for the same stored information and the same request`(`test/server-pool.test.ts:179`)가 이미 확인한다. 화면의 계산도 결정적이다(`buildGraph`가 id를 정렬한다).
- 바뀌는 것은 **저장 상태가 바뀌어서**다: 뒤에서 받은 유사곡 목록(넓힐 노래의 목록, 최대 16개), 청취 수, 가수의 노래, 오래된 정보의 새로 받기(stale-while-revalidate), 그리고 시간 안에 오지 않은 답(`SEARCH_PHASE_MS`, `EXPAND_PHASE_MS`). 이것은 추천을 더 낫게 만드는 새 정보다.
- 막으려면 모음 결과를 저장해 두고 새 정보를 무시해야 한다. 그러면 좋아진 추천이 늦게 보이고, 언제 버릴지 정하는 규칙(무효화)이 새로 생긴다. 얻는 것보다 잃는 것이 크다.
- 그래서 `docs/user-guide.md:40`의 설명("채워지고 나면 같은 기록이면 같은 추천")을 유지하고, **"채워지면 멈춘다"를 회귀 테스트로 고정한다.**

**테스트 (`test/server-pool.test.ts` 끝에 덧붙이기)**

```ts
describe('pool: while the store fills', () => {
  it('changes only while lists come in, and stops changing once they are stored', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { listens: 100 });
    // song 1 lists songs 2..12; each of those lists two songs of its own
    for (let n = 2; n <= 12; n++) {
      addSong(t.world, n, n, { listens: 100 });
      addSong(t.world, 100 + 2 * n, 100 + 2 * n, { listens: 100 });
      addSong(t.world, 101 + 2 * n, 101 + 2 * n, { listens: 100 });
      t.world.similar.set(sid(n), [{ id: sid(100 + 2 * n), score: 50 }, { id: sid(101 + 2 * n), score: 40 }]);
    }
    t.world.similar.set(sid(1), Array.from({ length: 11 }, (_, i) => ({ id: sid(i + 2), score: 100 - i })));
    const service = createPoolService(t.catalog);
    const build = () => t.clock.until(service.build(request([sid(1)]), new AbortController().signal));
    const first = await build();
    await t.clock.advance(120_000); // the lists handed to the background arrive
    const second = await build();
    await t.clock.advance(120_000);
    const third = await build();
    expect(JSON.stringify(second)).not.toBe(JSON.stringify(first));
    expect(JSON.stringify(third)).toBe(JSON.stringify(second));
  });
});
```

까닭(주석으로 적지 않아도 된다): 첫 모음은 넓힐 노래 10곡(2–11번) 중 앞의 4곡(`EXPAND_SYNC`) 목록만 기다리고 나머지 6개는 뒤로 넘긴다. 두 번째에는 10개 목록이 다 있다. 12번 곡은 넓힐 노래가 아니라서 목록을 받지 않으므로 세 번째는 두 번째와 같다. 만약 첫째와 둘째가 같게 나오면 세계를 바꾸지 말고 `EXPAND_SYNC`/`BACKGROUND_LISTS` 값을 확인해 보고한다.

---

## 9. 구현 순서

| 단계 | 할 일 | 넘어가기 전 확인 |
|---|---|---|
| 1 | 5.2 core(`types.ts`, `graph.ts`, `recommend.ts`) + `test/core-relations.test.ts` | `npx vitest run test/core` 통과 |
| 2 | 5.3.1–5.3.5(`config`, `db`, `evidence`, `sources`, `catalog`) + `server-world.ts` + sources/db/cache 테스트 | `npx vitest run test/server-db test/server-sources test/server-cache test/server-catalog` |
| 3 | 5.3.6 `scripts/` + `npm run bootstrap` + 비교 명령 | `same: true` |
| 4 | 5.3.7 `pool.ts` + 6장 서버 부분 + `test/server-evidence.test.ts`, `test/server-removed.test.ts` | `npx vitest run test/server` |
| 5 | 5.3.8, 5.3.9, 6장 화면 부분 + `ui-*` 새 테스트, `ui-feedback` 수정 | `npx vitest run test/ui-` |
| 6 | 7장 `search.ts` + 테스트 | `npx vitest run test/server-search` |
| 7 | 8장 테스트 | `npx vitest run test/server-pool` |
| 8 | 10장 문서 | |
| 9 | 11장 확인 | 모두 통과 |

---

## 10. 문서 갱신 (자기 절만, 고치기 직전에 다시 읽고)

**`docs/2026-12-26-live-catalog-design.md`**
- 맨 끝에 새 장 `## <다음 번호>. 비아이돌 한국 노래의 근거와 서버 정리 (2026-12-26)`. 다른 트랙이 먼저 15장을 썼으면 그다음 번호. 다른 절에서 이 장을 가리킬 때는 번호 대신 `('비아이돌 한국 노래의 근거' 장)`이라고 쓴다. 내용: 4장의 측정 표(줄여서), 5.1의 근거 표와 관계 표, 그래프 규칙(`w = max(tagSim, 무게 × 세기)`, 한쪽이라도 함께 들은 선이 없을 때만, 7단계와 MMR에도), 다리 놓기 순서(같은 가수 → 참여 가수 2팀 → 비슷한 가수: 점수÷최고 × 장르 같으면 2배, 앞 6팀 중 저장된 가수 먼저, 3팀), 5.6의 손 계산 예, `removed` 규칙(6장 결정 목록), 가입 가수 번갈아 뽑기, 4번 결정과 이유(8장).
- 2.2 ④ 설명의 `tag.recording[], tag.artist[] = …` 줄 아래에 두 줄: `tag.release_group[] = { tag, count, genre_mbid? }   앨범(발매 그룹)의 태그` / `recording.rels[] = { artist_mbid, artist_name, type, instrument? }   참여 가수 (vocal·instrument·performer만 쓴다)`.
- 2.4 표 끝에 한 줄: `| 비아이돌 한국 노래 9곡 모두 유사곡 0개. 태그는 가수 태그 1개가 대부분. 앨범 태그와 참여 가수는 ④ 응답에 이미 있었다 | 앨범 태그·참여 가수·가수 관계 선 ('비아이돌 한국 노래의 근거' 장) |`
- 4.1: `PRAGMA user_version = …;` 값을 새 `SCHEMA_VERSION`으로, `songs` 표에 `performers TEXT, -- JSON: 연주나 노래로 참여한 가수 id, 최대 4 (④ recording.rels). NULL: 모름` 한 줄, `tags` 주석에 `,"release_group":[...]`.
- 4.2 `Bootstrap` 형식의 `songs` 항목에 `performers?; tags: { …; release_group? }`.
- 5.0 표 끝에 5.4의 서버 상수 6개.
- 5.3: `PoolRequest`와 `PoolResponse` 정의 줄을 새 형식으로(`removed?`, `relations?`). 오류 `bad_removed`, `too_many_removed`를 id 검사 문장 뒤에 더한다.
- 5.4: 3단계의 "이 노래들과 `s`는 함께 들은 데이터가 없으므로 선을 만들지 않는다. 계산 코드가 태그로 잇는다." → "함께 들은 선은 만들지 않는다. 대신 7단계 뒤에 가수 관계를 보낸다('비아이돌 한국 노래의 근거' 장)." 3단계 목록에 참여 가수와 순서 보정 한 줄씩. 5단계 끝에 "요청의 `removed`는 이웃·넓히기·후보에서 뺀다(들은 곡·고른 가수·장르 곡은 그대로)." 6단계 끝에 "자기 태그가 3개 미만이면 앨범 태그를 합친다." 7단계 끝에 가수 관계 한 문단.
- 5.5 `/api/artists` 줄: "장르를 두 개 이상 고르면 장르마다 줄을 세워 번갈아 뽑는다(정말 좋아요는 한 차례에 2팀, 강도 → `GENRES` 순서). 여러 장르에 맞는 가수는 한 번만."
- 8장: 첫 줄 뒤에 "화면이 이 서버에 보내는 것은 취향, 들은 노래 id, 추천에서 뺀 노래 id(최대 200개)다. 뺀 노래 id는 외부 서비스로 나가지 않는다."
- 12장 첫 줄: "아이돌이 아닌 한국 노래는 함께 들은 데이터가 거의 없다. 태그·앨범 태그·같은 가수·참여 가수·비슷한 가수로 잇는다('비아이돌 한국 노래의 근거' 장). 비슷한 가수 목록은 인기 가수 쪽으로 쏠려 있다."
- 14장: "**서버에는 아무것도 보내지 않는다**(노래 모음 요청은 그대로)." → "**서버에는 뺀 곡 id만 보낸다**(모음에서도 뺀다. 옮긴 기록은 보내지 않는다)." 맨 아래 "나중에(서버 담당과 함께)" 줄은 "(완료, 2026-12-26)"를 붙이거나 지운다.

**`docs/2026-12-25-tune-design.md`**: 5.1의 5번 줄(`5. 가중치: w = β·ĉ + (1-β)·t. …`) 끝에 ` (2026-12-26: 한쪽이라도 S = 0이면 w = max(t, 가수 관계). live catalog 설계의 '비아이돌 한국 노래의 근거' 장)`, 5.4의 유사도 문장 끝에 ` 가수 관계가 있으면 그 값과 큰 쪽.`

**`docs/user-guide.md`**
- 27행: "화면은 서버에 취향(장르, 가수 id, 시대)과 들은 노래 id만 보내고" → "화면은 서버에 취향(장르, 가수 id, 시대), 들은 노래 id, 추천에서 뺀 노래 id만 보내고(뺀 노래 id는 이 컴퓨터의 서버까지만 갑니다)".
- 52행 가입 3단계 칸 끝에: "장르를 여러 개 고르면 장르마다 번갈아 보여 줍니다(`정말 좋아요` 장르는 한 차례에 2팀)."
- 71행 `점선` 칸: "함께 들은 데이터가 없어 곡 정보(태그)나 가수 관계(같은 가수, 참여한 가수, 비슷한 가수)로 이은 연결".
- 105행 "조정은 이 브라우저에만 저장되고 서버로는 보내지 않습니다." → "조정은 이 브라우저에 저장됩니다. 뺀 곡의 id만 이 컴퓨터의 서버에 보내 다음 노래 모음에서도 빼고(외부 서비스로는 보내지 않습니다), 옮긴 기록은 보내지 않습니다. 빼고 바로 다른 노래를 들은 뒤 되돌리면, 그 곡은 다음 노래 모음부터 다시 나옵니다."
- 118행 `1. 곡 사이 연결` 끝에: "함께 들은 데이터가 없는 곡이면 가수 관계(같은 가수 0.6, 참여한 가수 0.5, 비슷한 가수 최대 0.5)와 태그 중 큰 값을 쓰고, 그 까닭을 적어 줍니다."

**`README.md`** 기능 표의 `추천된 까닭` 줄 하나만: 끝에 ". 함께 들은 데이터가 없는 노래는 같은 가수·참여한 가수·비슷한 가수 관계로도 잇습니다"를 더한다.

**`docs/backlog.md`** (자기 줄만)
- 2번 줄 끝에 ` **(완료, 2026-12-26: 앨범 태그·참여 가수·가수 관계 선. 설계 문서 '비아이돌 한국 노래의 근거' 장)**`.
- 후속 후보 중 "뺀 곡 id를 `/api/pool`에…", "가입 가수 추천에 두 번째로 고른 장르…" 줄 끝에 ` (완료)`, "서버가 정보를 채우는 동안…" 줄 끝에 ` (결정: 고치지 않음. 같은 저장 상태면 결정적이고, 바뀌는 것은 새 정보다. 회귀 테스트로 고정)`.

**`docs/2026-12-26-work-log.md`**: 4장 끝(`## 5. 실행과 확인 방법` 바로 위, 다른 트랙 절이 있으면 그 아래)에 `### B 트랙: 비아이돌 한국 노래 근거와 서버 정리 (2026-12-26)`. 한 일(표 4줄), 바꾼 공유 파일 목록, `SCHEMA_VERSION` 새 값(처음 켤 때 `catalog.db`가 다시 만들어진다, 표지는 남는다), bootstrap 다시 만든 결과 숫자, 테스트 수와 결과, smoke 결과(시나리오 5·6의 관계 선 수), 남은 한계(비슷한 가수 목록의 인기 쏠림, 참여 가수에 세션 연주자가 섞임, 첫 모음에는 참여 가수 노래가 아직 없을 수 있음), 이 문서와 다르게 한 점. 6장 "추천 한계" 줄도 한 문장 고친다: "… 가수와 태그로만 잇는다" → "… 태그, 앨범 태그, 같은 가수·참여 가수·비슷한 가수 관계로 잇는다".

---

## 11. 확인 방법

```bash
cd /Users/jiwonhan/git/tune
npx vitest run test/core test/data          # 계산
npx vitest run test/server                  # 서버
npx vitest run test/ui-                     # 화면 (10~15초)
npx tsc --noEmit
npm run build
```

**실제 서버 확인 (포트 5402, 임시 폴더, 끝나면 끈다):**

```bash
cd /Users/jiwonhan/git/tune
DATA=$(mktemp -d)
PORT=5402 DATA_DIR="$DATA" node --disable-warning=ExperimentalWarning server/index.ts > "$DATA/log.txt" 2>&1 &
echo $! > "$DATA/pid"; sleep 3
H='Content-Type: application/json'
B='{"taste":{"genres":{},"artists":{},"eras":[]},"history":["f1e1cff9-9c0e-4a18-8f1a-671e1cb1f69d"]}'   # 벚꽃 엔딩
curl -s -X POST http://127.0.0.1:5402/api/pool -H "$H" -d "$B" > "$DATA/p1.json"
sleep 15
curl -s -X POST http://127.0.0.1:5402/api/pool -H "$H" -d "$B" > "$DATA/p2.json"
node -e 'for (const f of process.argv.slice(1)) { const p = require(f); const k = {}; for (const r of p.relations ?? []) k[r.kind] = (k[r.kind] ?? 0) + 1; console.log(f.split("/").pop(), p.songs.length, "songs", p.edges.length, "lines", k, p.degraded ? "DEGRADED" : ""); }' "$DATA/p1.json" "$DATA/p2.json"
curl -s 'http://127.0.0.1:5402/api/artists?genres=kpop:2,rock:1&limit=120' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s).artists.slice(0,24);console.log("rock in first 24:",a.filter(x=>x.genres.includes("rock")).length,"kpop:",a.filter(x=>x.genres.includes("kpop")).length)})'
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:5402/api/pool -H "$H" \
  -d "$(node -e 'console.log(JSON.stringify({taste:{genres:{},artists:{},eras:[]},history:[],removed:Array.from({length:201},(_,i)=>`00000000-0000-4000-8000-${String(i).padStart(12,"0")}`)}))')"
kill "$(cat "$DATA/pid")"; rm -rf "$DATA"
```

기대:
- `npm run build`가 끝나 있어야 서버가 뜬다(`dist/`가 없으면 먼저 `npm run build`).
- p1/p2 모두 노래 수 > 0. `relations`에 `artist`가 있고, p2에는 `member`가 1개 이상(장범준의 노래). 없으면 숨기지 말고 로그(`$DATA/log.txt`의 MusicBrainz 상태)를 보고 보고한다.
- 첫 24팀에 록 6팀 이상(K-pop 2 : 록 1이면 8팀 안팎).
- 201개 `removed`는 `400`.
- 서버 로그에 id나 검색어가 없다(호스트·상태·시간만).

**`npm run smoke` (약 1분, 실제 API):** 6가지 모두 `ok`. 5번(밤편지)과 6번(NO PAIN)의 출력 줄에 `artist relations`가 1 이상. 걸린 시간은 `POOL_DEADLINE_MS + 2초` 안. 요청 간격 줄의 `smallest gap`이 각 호스트 1100ms 이상(iTunes 3100ms). 외부 서비스가 멈춰 있으면 `확인하지 못함`으로 적는다.

---

## 12. 하지 말 것

- git commit, push, branch, PR.
- 새 외부 주소 추가(MB `artist-rels` 조회 포함). 속도 제한 완화, 봇 차단 우회, User-Agent 꾸미기.
- 이름, 태어난 해, 장르, 옮긴 기록(`moves`)을 서버나 외부로 보내기. `removed`를 외부 요청에 넣기.
- 런타임 의존성 추가.
- `bootstrap.json` 손으로 고치기. `.cache/`를 지우거나 바꾸기.
- 함께 들은 데이터가 있는 두 노래 사이의 가중치 바꾸기(아이돌 노래 추천은 그대로여야 한다). 관계가 없을 때 core 결과 바꾸기.
- 노래 모음 결과를 저장하는 새 캐시 만들기(4번 결정).
- `src/ui/signup.ts`, `src/core/index.ts`, `server/cache.ts`, `server/upstream.ts`, `route()` 함수 본문, A·C·D 담당 파일 고치기.
- 공유 파일 전체 다시 쓰기, 다른 트랙이 더한 줄 지우기.
- 5173 포트 쓰기, 자기가 띄우지 않은 서버 끄기.
