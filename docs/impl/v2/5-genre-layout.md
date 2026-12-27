# 5. 한눈에 볼 때 장르별로 나뉘는 배치

작성일: 2026-12-26. 적용 순서: 1 → 2 → 3 → 4 → **5** → 6. **1번과 3번이 적용된 상태를 전제로 한다**(1번의 `engine()`을 쓴다).

## Sonnet에게

1. 이 문서와 저장소만으로 그대로 구현한다. 정해지지 않은 것은 없다. 코드는 동작을 확인한 시제품에서 그대로 옮긴 것이므로 고쳐 쓰지 않는다.
2. `찾을 글`은 그 파일에 **정확히 한 번** 나온다. 앞 단계부터 차례로 바꾼다. 못 찾으면 추측하지 말고, 같은 뜻의 자리를 찾아 가장 작게 고친 뒤 작업 로그에 적는다. 줄 번호는 쓰지 않는다.
3. **git 쓰기 금지**(commit, push, branch, PR). 사용자가 한다.
4. 개인정보를 요청, 로그, 코드에 넣지 않는다. 외부 요청은 호스트당 1.1초에 1번(iTunes 3.1초), 봇 차단은 우회하지 않는다. 새 의존성, 내려받기, 브랜드 로고 금지.
5. 확인용 서버는 포트 5403과 임시 `DATA_DIR`로 띄우고 그 pid만 끈다. 5173은 사용자의 것이다. 시험용 브라우저는 `--mute-audio`.

## 1. 요청과 완료 기준

사용자: "그래프를 보여주는 대시보드를 한 눈에 볼때 최대한 장르별로 나눠지도록 공간 조절 알고리즘을 다시 조정해줘."

- [ ] 큰 장르 12개 기준으로 같은 장르 노래가 전보다 눈에 띄게 모인다(아래 표의 값과 비슷하거나 좋다).
- [ ] 선 교차, 노래 겹침, 노래를 지나는 선, 화면 밖 노래가 0이다. 강한 선이 더 짧다.
- [ ] 누를 때 그래프가 전보다 더 많이 움직이지 않는다.
- [ ] 새 공식과 옛 공식, 데스크톱과 휴대폰 모두. 휴대폰 옛 공식의 가장자리 쏠림이 심해지지 않는다.
- [ ] `npm test`, `npx tsc --noEmit`, `npm run build` 통과.

## 2. 측정

값은 실제 노래 모음 19개(저장소의 기록 6개, 받아 온 12개, 샘플)에 들은 곡 0~20개를 넣은 장면의 평균. 새 공식 133개, 옛 공식 120개.

- **조각:** 3곡 이상인 장르마다, 영역의 연결 거리로 이은 덩어리 수의 평균(1이 최선).
- **이웃:** 가장 가까운 5곡 중 같은 장르의 비율.
- **겹침:** 색 영역 중 두 장르 이상이 겹친 넓이의 비율.
- **움직임:** 한 곡을 더 들었을 때 남은 노래가 옮겨 간 거리 / 화면 대각선.
- **강도:** 형제 중 더 강한 선이 더 짧은 비율.

| 화면, 공식 | 조각 | 이웃 | 겹침 | 움직임 | 강도 | 가장자리 30px | 시간 중앙/최대 |
|---|---|---|---|---|---|---|---|
| 904×687 새 | 4.69 → **3.32** | 55 → **72%** | 12.7 → **8.7%** | 27.8 → 24.3% | 69 → 68% | 1.9 → 1.0% | 38 → 41 / 127 → 146ms |
| 904×687 옛 | 5.02 → **3.41** | 48 → **70%** | 19.2 → **11.6%** | 16.7 → 15.4% | 63 → 62% | 4.0 → 1.7% | 39 → 43 / 806 → 392ms |
| 1544×967 새 | 6.04 → **3.62** | 56 → **72%** | 4.6 → 3.9% | 24.7 → 20.2% | 70 → 69% | 0.2 → 0.1% | 33 → 38 / 83 → 50ms |
| 1544×967 옛 | 5.91 → **3.53** | 49 → **73%** | 10.7 → **6.2%** | 13.2 → 11.9% | 66 → 63% | 0.2 → 0.2% | 37 → 38 / 201 → 88ms |
| 390×620 새 | 4.36 → **3.14** | 55 → **71%** | 18.4 → 14.9% | 26.7 → 22.2% | 65 → 64% | 5.6 → 2.6% | 37 → 42 / 46 → 238ms |
| 390×620 옛 | 4.80 → **3.32** | 48 → **69%** | 22.8 → 17.1% | 18.1 → 17.1% | 60 → 55% | 9.2 → 5.1% | 39 → 44 / 1066 → 1202ms |
| 360×667 새 | 4.31 → **3.15** | 55 → **71%** | 19.4 → 15.4% | 26.3 → 21.0% | 64 → 63% | 6.9 → 4.0% | 37 → 42 / 63 → 157ms |
| 360×667 옛 | 4.66 → **3.33** | 48 → **68%** | 24.5 → 17.7% | 19.1 → 17.6% | 58 → 56% | 10.3 → 7.2% | 41 → 46 / 2912 → 1134ms |

교차·겹침이 남은 장면: 휴대폰 옛 공식 240개 중 5개 → **0개**. 가로 화면은 전후 모두 0.

브라우저별 가장자리 비율(옛 공식 390×620, 장면 88개): Chrome 8.3 → 4.8%, Firefox 9.2 → 5.3%, WebKit 8.4 → 5.6%.

**비교한 방법** (904×687 새 공식의 조각 / 이웃 / 겹침):

| 방법 | 값 | 판단 |
|---|---|---|
| 지금 | 4.69 / 55% / 12.7% | |
| 장르 가운데로 당기기만 | 4.24 / 55% / 16.3% | 겹침이 늘어난다 |
| 가지를 장르 순서로만 | 4.13 / 62% / 11.3% | 움직임도 줄지만 약하다 |
| 순서 + 실제 장르 위치에 맞춰 매번 다시 정렬 | 4.09 / 62% / 10.8% | 옛 공식의 움직임이 16.7 → 19.5%로 늘어 탈락 |
| 순서 + 다른 장르끼리 3배로 밀기 + 당기기 | 3.23 / 76% / 6.1% | 옛 공식에서 선 강도가 58%로 떨어지고 겹침이 남는다 |
| **순서(고정) + 2배로 밀기 + 약하게 당기기** | **3.32 / 72% / 8.7%** | 고름 |

## 3. 결정과 이유

| 항목 | 결정 | 이유 |
|---|---|---|
| 가지 순서 | 고정된 장르 원 `GENRE_CIRCLE` | 자주 이어지는 장르끼리 이웃하게 실제 선의 수로 정했다. 고정이라 누를 때 돌지 않는다 |
| 안쪽 가지 | 부모와 다른 장르의 가지를 그 장르가 있는 쪽 끝에 둔다 | 이웃 부채꼴의 같은 장르와 만난다 |
| 미는 힘 | 다른 장르 ×2, 같은 장르 ×0.7 | 경계에 틈이 생기고 안은 촘촘해진다 |
| 당기는 힘 | 장르 가운데로 0.05 | 조각이 줄어든다. 더 세면 겹침이 늘어난다 |
| 보장 | 시도 1·2는 전부, 3·4는 절반, 5부터 0 | 교차 없는 배치가 장르보다 먼저다 |
| 휴대폰 | 벽이 0.7칸부터 밀고, 9번까지 시도하고, 일찍 포기하지 않는다 | 잎이 70개인 노래가 두 번 실패하면 겹친 채 끝나던 것을 고친다. 가장자리 쏠림도 준다 |
| 영역 버튼 | 꺼도 배치는 같다 | 버튼으로 노래가 움직이면 안 된다 |
| 장르를 주지 않으면 | 가로 화면은 예전과 똑같은 배치 | 가입 화면의 예시 그림이 이 함수를 쓴다 |

## 4. 지금 있는 것과 공유 파일

- `src/ui/layout.ts`: `layoutTree` → `readTree`(나무), `fan`(부채꼴 시작), `relax`(힘), `clear`(겹침 풀기).
- `src/ui/select.ts`: `buildScene` → `arrange`. `src/core/groups.ts`: `mainGenres`(노래의 주 장르).
- **다른 지시서와 겹치는 곳:** `src/ui/app.ts`의 `render()` 안 `lastScene = buildScene(shown()!, basis(), size);` 한 줄, import 한 줄, 그리고 1번이 만든 `const engine = …` 줄 아래. 카테고리를 고르면 그래프의 노래가 그 카테고리의 모음에서 오므로 `genresNow()`가 두 모음의 장르를 합친다.

## 5. 코드

#### 5-1. 바꾸기 `src/core/groups.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
export interface GroupPoint {
````

바꿀 글:

````ts
/**
 * The genres in a circle, those that are often linked next to each other (counted on the lines of 19 real song pools).
 * The graph lays its branches around ME in this order (ui/layout.ts), so that songs of one genre come to lie together.
 * Fixed, so that a new listen does not turn the whole graph around.
 */
export const GENRE_CIRCLE: readonly GenreId[] = [
  'alternative', 'rock', 'ballad', 'country', 'metal', 'reggae', 'jazz', 'rnb', 'hiphop', 'electronic', 'kpop', 'pop',
];

export interface GroupPoint {
````

#### 5-2. 바꾸기 `src/ui/select.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
import { ME, type Origin,
````

바꿀 글:

````ts
import type { GenreId } from '../core/genres';
import { GENRE_CIRCLE } from '../core/groups';
import { ME, type Origin,
````

#### 5-3. 바꾸기 `src/ui/select.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
export function buildScene(result: Result, history: readonly string[], view: Size): Scene {
````

바꿀 글:

````ts
/** `genres`: the main genre of every song that has one (core/groups.ts); songs of one genre are laid out together as far as the tree allows. */
export function buildScene(result: Result, history: readonly string[], view: Size, genres: ReadonlyMap<string, GenreId> = new Map()): Scene {
````

#### 5-4. 바꾸기 `src/ui/select.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
    return drawnSize(node, node.role, view);
  });
  return
````

바꿀 글:

````ts
    return drawnSize(node, node.role, view);
  }, genres);
  return
````

#### 5-5. 바꾸기 `src/ui/select.ts`

찾을 글:

````ts
function arrange(tree: Tree, view: Size, sizeOf: (id: string) => NodeBox): Map<string, Point> {
  // Branches go around ME in a fixed order, so that a new listen moves the others as little as possible.
````

바꿀 글:

````ts
function arrange(tree: Tree, view: Size, sizeOf: (id: string) => NodeBox, genres: ReadonlyMap<string, GenreId>): Map<string, Point> {
  // Branches go around ME by genre and then in a fixed order, so that a new listen moves the others as little as possible.
````

#### 5-6. 바꾸기 `src/ui/select.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  const nodes = [...tree.values()].map(({ id, parent, weight }) => ({ id, parent, weight })).sort(
````

바꿀 글:

````ts
  const kindOf = (id: string) => (genres.has(id) ? GENRE_CIRCLE.indexOf(genres.get(id)!) : undefined);
  const nodes = [...tree.values()].map(({ id, parent, weight }) => ({ id, parent, weight, kind: kindOf(id) })).sort(
````

#### 5-7. 바꾸기 `src/ui/select.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
nodes.map((n) => [n.id, n.parent, n.weight, sizeOf
````

바꿀 글:

````ts
nodes.map((n) => [n.id, n.parent, n.weight, n.kind ?? -1, sizeOf
````

#### 5-8. 바꾸기 `src/ui/layout.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  weight?: number;
}
````

바꿀 글:

````ts
  weight?: number;
  /** Place of the song's genre on the circle of genres, 0 .. KINDS - 1. Songs of one kind are laid out together as far as the tree allows. */
  kind?: number;
}
````

#### 5-9. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
const RINGS = 3;
const RING_STEP = 0.8;
````

바꿀 글:

````ts
const RINGS = 3;
const RING_STEP = 0.8;
/** In such a view the walls push back from this far away, in units of the spacing; elsewhere from half of it. */
const PORTRAIT_WALL = 0.7;

/** Number of kinds (genres) on the circle; core/groups.ts has their order. */
export const KINDS = 12;
/** Nodes of different kinds push each other apart harder, those of one kind less. */
const STRANGERS = 2;
const FAMILY = 0.7;
/** Pull of a node towards the middle of all nodes of its kind, reached after KIN_RAMP ticks. */
const KIN = 0.05;
const KIN_RAMP = 60;
/** The kinds count in full in the first attempts, half in the next ones and not at all in the others: a clean graph goes first. */
const KIN_BY_TURN = [1, 1, 0.5, 0.5];
````

#### 5-10. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
    relax(tree, x, y, box, core, portrait);
````

바꿀 글:

````ts
    relax(tree, x, y, box, core, portrait, KIN_BY_TURN[turn] ?? 0);
````

#### 5-11. 바꾸기 `src/ui/layout.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
(best.faults < 1 || (turn >= PATIENCE && best.faults > HOPELESS * tree.ids.length)))
````

바꿀 글:

````ts
(best.faults < 1 || (!portrait && turn >= PATIENCE && best.faults > HOPELESS * tree.ids.length)))
````

#### 5-12. 바꾸기 `src/ui/layout.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  for (let turn = 0; turn < TURNS &&
````

바꿀 글:

````ts
  for (let turn = 0; turn < (portrait ? PORTRAIT_TURNS : TURNS) &&
````

#### 5-13. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
const TURNS = 8;
````

바꿀 글:

````ts
const TURNS = 8;
/** On a phone songs with 70 leaves often fail from several angles and are fine from the next one: it tries longer and never gives up early. */
const PORTRAIT_TURNS = 9;
````

#### 5-14. 바꾸기 `src/ui/layout.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  stretch: Float64Array;
}
````

바꿀 글:

````ts
  stretch: Float64Array;
  /** Kind of every node, -1 when it has none. */
  kind: Int32Array;
}
````

#### 5-15. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
  return { ids, parent: Int32Array.from(parent), loose: Uint8Array.from(loose), children, size, stretch };
}
````

바꿀 글:

````ts
  const kind = Int32Array.from(ids, (id) => known.get(id)!.kind ?? -1);
  orderByKind(parent, children, kind);
  return { ids, parent: Int32Array.from(parent), loose: Uint8Array.from(loose), children, size, stretch, kind };
}

/**
 * Puts the branches in the order of the circle of kinds: around the root as they come on the circle, and further out so that a
 * branch of another kind lies on the side where that kind is. Branches of one kind keep the order of the input.
 */
function orderByKind(parent: readonly number[], children: readonly number[][], kind: Int32Array): void {
  // What a branch mostly consists of; a tie goes to its first node's own kind, then to the first on the circle.
  const counts = children.map(() => new Uint16Array(KINDS));
  const main = new Int32Array(kind);
  for (let i = children.length - 1; i >= 0; i--) {
    const own = counts[i]!;
    if (kind[i]! >= 0) own[kind[i]!]!++;
    own.forEach((count, k) => { if (count > 0 && (main[i]! < 0 || count > own[main[i]!]!)) main[i] = k; });
    if (i > 0) own.forEach((count, k) => { counts[parent[i]!]![k]! += count; });
  }
  children.forEach((own, i) => {
    const place = (c: number) => {
      if (main[c]! < 0) return 0;
      return i === 0 || main[i]! < 0 ? main[c]! : ((main[c]! - main[i]! + KINDS + KINDS / 2) % KINDS) - KINDS / 2;
    };
    own.sort((a, b) => place(a) - place(b) || a - b);
  });
}
````

#### 5-16. 바꾸기 `src/ui/layout.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
/** Moves the nodes in place, around 0,0 and inside the box. `core` is the radius of the root: its lines start at its edge. */
function relax({ ids, parent, loose, size, children, stretch: full }: Tree, x: Float64Array, y: Float64Array, box: { w: number; h: number }, core: number, rings: boolean): void {
````

바꿀 글:

````ts
/**
 * Moves the nodes in place, around 0,0 and inside the box. `core` is the radius of the root: its lines start at its edge.
 * `kin` 0..1: how much the kinds of the nodes count.
 */
function relax({ ids, parent, loose, size, children, stretch: full, kind }: Tree, x: Float64Array, y: Float64Array, box: { w: number; h: number }, core: number, portrait: boolean, kin: number): void {
````

#### 5-17. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
  if (rings) {
````

바꿀 글:

````ts
  if (portrait) {
````

#### 5-18. 바꾸기 `src/ui/layout.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  const guard = new Guard(parent, box);

  for (let tick
````

바꿀 글:

````ts
  const guard = new Guard(parent, box);
  const wall = gap * (portrait ? PORTRAIT_WALL : 0.5);
  const strangers = 1 + (STRANGERS - 1) * kin;
  const family = 1 + (FAMILY - 1) * kin;
  const middleX = new Float64Array(KINDS);
  const middleY = new Float64Array(KINDS);
  const members = new Float64Array(KINDS);
  for (const k of kind) if (k >= 0) members[k]!++;

  for (let tick
````

#### 5-19. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
        let push = CHARGE * weight[i]! * weight[j]! * gap * gap * (1 / d2 - 1 / reach2);
````

바꿀 글:

````ts
        let push = CHARGE * weight[i]! * weight[j]! * gap * gap * (1 / d2 - 1 / reach2);
        if (kind[i]! >= 0 && kind[j]! >= 0) push *= kind[i] === kind[j] ? family : strangers;
````

#### 5-20. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
    fx[0]! -= x[0]! * CENTRE;
````

바꿀 글:

````ts
    const pull = KIN * kin * Math.min(1, tick / KIN_RAMP);
    if (pull > 0) {
      middleX.fill(0);
      middleY.fill(0);
      for (let i = 1; i < n; i++) {
        const k = kind[i]!;
        if (k >= 0) { middleX[k]! += x[i]! / members[k]!; middleY[k]! += y[i]! / members[k]!; }
      }
      for (let i = 1; i < n; i++) {
        const k = kind[i]!;
        if (k >= 0) { fx[i]! += (middleX[k]! - x[i]!) * pull; fy[i]! += (middleY[k]! - y[i]!) * pull; }
      }
    }
    fx[0]! -= x[0]! * CENTRE;
````

#### 5-21. 바꾸기 `src/ui/layout.ts`

찾을 글:

````ts
      if (wx < gap / 2) fx[i]! -= Math.sign(x[i]!) * WALL * (gap / 2 - wx);
      if (wy < gap / 2) fy[i]! -= Math.sign(y[i]!) * WALL * (gap / 2 - wy);
````

바꿀 글:

````ts
      if (wx < wall) fx[i]! -= Math.sign(x[i]!) * WALL * (wall - wx);
      if (wy < wall) fy[i]! -= Math.sign(y[i]!) * WALL * (wall - wy);
````

#### 5-22. 바꾸기 `src/ui/app.ts`

찾을 글:

````ts
    lastScene = buildScene(shown()!, basis(), size);
````

바꿀 글:

````ts
    // Songs of one genre lie together as far as the lines allow, whether or not the genre areas are switched on.
    lastScene = buildScene(shown()!, basis(), size, genresNow());
````

#### 5-23. 바꾸기 `src/ui/app.ts`

찾을 글:

````ts
  const engine = (): Recommender | null => (category && views.get(category)) || recommender;
````

바꿀 글:

````ts
  const engine = (): Recommender | null => (category && views.get(category)) || recommender;
  /** The main genre of every song that can be drawn: those of the pool and those of the pool of the chosen category. */
  const genresNow = () => new Map([recommender, engine()].flatMap((from) => (from ? [...mainGenres(from.songs)] : [])));
````

#### 5-24. 바꾸기 `src/ui/app.ts`

찾을 글:

````ts
import { createLogo } from './logo';
````

바꿀 글:

````ts
import { mainGenres } from '../core/groups';
import { createLogo } from './logo';
````

## 6. 테스트

바뀌는 기존 테스트는 없다. 시제품(1~4번 위에 적용) 결과: 1309개 통과.

#### 5-25. 새 파일 `test/ui-genre-layout.test.ts` (전체)

````ts
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PoolResponse } from '../src/api/types';
import { createRecommender, DEFAULT_SETTINGS, GENRES, genreGroups, linkDistance, mainGenres, ME } from '../src/core';
import type { GenreId, Result, Song, Taste } from '../src/core';
import { GENRE_CIRCLE } from '../src/core/groups';
import { KINDS, layoutTree, type LayoutNode, type Point, type Size } from '../src/ui/layout';
import { buildScene, drawnSize, type Scene } from '../src/ui/select';

/**
 * Songs of one genre lie together as far as the tree allows. Measured on the recorded pools, with the genres (as the app draws them)
 * and without (the arrangement of before), new and old formula, on a desktop and on a phone.
 */
const VIEWS: Size[] = [{ width: 904, height: 687 }, { width: 390, height: 620 }];

interface Scenario { request: { taste: Taste; history: string[] }; response: PoolResponse }
const dir = new URL('./fixtures/api/pools/', import.meta.url);
const scenarios: Scenario[] = readdirSync(dir).filter((f) => /^scenario-\d+\.json$/.test(f)).sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
interface Case { label: string; pool: number; step: number; history: string[]; result: Result; songs: Map<string, Song>; genres: Map<string, GenreId> }
const cases: Case[] = scenarios.flatMap(({ request, response }, pool) => {
  const recommender = createRecommender({ nodes: response.songs, edges: response.edges, listenCounts: response.listenCounts });
  const genres = mainGenres(recommender.songs);
  const own = response.songs.map((s) => s.id);
  const picks = Array.from({ length: 4 }, (_, i) => own[(7 + i * (Math.floor(own.length / 4) + 3)) % own.length]!);
  return [1, 2, 3, 4].flatMap((step) => {
    const history = picks.slice(0, step);
    return [
      { label: `${pool + 1}.${step} new`, result: recommender.recommend(request.taste, history, DEFAULT_SETTINGS) },
      { label: `${pool + 1}.${step} old`, result: recommender.recommendOld(history) },
    ].map((c) => ({ ...c, pool, step, history, songs: recommender.songs, genres }));
  }).filter((c) => c.result.tree.size > 12);
});

/** Pieces per genre, share of the 5 nearest songs that have the same genre, and share of the coloured area where two genres overlap. */
function separation({ nodes }: Scene, genres: ReadonlyMap<string, GenreId>, view: Size) {
  const points = nodes.filter((n) => n.id !== ME).map((n) => ({ id: n.id, x: n.x, y: n.y, genre: genres.get(n.id) ?? null }));
  const known = points.filter((p) => p.genre);
  const link = linkDistance(view, points.length);
  const seen = new Set<string>();
  const pieces = new Map<string, number>();
  for (const start of known) {
    if (seen.has(start.id)) continue;
    seen.add(start.id);
    const todo = [start];
    for (const a of todo) {
      for (const b of known) {
        if (seen.has(b.id) || b.genre !== a.genre || Math.hypot(a.x - b.x, a.y - b.y) > link) continue;
        seen.add(b.id);
        todo.push(b);
      }
    }
    pieces.set(start.genre!, (pieces.get(start.genre!) ?? 0) + 1);
  }
  const common = [...pieces].filter(([genre]) => known.filter((p) => p.genre === genre).length >= 3);
  const near = known.map((a) => {
    const five = known.filter((b) => b !== a).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y)).slice(0, 5);
    return five.filter((b) => b.genre === a.genre).length / five.length;
  });
  const areas = genreGroups(points, view);
  let any = 0;
  let two = 0;
  for (let x = 5; x < view.width; x += 10) {
    for (let y = 5; y < view.height; y += 10) {
      const here = new Set(areas.filter((g) => g.circles.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 <= c.r ** 2)).map((g) => g.genre));
      if (here.size) any++;
      if (here.size > 1) two++;
    }
  }
  return {
    genres: common.length, pieces: common.reduce((s, [, n]) => s + n, 0) / Math.max(1, common.length),
    near: near.reduce((s, x) => s + x, 0) / Math.max(1, near.length), overlap: any ? two / any : 0,
  };
}

function faults({ nodes }: Scene, view: Size): number {
  const by = new Map(nodes.map((n) => [n.id, n]));
  const width = new Map(nodes.map((n) => [n.id, drawnSize(n, n.role, view).width]));
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const lines = nodes.filter((n) => n.parent !== null).map((n) => [by.get(n.parent!)!, n] as const);
  let count = nodes.filter((n) => n.x < 24 - 1e-6 || n.y < 24 - 1e-6 || n.x > view.width - 24 + 1e-6 || n.y > view.height - 24 + 1e-6).length;
  lines.forEach(([a, b], i) => {
    for (const [c, d] of lines.slice(i + 1)) if (a !== c && a !== d && b !== c && b !== d && side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) count++;
    for (const n of nodes) {
      if (n === a || n === b) continue;
      const t = Math.min(1, Math.max(0, ((n.x - a.x) * (b.x - a.x) + (n.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1)));
      // The songs are circles.
      if (Math.hypot(n.x - a.x - t * (b.x - a.x), n.y - a.y - t * (b.y - a.y)) < width.get(n.id)! / 2) count++;
    }
  });
  nodes.forEach((a, i) => {
    for (const b of nodes.slice(i + 1)) if (Math.hypot(a.x - b.x, a.y - b.y) < (width.get(a.id)! + width.get(b.id)!) / 2 - 1e-6) count++;
  });
  return count;
}

const mean = (list: number[]) => list.reduce((s, x) => s + x, 0) / Math.max(1, list.length);

describe('the circle of genres', () => {
  it('has every genre once', () => {
    expect(GENRE_CIRCLE).toHaveLength(KINDS);
    expect([...GENRE_CIRCLE].sort()).toEqual(GENRES.map((g) => g.id).sort());
  });
});

describe('branches by kind', () => {
  const VIEW = VIEWS[0]!;
  /** 12 branches around the root with 4 leaves each; their kinds alternate between two. */
  const nodes: LayoutNode[] = [{ id: 'me', parent: null }, ...Array.from({ length: 12 }, (_, i) => `b${String(i).padStart(2, '0')}`).flatMap((id, i) => [
    { id, parent: 'me', kind: i % 2 ? 1 : 7 }, ...[0, 1, 2, 3].map((j) => ({ id: `${id}.${j}`, parent: id, kind: i % 2 ? 1 : 7 })),
  ])];
  /** How often the kind changes on a walk around the root. */
  const changes = (at: ReadonlyMap<string, Point>) => {
    const me = at.get('me')!;
    const around = nodes.filter((n) => n.parent === 'me').sort((a, b) => Math.atan2(at.get(a.id)!.y - me.y, at.get(a.id)!.x - me.x) - Math.atan2(at.get(b.id)!.y - me.y, at.get(b.id)!.x - me.x));
    return around.filter((n, i) => n.kind !== around.at(i - 1)!.kind).length;
  };

  it('puts branches of one kind next to each other', () => {
    expect(changes(layoutTree(nodes, 'me', VIEW))).toBe(2);
    expect(changes(layoutTree(nodes.map(({ id, parent }) => ({ id, parent })), 'me', VIEW))).toBeGreaterThan(6);
  });

  it('gives the same result for the same input', () => {
    expect(layoutTree(nodes, 'me', VIEW)).toEqual(layoutTree(nodes, 'me', VIEW));
  });
});

describe('the recorded pools', () => {
  const rows = VIEWS.flatMap((view) => cases.map((item) => {
    const after = buildScene(item.result, item.history, view, item.genres);
    const before = buildScene(item.result, item.history, view);
    return { ...item, view, before, after, was: separation(before, item.genres, view), is: separation(after, item.genres, view) };
  }));
  const mixed = rows.filter((r) => r.is.genres >= 2);

  it('keeps the guarantees: no crossings, no line behind a song, no overlaps, nothing outside', () => {
    expect(rows.filter((r) => faults(r.after, r.view)).map((r) => `${r.label} @${r.view.width}`)).toEqual([]);
  });

  it.each([['new', 904], ['old', 904], ['new', 390], ['old', 390]])('separates the genres better than before (%s formula, %i px wide)', (formula, width) => {
    const mine = mixed.filter((r) => r.label.endsWith(formula) && r.view.width === width);
    expect(mine.length).toBeGreaterThan(10);
    const of = (when: 'was' | 'is', key: 'pieces' | 'near' | 'overlap') => mean(mine.map((r) => r[when][key]));
    expect(of('is', 'near')).toBeGreaterThan(of('was', 'near') + 0.05);
    expect(of('is', 'pieces')).toBeLessThan(of('was', 'pieces') * 0.9);
    expect(of('is', 'overlap')).toBeLessThan(of('was', 'overlap'));
  });

  it('does not make the graph jump more than before when a song is pressed', () => {
    const jump = (key: 'before' | 'after') => mean(rows.flatMap((a) => rows
      .filter((b) => b.view === a.view && b.pool === a.pool && b.step === a.step + 1 && b.label.slice(-3) === a.label.slice(-3))
      .map((b) => {
        const at = new Map(b[key].nodes.map((n) => [n.id, n]));
        return mean(a[key].nodes.filter((n) => n.id !== ME && at.has(n.id)).map((n) => Math.hypot(n.x - at.get(n.id)!.x, n.y - at.get(n.id)!.y))) / Math.hypot(a.view.width, a.view.height);
      })));
    expect(jump('after')).toBeLessThan(jump('before') * 1.05);
  });

  it('still draws stronger lines shorter', () => {
    const agree = (key: 'before' | 'after') => mean(rows.map((r) => {
      const by = new Map(r[key].nodes.map((n) => [n.id, n]));
      const long = (n: { x: number; y: number; parent: string | null }) => Math.hypot(n.x - by.get(n.parent!)!.x, n.y - by.get(n.parent!)!.y);
      const kids = r[key].nodes.filter((n) => n.parent !== null);
      let good = 0;
      let all = 0;
      kids.forEach((a, i) => {
        for (const b of kids.slice(i + 1)) {
          if (a.parent !== b.parent || Math.abs(a.weight - b.weight) < 0.05) continue;
          all++;
          if ((a.weight - b.weight) * (long(a) - long(b)) < 0) good++;
        }
      });
      return all ? good / all : 1;
    }));
    expect(agree('after')).toBeGreaterThan(0.55);
    expect(agree('after')).toBeGreaterThan(agree('before') - 0.05);
  });
});
````

#### 5-26. 새 파일 `test/ui-genre-layout-app.test.ts` (전체)

````ts
// @vitest-environment jsdom
/** The app gives the genres of its pool to the layout, for both formulas, whether or not the genre areas are switched on. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PoolResponse } from '../src/api/types';
import { createRecommender, mainGenres } from '../src/core';
import type { Dataset } from '../src/core/types';
import * as select from '../src/ui/select';
import data from './fixtures/songs.json';
import { byText, fakeApi, startSignedUp } from './ui-stub';

vi.mock('../src/ui/select', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/ui/select')>();
  return { ...real, buildScene: vi.fn(real.buildScene) };
});

const dataset = data as unknown as Dataset;
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('passes the main genres of the pool', async () => {
  const api = fakeApi();
  api.handlers.pool = (): PoolResponse => ({ songs: dataset.nodes, edges: dataset.edges, listenCounts: {}, missing: [], pendingArtists: [], degraded: false });
  await startSignedUp([dataset.nodes[3]!.id], true, api);
  const genres = mainGenres(createRecommender(dataset).songs);
  expect(genres.size).toBeGreaterThan(50);
  expect(vi.mocked(select.buildScene).mock.lastCall![3]).toEqual(genres);
  byText('장르 영역').click();
  byText('옛 공식과 비교').click();
  byText('옛 공식').click();
  expect(vi.mocked(select.buildScene).mock.lastCall![3]).toEqual(genres);
});
````

## 7. 문서

#### 5-27. 바꾸기 `docs/user-guide.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
노래 위치는 바뀌지 않고, 영역은 누르기와 키보드를 막지 않습니다.
````

바꿀 글:

````md
버튼을 켜고 꺼도 노래 위치는 바뀌지 않고, 영역은 누르기와 키보드를 막지 않습니다. 그래프는 같은 장르의 가지를 나란히 놓아 장르끼리 모이게 합니다. 다만 노래는 가장 강하게 이어진 노래 곁에 놓이므로, 다른 장르 노래와 이어진 곡은 그 장르 안에 섞여 보일 수 있습니다.
````

#### 5-28. 바꾸기 `docs/2026-12-26-live-catalog-design.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- **휴대폰 배치 (구현 메모):**
````

바꿀 글:

````md
- **장르별 배치 (구현 메모):** `buildScene(…, genres)`가 노래의 주 장르를 `layoutTree`의 `kind`(`GENRE_CIRCLE` 안의 자리)로 넘긴다. ① 가지를 고정된 장르 원의 순서로 놓고, 안쪽 가지는 그 장르가 있는 쪽에 둔다(`orderByKind`). ② 다른 장르끼리는 2배로 밀고 같은 장르끼리는 0.7배로 민다. ③ 같은 장르의 가운데로 약하게(0.05) 당긴다. 교차나 겹침이 남으면 세 번째 시도부터 ②③을 절반, 다섯 번째부터 0으로 낮춘다. 보장이 먼저다. 세로 화면은 벽이 0.7칸부터 밀고 9번까지 시도한다. 장르를 주지 않으면 가로 화면의 배치는 예전과 같다. 측정: `test/ui-genre-layout.test.ts`.
- **휴대폰 배치 (구현 메모):**
````

#### 5-29. 바꾸기 `docs/backlog.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- **딥러닝 기반 취향 알고리즘** (2026-12-26 요청
````

바꿀 글:

````md
- **장르별로 나뉘는 배치** (2026-12-26 요청, **완료**: 지시서 `docs/impl/v2/5-genre-layout.md`). 한눈에 볼 때 장르끼리 모이도록 가지 순서와 미는 힘을 장르에 맞췄다. 나무 구조라서 다른 장르 노래와 이어진 곡은 섞여 남는다.
- **딥러닝 기반 취향 알고리즘** (2026-12-26 요청
````

#### 5-30. 바꾸기 `docs/backlog.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- **휴대폰 390px 옛 공식 그래프의 가장자리 쏠림이 WebKit에서 더 심함**
````

바꿀 글:

````md
- (줄어듦, 2026-12-26 장르별 배치) **휴대폰 390px 옛 공식 그래프의 가장자리 쏠림이 WebKit에서 더 심함**
````

#### 5-31. 바꾸기 `README.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
| 장르 영역 | 같은 장르 노래가 모인 곳을
````

바꿀 글:

````md
| 장르 영역 | 같은 장르의 가지를 나란히 놓고, 같은 장르 노래가 모인 곳을
````

#### 5-32. 맨 끝에 덧붙이기 `docs/2026-12-26-work-log.md`

앞에 빈 줄, `---`, 빈 줄을 하나씩 둔다.

````md
## 장르별로 나뉘는 배치 (2026-12-26)

- **바꾼 것:** `src/ui/layout.ts`(`kind`, `orderByKind`, 장르별 미는 힘과 당기는 힘), `src/ui/select.ts`, `src/core/groups.ts`(`GENRE_CIRCLE`), `src/ui/app.ts`(장르 넘기기).
- **측정 (실제 노래 모음 19개, 장면 253개, 904×687, 새 공식 / 옛 공식):** 장르당 조각 4.69 → 3.32 / 5.02 → 3.41, 가까운 5곡 중 같은 장르 55 → 72% / 48 → 70%, 영역 겹침 12.7 → 8.7% / 19.2 → 11.6%, 누를 때 움직임(대각선 대비) 27.8 → 24.3% / 16.7 → 15.4%.
- **한계:** 노래끼리 잇는 선의 32%(옛 공식 40%)가 서로 다른 장르를 잇는다. 이런 곡은 부모 곁에 남는다.
- **테스트:** 새 `test/ui-genre-layout.test.ts`, `test/ui-genre-layout-app.test.ts`. 기존 배치 테스트는 그대로 통과.
````

## 8. 확인

```bash
npx tsc --noEmit && npm test && npm run build
DATA_DIR=$(mktemp -d) PORT=5403 npm start
```

K-pop, 록, 재즈, 힙합을 골라 가입하고 `전체 보기`를 누른다. 장르마다 색 영역이 대체로 한 덩어리로 모이고, 나를 가운데로 다른 방향에 놓인다. 회색 노래를 누른 뒤와 `옛 공식`, 폭 390px에서도 본다. 시제품은 Chrome과 WebKit(1280×800, 390×844)에서 콘솔 오류 0.

## 9. 하지 말 것

추천 계산과 나무(`growTree`)를 바꾸지 않는다. `GENRE_CIRCLE`을 노래 모음에 따라 바꾸지 않는다. `Guard`와 `clear`를 고치지 않는다.

## 10. 알려진 한계

- **나무 구조가 한계다.** 노래 사이 선의 32%(옛 공식 40%)가 다른 장르를 잇는다. 그런 곡은 부모 곁에 남으므로 장르마다 한 덩어리가 되지는 않는다(평균 3.3조각, 대부분의 곡은 가장 큰 덩어리에 73%).
- 옛 공식은 한 노래에 잎이 60~77개 매달려 장르가 부채꼴로만 나뉜다. 휴대폰에서 배치에 최대 1.2초쯤 걸리는 장면이 있다(전에는 2.9초).
- 휴대폰 옛 공식에서 선 강도의 표현이 60 → 55%로 약해진다.
