# A 트랙: 화면 다듬기 — 구현 명세

작성: 2026-12-26 · 구현: Claude Sonnet (4개 트랙 중 A) · 이 파일만 읽고 바로 구현한다.

---

## 0. Sonnet에게 (반드시 지킬 것)

1. **git은 쓰지 않는다.** 커밋, 푸시, 브랜치, PR 모두 사용자가 한다. `git status`, `git diff`도 되도록 쓰지 않는다.
2. **개인정보를 넣지 않는다.** 이름, 이메일, 태어난 해를 요청, 로그, 코드, 테스트에 넣지 않는다. 테스트용 이름은 `테스트`처럼 의미 없는 값만 쓴다.
3. **외부 요청 간격을 지킨다.** 호스트당 1.1초, iTunes 3.1초. 줄이거나 우회하지 않는다. "Verifying your browser" 같은 봇 차단은 절대 우회하지 않는다.
4. **Apple이나 다른 브랜드의 로고, 아이콘, 그림을 쓰지 않는다.** 아이콘은 이 문서의 SVG 경로만 쓴다.
5. **명령은 1분 안쪽으로.** 오래 걸리면 나눠서 돌린다. **직접 띄운 서버만, pid로 직접 끈다.** 개발 서버 기본 포트 5173은 쓰지 않는다(이 트랙은 5181).
6. **기존 테스트는 모두 통과해야 하고, 새 동작에는 테스트를 더한다.** 런타임 의존성을 추가하지 않는다.
7. **다른 에이전트 3개가 같은 폴더를 동시에 고친다.** 공유 파일은 아래 "파일 담당"에 적은 곳만, 최소로 고친다. **고치기 직전에 그 파일을 다시 읽는다.** 다른 트랙 파일이 깨져 테스트가 실패하면 고치지 말고 한 번 다시 돌려 보고, 그래도 실패하면 보고만 한다.
8. **다운로드는 사용자에게 먼저 묻는다**(Firefox/WebKit 브라우저, npm 패키지 등). 묻지 않고 받지 않는다.
9. 사용자에게는 짧고 쉬운 한국어로, 표나 짧은 목록으로 보고한다. 확인하지 못한 것은 확인하지 못했다고 쓴다.
10. 코드 스타일: 기존 코드처럼 영어 주석(짧게), 화면 문구는 한국어. `tsconfig`가 쓰지 않는 변수를 오류로 본다(TS6133).

**순서:** 1단계(#1 배치) → 2단계(#7 재생 바 + 알림 겹침) → 3단계(돋보기 조준) → 문서 → 확인. **4단계(다른 환경 확인)는 사용자가 4개 트랙을 모두 합친 뒤 따로 시킬 때만 한다.**

---

## 1. 범위와 완료 기준

| # | 항목 | 완료 기준 |
|---|---|---|
| 1 | 백로그 1: 옛 공식 휴대폰 배치 | 새 테스트 `test/ui-layout-phone.test.ts` 통과(지금 코드에서는 실패함). 기존 배치 테스트 그대로 통과. 가로가 긴 화면의 배치는 바이트 단위로 그대로 |
| 2 | 백로그 7: 하단 재생 바 연동 | ▶ 하나를 누르면 재생 바에 제목·가수·표지·진행이 나옴. 재생 바의 ▶/■, 이전, 다음이 동작. 미리듣기 버튼과 같은 상태. 테스트 통과 |
| 3a | 휴대폰에서 맨 아래일 때 되돌리기 알림이 재생 바와 겹침 | 899px 이하에서 재생 바가 화면에 보이면 알림이 그 위로 올라감. 테스트 통과 |
| 3b | 빠르게 휙 움직이면 작은 노드 조준이 어려움 | 마우스가 느려지면 돋보기와 화면이 멈춤. 새 테스트 통과, 기존 돋보기 테스트 통과 |
| 4 | 백로그 3: 다른 환경 확인 (**합친 뒤 마지막**) | 자동 확인 결과와 사용자 수동 확인표가 `docs/env-check.md`에 있음 |
| - | 문서 | 사용 설명서, 백로그, 작업 로그, 설계 문서, README 갱신 |
| - | 확인 | `npx tsc --noEmit`, 테스트 전체, `npm run build` 통과. 실제 Chrome으로 5181 포트에서 확인 후 서버 종료 |

체크리스트:

- [ ] 1단계 코드 + 테스트
- [ ] 2단계 코드 + 테스트
- [ ] 3단계 코드 + 테스트
- [ ] 문서 5개 갱신
- [ ] tsc, 테스트, 빌드
- [ ] 실제 Chrome 확인(5181), 서버 종료
- [ ] (나중에, 지시가 있을 때) 4단계

---

## 2. 파일 담당

### 2.1 A가 맡는 파일 (마음대로 고쳐도 됨)

| 파일 | 할 일 |
|---|---|
| `src/ui/layout.ts` | 1단계 |
| `src/ui/playbar.ts` | 2단계(거의 새로 씀) |
| `src/ui/playbar.css` | 2단계, 3a |
| `src/ui/preview.ts` | 2단계(알림 함수 추가) |
| `test/ui-layout-phone.test.ts` | 새 파일(1단계) |
| `test/ui-playbar.test.ts` | 새로 씀(2단계, 3a) |
| `test/ui-preview.test.ts` | 테스트 추가(2단계) |
| `test/ui-lens.test.ts` | 테스트 1개 추가(3b) |
| `docs/env-check.md` | 새 파일(4단계에서만) |

### 2.2 같이 쓰는 파일 (적힌 곳만, 최소로, 고치기 직전에 다시 읽기)

| 파일 | 다른 트랙 | A가 고칠 곳 (그 밖은 건드리지 않음) |
|---|---|---|
| `src/ui/tree.ts` | C가 배경층(장르 원)을 더함 | ① 상수 `LENS_FADE_MS` 줄 바로 아래 상수 3개 ② `let held = false;` 아래 상태 변수 2개 ③ `canvas.addEventListener('pointermove', …)` 안의 렌즈 판단 부분 ④ `canvas.addEventListener('pointerleave', …)` 안 2줄 ⑤ `step()` 안의 `const hold = …` 한 줄. **`createTree`의 레이어, `project()`, `place()`, `arrange()`, `update()`는 건드리지 않는다** |
| `src/ui/app.ts` | C(리캡), D(연동)도 고침 | import 3줄, `createPanel({` 앞 변수 2개, `createPanel` 옵션 2줄, 재생 바 만드는 2줄 교체, `render()` 안 1줄, `forget()` 안 1줄, 새 함수 3개(`// ---- The play bar` 구역) |
| `src/ui/panel.ts` | B(추천 근거)가 점수 내역을 고칠 수 있음 | import 1곳, `PanelOptions`에 2줄, `createPreviewPlayer(` 호출 1줄, 반환 객체에 1줄 |
| `docs/user-guide.md` | 모두 | `**돋보기.**` 줄, `**좁은 화면**` 절, `## 미리듣기`의 마지막 줄만 |
| `docs/backlog.md` | 모두 | 1번·3번·7번 줄, 후속 후보 2줄, `## 7.` 절만 |
| `docs/2026-12-26-work-log.md` | 모두 | 6장 "화면 한계" 첫 문장, 그리고 `## 5. 실행과 확인 방법` 바로 앞에 새 소절 하나 |
| `docs/2026-12-26-live-catalog-design.md` | B가 고칠 수 있음 | 7.6의 `**처음 화면과 마우스 (구현 메모):**` 줄 끝, 13장의 `- **화면 (`src/ui/preview.ts`…` 줄 아래 한 줄 |
| `README.md` | 모두 | 주요 기능 표의 `미리듣기` 행만 |

### 2.3 건드리지 않는 파일

`server/*`(B, D), `src/core/*`(B, C), `src/ui/select.ts`, `labels.ts`, `lens.ts`, `carousel.*`, `connect.*`(D), `recap`/`groups` 파일(C), `src/ui/style.css`(A는 고칠 필요 없음), `test/ui-layout.test.ts`, `test/ui-layout-pools.test.ts`.

---

## 3. 1단계 — 옛 공식 휴대폰 배치 (백로그 1)

### 3.1 원인 (코드와 측정으로 확인함)

1. **옛 공식의 나무에는 "별"이 있다.** `src/core/old.ts:15~18`은 함께 들은 원점수(`rawScores`)로 가장 강한 길을 고른다. 인기곡 하나가 대부분 곡의 가장 강한 이웃이 되어, 한 노래에 잎(자식 없는 곡)이 30~68개 매달린다. 기록된 노래 모음 6개에서 한 노래의 최대 자식 수: 옛 공식 68, 새 공식 49.
2. **좁은 화면에서는 그 잎들이 서로 밀어 좌우 가장자리에 줄지어 쌓인다.** `src/ui/layout.ts`의 `relax()`(211행~)는 노드끼리 밀어내고(`CHARGE`, 238행), 잎의 선 길이는 짧다(`length`, 222행). 잎 60개는 짧은 선 길이 안에 들어갈 수 없어 바깥으로 밀리고, 벽(`WALL`, 297~298행)에 막혀 세로 한 줄로 쌓인다.
3. **좁은 화면을 더 좁게 계산한다.** `layoutTree()`(99행)는 상자 너비에 `FLAT = 0.72`(20행)를 곱한다. 노드가 납작한 카드였던 때의 값이다. 지금은 모든 노드가 원(`select.ts`의 `drawnSize`, 너비 = 높이)이라 이 값은 남은 흔적이다. 390px 화면에서 계산상 너비가 342px이 아니라 246px이 되어, 세로로 긴 상자가 더 길쭉해진다.
4. 결과(측정, 390×620, 기록된 모음 + 샘플): 옛 공식 장면 45개 중 14개에서 노드의 15% 넘게가 가장자리 30px 안에 몰렸다(새 공식 1개). 휴대폰 첫 화면(75%)에서 추천 곡이 화면 밖인 비율 옛 20% / 새 14%, 제목이 빠진 추천 곡 22% / 15%.

> 같이 본 것(원인 아님): 화면 높이를 늘려도(620→920) 쌓임은 그대로였다(좁은 것은 너비). "나"를 가운데로 당기는 힘을 나무 중심으로 옮기면 오히려 나빠졌다. 잎끼리 미는 힘을 줄이면 겹침/관통이 생겨 보장이 깨졌다.

### 3.2 고치는 방법 (작업 복사본에서 전부 확인함)

**세로가 가로보다 길거나 같은 화면(휴대폰)에서만** 두 가지를 바꾼다. 가로가 긴 화면은 지금과 똑같다.

- (a) 너비 보정 `FLAT`을 1로(원이므로 가로 거리도 그대로 센다).
- (b) 잎이 `SIBLINGS`(16)개보다 많은 노래는 잎을 **세 겹의 고리**로 놓는다: 부채꼴이 형제를 차례로 놓으므로, 차례대로 선 길이를 ×1, ×1.8, ×2.6으로 돌린다. 이웃한 잎이 다른 고리에 놓여 좁은 둘레에 다 들어간다.

확인한 결과(작업 복사본, 같은 측정):

| 화면 | 공식 | 가장자리 쌓임 장면 | 첫 화면 밖 추천 곡 | 제목 빠진 추천 곡 | 가장 느린 배치 |
|---|---|---|---|---|---|
| 390×620 | 옛 | 14 → **8** | 45 → **36** (/220) | 49 → **37** | 970 → 290ms |
| 360×667 | 옛 | 12 → **5** | 40 → **33** | 49 → **37** | 557 → 300ms |
| 375×640 | 옛 | 11 → 8 | 46 → 31 | 48 → 35 | 691 → 231ms |
| 412×620 | 옛 | 14 → 8 | 42 → 33 | 44 → 39 | 1204 → 367ms |
| 390×620 | 새 | 1 → 0 | 34 → 31 (/245) | 36 → 34 | 비슷 |

- 교차, 관계없는 노드를 지나는 선, 겹침, 바깥 노드는 모든 화면에서 0 그대로. 전체 테스트 621개 통과.
- 남는 것: 옛 공식 휴대폰 장면 60개 중 13개는 여전히 가장자리 쪽이 붐빈다(예전 24개). 이것은 작업 로그에 적는다.

### 3.3 구현 단계

**파일: `src/ui/layout.ts`** (A 담당)

1. 19~20행 주석과 상수를 바꾼다.

   지금:
   ```ts
   /** Nodes are wide and flat, so a horizontal distance counts for less than a vertical one. */
   const FLAT = 0.72;
   ```
   바꿀 것:
   ```ts
   /**
    * On a view wider than high a horizontal distance counts for less than a vertical one: the look was tuned so, when nodes
    * were flat cards. Nodes are circles now, and on a narrow view (a phone) every px of width counts in full.
    */
   const FLAT = 0.72;
   ```

2. `const ROOMY = 50;`(82행) 바로 아래에 상수 2개를 더한다.
   ```ts
   /**
    * In a view at least as high as it is wide (a phone), a song with more than SIBLINGS leaves lays them on this many rings,
    * one after the other around it, each ring RING_STEP times the usual length further out. Otherwise they push each other to the edges.
    */
   const RINGS = 3;
   const RING_STEP = 0.8;
   ```

3. `layoutTree()` 안(99~115행)을 바꾼다. 정확히 아래처럼:
   ```ts
     // Every node is a circle now, so on a narrow view a horizontal distance counts in full: there is little width to spare.
     const portrait = view.height >= view.width;
     const flat = portrait ? 1 : FLAT;
     const box = { w: Math.max(1, (view.width - 2 * MARGIN) * flat), h: Math.max(1, view.height - 2 * MARGIN) };
     const sizes = tree.ids.map(sizeOf);
     const core = Math.max(sizes[0]!.width * flat, sizes[0]!.height) / 2;
   ```
   - 반복문 안: `relax(tree, x, y, box, core);` → `relax(tree, x, y, box, core, portrait);`
   - 같은 반복문의 `clear(…, sizes.map((s) => (s.width / 2) * FLAT), …)` → `* flat`
   - 반환의 `x: view.width / 2 + x[i]! / FLAT,` → `x: view.width / 2 + x[i]! / flat,`
   - **`FLAT`을 쓰는 곳은 이 네 곳뿐이다.** 모두 `flat`으로 바꾼다.

4. `relax()` 시그니처(211행)에 매개변수를 더한다.
   ```ts
   function relax({ ids, parent, loose, size, children, stretch: full }: Tree, x: Float64Array, y: Float64Array, box: { w: number; h: number }, core: number, rings: boolean): void {
   ```

5. `relax()` 안, `const length = Float64Array.from(…);`(222행) 바로 다음 줄에 넣는다.
   ```ts
     // The fan puts siblings next to each other in this order, so neighbours end up on different rings.
     if (rings) {
       for (const own of children) {
         const leaves = own.filter((c) => !loose[c] && !children[c]!.length);
         if (leaves.length > SIBLINGS) leaves.forEach((c, k) => { length[c]! *= 1 + RING_STEP * (k % RINGS); });
       }
     }
   ```

6. 그 밖의 `layout.ts`(`fan`, `clear`, `Guard`, `placeLabels` 등)는 바꾸지 않는다.

### 3.4 테스트

**새 파일: `test/ui-layout-phone.test.ts`** — 아래 내용 그대로 만든다. 지금 코드에서는 두 번째 테스트가 `expected 24 to be less than or equal to 16`으로 실패하고, 고친 뒤에는 둘 다 통과한다(작업 복사본에서 확인, 약 5초).

```ts
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { createRecommender, DEFAULT_SETTINGS } from '../src/core';
import type { Result, Taste } from '../src/core';
import type { PoolResponse } from '../src/api/types';
import type { LayoutNode, Point, Size } from '../src/ui/layout';
import { buildScene, drawnSize } from '../src/ui/select';

/**
 * Phones (backlog 1): the old formula's tree has songs with dozens of leaves. On a narrow view those leaves used to pile up
 * along the side edges. Measured on the recorded pools at two phone sizes; the guarantees of ui-layout.test.ts still hold.
 */
const PHONES: Size[] = [{ width: 360, height: 667 }, { width: 390, height: 620 }];
/** Within this many px of an edge of the view a song counts as pushed to the edge (the layout keeps 24 px free). */
const EDGE = 30;

type Box = Point & Size;
const overlap = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 - 1e-6 && Math.abs(a.y - b.y) < (a.height + b.height) / 2 - 1e-6;
function crossings(nodes: readonly LayoutNode[], at: ReadonlyMap<string, Point>): number {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const lines = nodes.filter((n) => n.parent !== null).map((n) => [at.get(n.parent!)!, at.get(n.id)!] as const);
  let count = 0;
  lines.forEach(([a, b], i) => {
    for (const [c, d] of lines.slice(i + 1)) if (a !== c && a !== d && b !== c && b !== d && side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) count++;
  });
  return count;
}
function hits(p: Point, q: Point, { x, y, width, height }: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [start, way, centre, half] of [[p.x, q.x - p.x, x, width / 2], [p.y, q.y - p.y, y, height / 2]] as const) {
    if (way === 0 && Math.abs(start - centre) >= half) return false;
    if (way === 0) continue;
    const [a, b] = [(centre - half - start) / way, (centre + half - start) / way];
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from < to;
}

interface Scenario { request: { taste: Taste; history: string[] }; response: PoolResponse }
const dir = new URL('./fixtures/api/pools/', import.meta.url);
const scenarios: Scenario[] = readdirSync(dir).filter((f) => /^scenario-\d+\.json$/.test(f)).sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
const cases: { label: string; formula: 'new' | 'old'; history: string[]; result: Result }[] = scenarios.flatMap(({ request, response }, index) => {
  const recommender = createRecommender({ nodes: response.songs, edges: response.edges, listenCounts: response.listenCounts });
  const own = response.songs.map((s) => s.id);
  const pick = (n: number) => Array.from({ length: n }, (_, i) => own[(7 + i * (Math.floor(own.length / n) + 3)) % own.length]!);
  const histories = [request.history, ...[1, 2, 3, 5, 20].map(pick)].filter((h) => h.length);
  return histories.flatMap((history, h) => [
    { label: `${index + 1}.${h} new`, formula: 'new' as const, history, result: recommender.recommend(request.taste, history, DEFAULT_SETTINGS) },
    { label: `${index + 1}.${h} old`, formula: 'old' as const, history, result: recommender.recommendOld(history) },
  ]);
});

function measure(item: (typeof cases)[number], view: Size) {
  const { nodes } = buildScene(item.result, item.history, view);
  const sizes = new Map(nodes.map((n) => [n.id, drawnSize(n, n.role, view)]));
  const at = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const boxes = nodes.map((n) => ({ ...at.get(n.id)!, ...sizes.get(n.id)! }));
  let overlaps = 0;
  boxes.forEach((a, i) => { for (const b of boxes.slice(i + 1)) if (overlap(a, b)) overlaps++; });
  let behind = 0;
  for (const n of nodes) {
    if (n.parent === null) continue;
    for (const m of nodes) {
      if (m.id === n.id || m.id === n.parent) continue;
      const { width, height } = sizes.get(m.id)!;
      if (hits(at.get(n.parent)!, at.get(n.id)!, { ...at.get(m.id)!, width: width + 2, height: height + 2 })) behind++;
    }
  }
  const outside = nodes.filter((n) => n.x < 24 - 1e-6 || n.y < 24 - 1e-6 || n.x > view.width - 24 + 1e-6 || n.y > view.height - 24 + 1e-6).length;
  const atEdge = nodes.filter((n) => n.x < EDGE || n.y < EDGE || n.x > view.width - EDGE || n.y > view.height - EDGE).length / nodes.length;
  return { size: nodes.length, faults: crossings(nodes, at) + behind + overlaps + outside, atEdge };
}

describe('layout on phones', () => {
  const rows = PHONES.flatMap((view) => cases.map((item) => ({ ...item, view, ...measure(item, view) })));

  it('keeps the guarantees: no crossings, no line behind a song, no overlaps, nothing outside', () => {
    expect(rows.filter((r) => r.faults).map((r) => `${r.label} @${r.view.width}x${r.view.height}`)).toEqual([]);
  });

  it('does not push the old formula to the edges', () => {
    const old = rows.filter((r) => r.formula === 'old' && r.size > 2);
    const piled = old.filter((r) => r.atEdge > 0.15);
    const mean = old.reduce((s, r) => s + r.atEdge, 0) / old.length;
    // Before the fix: 24 of 60 scenes piled up, 0.148 on average. After: 13, 0.109.
    expect(piled.length).toBeLessThanOrEqual(16);
    expect(mean).toBeLessThan(0.125);
  });
});
```

- 숫자 기준(16, 0.125)을 고치지 않는다. 다른 트랙(B가 `graph.ts`를 바꿈)과 합친 뒤 넘으면 숫자를 보고만 한다.
- 기존 `test/ui-layout.test.ts`, `test/ui-layout-pools.test.ts`는 그대로 통과해야 한다(390×620도 세로가 긴 화면이라 새 규칙이 적용된다. 작업 복사본에서 통과 확인).

### 3.5 문서

- `docs/user-guide.md` `**좁은 화면** (너비 900px 미만)` 절 끝에 한 줄 추가:
  `- 세로가 긴 화면(휴대폰)에서는 한 노래에 많이 매달린 곡들을 그 노래 둘레에 세 겹으로 놓아, 곡이 화면 가장자리에 몰리지 않게 합니다(특히 옛 공식). 그래도 곡이 아주 많으면 가장자리 쪽이 붐빌 수 있습니다.`
- `docs/backlog.md` 5행: 맨 앞에 `~~`로 지우지 말고 끝에 ` → **완료 (2026-12-26, A 트랙)**: 세로가 긴 화면에서 너비 보정 해제 + 잎 많은 노래의 잎을 세 겹 고리로. 가장자리 쌓임 24/60 → 13/60 장면.`을 붙인다.
- 설계 문서 7.6 `**처음 화면과 마우스 (구현 메모):**` 줄 다음에 새 줄:
  `- **휴대폰 배치 (구현 메모):** 세로 ≥ 가로인 화면에서는 `layout.ts`가 너비 보정(FLAT 0.72)을 쓰지 않고, 잎이 16개보다 많은 노래는 잎의 선 길이를 차례로 ×1, ×1.8, ×2.6으로 돌려 세 겹으로 놓는다. 가로가 긴 화면은 그대로. 측정은 `test/ui-layout-phone.test.ts`.`
- 작업 로그: 7장 참고.

---

## 4. 2단계 — 하단 재생 바 연동 (백로그 7) + 알림 겹침 (후속 3a)

### 4.1 지금 상태 (원인)

- `src/ui/playbar.ts`는 모양만 있다. 버튼 4개가 모두 `aria-disabled="true"`, `tabindex=-1`이고, `setTrack`/`setProgress`를 아무도 부르지 않는다(`src/ui/app.ts:259~260`에서 `createPlayBar().el`만 붙임).
- 미리듣기 플레이어는 `src/ui/panel.ts:71`에서 패널 안에 만들어진다(`createPreviewPlayer`). 바깥에 상태를 알리는 방법이 없다(`src/ui/preview.ts`의 `current`는 닫혀 있음).
- 알림 겹침: `src/ui/playbar.css:63~73` — 899px 이하에서 재생 바는 페이지 맨 끝의 일반 블록(`position: static`)이고, 알림(`.notices`)은 화면 아래 16px에 고정(`playbar.css:72`)이다. 맨 아래까지 내리면 둘이 같은 자리에 온다.

### 4.2 결정 (열린 점 모두)

| 열린 점 | 결정 | 까닭 |
|---|---|---|
| 재생/일시정지 | **일시정지 없음.** 가운데 버튼은 재생 중 ■(멈추기), 비었을 때 ▶ | 10초짜리이고, 목록의 미리듣기 버튼이 이미 ▶/■다. 상태를 하나로(한 번에 한 곡, 누르면 멈춤) 두어야 두 버튼이 늘 같다 |
| 비었을 때 ▶ | 지금 추천 목록(새 공식)의 **1위**를 들려준다. 이름표 `'제목' 10초 미리듣기` | 빈 재생 바에도 할 일이 있다. 사용자가 누를 때만 소리가 나므로 "저절로 재생되지 않는다"는 원칙은 그대로 |
| 이전/다음 | 지금 추천 목록(새 공식, 목록 순서 1~5위)에서 앞/뒤 곡의 미리듣기로 옮긴다. **처음과 끝에서는 돌지 않고 꺼진다**(`aria-disabled`). 아무것도 안 나올 때, 또는 지금 곡이 그 목록에 없을 때(옛 공식 곡) 둘 다 꺼짐 | 추천 조정 ⌃⌄와 같은 규칙. 목록 순서가 화면에 보이는 순서 |
| 끝난 뒤 | 다음 곡으로 넘어가지 않고 빈 상태로 | 자동 재생 없음 원칙 |
| 음량 | **음량 버튼을 없앤다.** 기기·브라우저 음량을 쓴다 | iPhone Safari는 `audio.volume`을 바꿀 수 없어 슬라이더가 동작하지 않는다. 페이드도 `volume`을 쓴다. 가짜 버튼을 남기지 않는다 |
| 실패 | 재생 바는 빈 상태로 돌아가고, 아래 줄에 `미리듣기를 불러오지 못했어요.`(또는 `미리듣기가 없어요`)를 4초 보여 준다 | 패널 아래 한 줄(기존)과 같은 문구 |
| 미리듣기 없는 서버(`api.preview` 없음) | **재생 바를 붙이지 않는다** | 아무것도 못 하는 바가 지금의 가짜 바다 |
| 스크린리더 | 곡이 나오기 시작할 때 한 번 `미리듣기 중: 제목, 가수`를 앱의 알림 영역(`announce`)으로 읽는다. 진행·끝은 읽지 않는다. 실패는 기존 `.preview-status`가 읽는다 | 두 번 읽지 않게 |
| 키보드 | 켜진 버튼은 Tab으로 간다(`tabindex` 없음). 못 쓰는 버튼은 `aria-disabled="true"`로 두고 초점은 유지(목록 ⌃⌄와 같음). 미디어 키(`mediaSession`)는 붙이지 않는다 | 작게 유지 |
| 휴대폰(600px 미만) | 진행 막대는 숨기고 이전·▶·다음은 보인다 | 이전/다음이 이제 동작하므로 |
| 들은 기록 | 재생 바는 기록, 노래 모음 요청, 추천 계산을 바꾸지 않는다 | 기존 원칙 |
| 알림 겹침(3a) | 899px 이하에서 재생 바가 화면에 보이는 만큼(+8px) 알림을 올린다(`IntersectionObserver` → CSS 변수 `--playbar-lift`) | CSS만으로는 스크롤 위치를 알 수 없다. 넓은 화면은 지금처럼 고정 96px |

### 4.3 구현 단계

#### 4.3.1 `src/ui/preview.ts` (A 담당)

1. `export type AudioLike = …;`(29행) 아래에 추가:
   ```ts
   /** What plays right now, for the play bar: the song, whether it is still loading, and how far it is (seconds). */
   export interface PreviewNow { id: string; state: 'loading' | 'playing'; seconds: number }
   ```
2. `PreviewOptions`(31~36행)에 두 줄 추가:
   ```ts
     /** Called when the preview starts, moves on (every tick) or stops (null). Same values are not repeated. */
     onChange?: (now: PreviewNow | null) => void;
     /** The short message of the status line (no preview, failed), for the play bar. */
     onMessage?: (text: string) => void;
   ```
3. 38행 시그니처: `export function createPreviewPlayer({ fetch, title, createAudio = () => new Audio(), doc = document, onChange, onMessage }: PreviewOptions) {`
4. `notice(text)`(48~52행) 안 첫 줄에 `onMessage?.(text);`를 더한다.
5. `paintAll()` 정의 바로 위에 넣는다:
   ```ts
     const nowOf = (): PreviewNow | null =>
       current ? { id: current.id, state: current.state, seconds: current.progress * PREVIEW_SECONDS } : null;
     let reported = '';
     /** Tells `onChange` what plays, when that changed. */
     function report() {
       const now = nowOf();
       const key = now ? `${now.id}|${now.state}|${now.seconds.toFixed(2)}` : '';
       if (key === reported) return;
       reported = key;
       onChange?.(now);
     }
   ```
6. `paintAll()`의 맨 끝(링크 반복문 다음)에 `report();`를 더한다. (`stop()`, `tick`, `press()`가 모두 `paintAll()`을 부르므로 이것으로 충분하다.)
7. 반환 객체(163~205행)에 추가(`stop,` 다음):
   ```ts
       /** Plays the preview of `id`, or stops it when it is the one playing: the same as pressing its ▶. */
       toggle(id: string): void {
         if (stateOf(id) === 'none') { notice(PREVIEW_TEXTS.none); return; }
         void press(id);
       },
       /** What plays right now; null when nothing does. */
       get now(): PreviewNow | null { return nowOf(); },
   ```
8. 그 밖은 바꾸지 않는다. 실패 순서는 이미 `stop()`(→ `report(null)`) 다음 `notice()`(→ `onMessage`)다. 재생 바는 이 순서를 믿는다.

#### 4.3.2 `src/ui/panel.ts` (공유, 최소)

1. 12행 import: `import { createPreviewPlayer, PREVIEW_TEXTS, type PreviewNow } from './preview';`
2. `PanelOptions`의 `preview?: …;`(54행) 바로 아래 두 줄:
   ```ts
     /** Called when the preview starts, moves on or stops (null); the play bar shows it. */
     onPreview?: (now: PreviewNow | null) => void;
     /** A short message of the preview player (no preview, failed); the play bar shows it too. */
     onPreviewMessage?: (text: string) => void;
   ```
3. 71행:
   ```ts
     const player = options.preview
       ? createPreviewPlayer({ fetch: options.preview, title: (id) => song(id).title, onChange: options.onPreview, onMessage: options.onPreviewMessage })
       : null;
   ```
4. 반환 객체(`return {` 아래 `el,` `update,`)에서 `update,` 다음 줄:
   ```ts
       /** The preview player, for the play bar; null without previews. */
       player,
   ```

#### 4.3.3 `src/ui/playbar.ts` (A 담당, 파일 전체를 아래로 바꾼다)

```ts
/**
 * The play bar at the bottom: a floating, translucent mini player that shows the 10-second preview (preview.ts) and controls it.
 * It never plays by itself: every sound starts from a press, here or on a ▶. A preview is never a listen.
 */
import { h, setAttrs, svg } from './dom';
import { PREVIEW_SECONDS } from './preview';
import './playbar.css';

export const PLAYBAR_TEXTS = {
  region: '재생 바',
  emptyTitle: '재생 중인 곡 없음',
  emptyHint: '▶를 누르면 추천 곡을 10초 들려줘요',
  previous: '이전 추천 곡 미리듣기',
  next: '다음 추천 곡 미리듣기',
  play: (title: string) => `'${title}' 10초 미리듣기`,
  stop: '미리듣기 멈추기',
  nothing: '미리듣기할 곡이 없어요',
  nowPlaying: (title: string, artist: string) => `미리듣기 중: ${title}, ${artist}`,
};
/** How long a message (no preview, failed) stays in the second line. */
export const MESSAGE_MS = 4000;
/** Free space between the bar and the notices lifted above it, in px. */
const LIFT_GAP = 8;

export interface PlayBarTrack {
  title: string;
  artist: string;
  /** Address of the cover; without it the neutral gradient stays. */
  art?: string | null;
}
export interface PlayBarView {
  track: PlayBarTrack | null;
  state: 'empty' | 'loading' | 'playing';
  seconds: number;
  /** Title of the song that ▶ plays while nothing plays; null when there is none. */
  first: string | null;
  canPrevious: boolean;
  canNext: boolean;
}
export interface PlayBarOptions {
  onToggle: () => void;
  onPrevious: () => void;
  onNext: () => void;
}

/** Simple own icons on a 24×24 grid. */
const ICONS = {
  previous: 'M6 5h2v14H6zM20 5v14L9.5 12z',
  play: 'M8 5v14l11-7z',
  stop: 'M7 7h10v10H7z',
  next: 'M16 5h2v14h-2zM4 5v14l10.5-7z',
};

function icon(d: string): SVGSVGElement {
  const el = svg('svg', { viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': 'true', focusable: 'false' });
  el.append(svg('path', { d, fill: 'currentColor' }));
  return el;
}

/** A button that does nothing while aria-disabled; it keeps the focus then (like the ⌃⌄ of the list). */
function control(cls: string, d: string, onClick: () => void): HTMLButtonElement {
  const button = h('button', { type: 'button', class: `pb-btn ${cls}` });
  button.append(icon(d));
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') !== 'true') onClick();
  });
  return button;
}

export const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const EMPTY: PlayBarView = { track: null, state: 'empty', seconds: 0, first: null, canPrevious: false, canNext: false };

export function createPlayBar({ onToggle, onPrevious, onNext }: PlayBarOptions) {
  const art = h('div', { class: 'pb-art', 'aria-hidden': 'true' });
  const title = h('strong', { class: 'pb-title' }, PLAYBAR_TEXTS.emptyTitle);
  const sub = h('span', { class: 'pb-sub' }, PLAYBAR_TEXTS.emptyHint);
  const fill = h('i', { class: 'pb-fill' });
  const elapsed = h('span', { class: 'pb-time' }, formatTime(0));
  const total = h('span', { class: 'pb-time' }, formatTime(PREVIEW_SECONDS));
  const previous = control('pb-prev', ICONS.previous, onPrevious);
  const play = control('pb-play', ICONS.play, onToggle);
  const next = control('pb-next', ICONS.next, onNext);
  const el = h('div', { class: 'playbar', role: 'region', 'aria-label': PLAYBAR_TEXTS.region, 'data-state': 'empty' },
    h('div', { class: 'pb-now' }, art, h('div', { class: 'pb-text' }, title, sub)),
    h('div', { class: 'pb-center' },
      h('div', { class: 'pb-transport' }, previous, play, next),
      h('div', { class: 'pb-progress' }, elapsed, h('div', { class: 'pb-track', 'aria-hidden': 'true' }, fill), total)),
    // Keeps the buttons in the middle.
    h('div', { class: 'pb-end', 'aria-hidden': 'true' }));

  let view: PlayBarView = EMPTY;
  let message: string | null = null;
  let messageTimer: ReturnType<typeof setTimeout> | undefined;

  const enable = (button: HTMLButtonElement, label: string, on: boolean) =>
    setAttrs(button, { 'aria-label': label, title: label, 'aria-disabled': on ? null : 'true' });

  function paint(): void {
    const { track, state, seconds, first, canPrevious, canNext } = view;
    title.textContent = track?.title ?? PLAYBAR_TEXTS.emptyTitle;
    sub.textContent = message ?? track?.artist ?? PLAYBAR_TEXTS.emptyHint;
    art.style.backgroundImage = track?.art ? `url("${encodeURI(track.art)}")` : '';
    setAttrs(el, { 'data-state': state, 'data-message': message !== null, 'aria-busy': state === 'loading' ? 'true' : null });
    const on = state !== 'empty';
    enable(play, on ? PLAYBAR_TEXTS.stop : first ? PLAYBAR_TEXTS.play(first) : PLAYBAR_TEXTS.nothing, on || first !== null);
    setAttrs(play, { 'aria-pressed': String(on) });
    // The icon changes only with the state: the button itself stays, so the focus does too.
    if (play.dataset.on !== String(on)) {
      play.dataset.on = String(on);
      play.replaceChildren(icon(on ? ICONS.stop : ICONS.play));
    }
    enable(previous, PLAYBAR_TEXTS.previous, canPrevious);
    enable(next, PLAYBAR_TEXTS.next, canNext);
    const ratio = Math.min(1, Math.max(0, seconds / PREVIEW_SECONDS));
    fill.style.width = `${ratio * 100}%`;
    elapsed.textContent = formatTime(seconds);
  }
  paint();

  return {
    el,
    /** Shows what plays (or the empty bar) and which buttons can be used. */
    update(next: PlayBarView): void {
      // A preview that starts takes the place of an old message.
      if (next.state !== 'empty' && message !== null) {
        clearTimeout(messageTimer);
        message = null;
      }
      view = next;
      paint();
    },
    /** A short message in the second line for a few seconds (no preview, failed). */
    message(text: string): void {
      clearTimeout(messageTimer);
      message = text;
      paint();
      messageTimer = setTimeout(() => {
        message = null;
        paint();
      }, MESSAGE_MS);
    },
  };
}

export type PlayBar = ReturnType<typeof createPlayBar>;

/**
 * On a narrow screen the bar is the last block of the page. While it is in view, `target` (the notices) is lifted above it:
 * the visible height of the bar (+ LIFT_GAP) goes to the CSS variable --playbar-lift on `target` (playbar.css uses it).
 */
export function liftAbove(bar: HTMLElement, target: HTMLElement): void {
  if (typeof IntersectionObserver !== 'function') return;
  const steps = Array.from({ length: 21 }, (_, i) => i / 20);
  new IntersectionObserver((entries) => {
    const entry = entries.at(-1);
    const visible = entry?.isIntersecting ? Math.ceil(entry.intersectionRect.height) : 0;
    target.style.setProperty('--playbar-lift', `${visible > 0 ? visible + LIFT_GAP : 0}px`);
  }, { threshold: steps }).observe(bar);
}
```

#### 4.3.4 `src/ui/playbar.css` (A 담당)

1. 맨 위 주석을 바꾼다: `/* The play bar (playbar.ts): a floating translucent mini player at the bottom, centred under the graph. It shows the 10-second preview. */`
2. `.pb-btn` 규칙(45행)과 `.playbar .pb-btn[aria-disabled="true"]`(48행)을 아래로 바꾼다:
   ```css
   .pb-btn { display: grid; place-items: center; width: 32px; height: 32px; color: var(--ink); border-radius: 50%; }
   .pb-btn:hover:not([aria-disabled="true"]) { background: rgb(0 0 0 / 6%); }
   .pb-btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
   .pb-play { width: 40px; height: 40px; color: #fff; background: var(--ink); }
   .pb-play:hover:not([aria-disabled="true"]) { background: #333; }
   .playbar .pb-btn[aria-disabled="true"] { color: #b8b8bd; background: transparent; cursor: default; }
   ```
   (`.pb-play svg { width: 24px; height: 24px; }`는 그대로 둔다.)
3. `.pb-fill` 규칙 아래에 추가:
   ```css
   .playbar:not([data-state="empty"]) .pb-fill { background: var(--accent); }
   .playbar[data-message] .pb-sub { color: var(--ink); }
   ```
4. 72행(899px 이하 안의 알림 줄)을 바꾼다:
   ```css
     /* The bar is in the page flow here: while it is in view, the notices go above it (playbar.ts liftAbove). */
     body:has(.app:not([hidden]) > .playbar) .notices:not(.signup > .notices) { bottom: calc(16px + var(--playbar-lift, 0px)); }
   ```
5. 599px 이하 규칙(75~79행)을 바꾼다:
   ```css
   @media (max-width: 599px) {
     .playbar { grid-template-columns: minmax(0, 1fr) auto; gap: 8px; padding-right: 8px; }
     .pb-progress, .pb-end { display: none; }
     .pb-prev, .pb-next { width: 40px; height: 40px; }
     .pb-play { width: 44px; height: 44px; }
   }
   ```
6. 쓰지 않게 된 것은 없다(`.pb-end`는 빈 칸으로 남음). `src/ui/style.css`는 고치지 않는다.

#### 4.3.5 `src/ui/app.ts` (공유, 최소)

고치기 직전에 파일을 다시 읽는다. 줄 번호는 지금 기준이며 다른 트랙 때문에 바뀌었을 수 있으니 **앵커 문자열로 찾는다.**

1. import:
   - `import type { KnownSong } from './art';`(6행) → `import { coverSrc, type KnownSong } from './art';`
   - `import { createPlayBar } from './playbar';`(13행) → `import { createPlayBar, liftAbove, PLAYBAR_TEXTS, type PlayBar } from './playbar';`
   - `import { createPlatformDialog, …` 줄 다음에 `import type { PreviewNow } from './preview';`
2. `const panel = createPanel({` 바로 앞에 두 줄:
   ```ts
     /** The play bar (playbar.ts). Made after the panel, whose preview player it shows; null without previews. */
     let playBar: PlayBar | null = null;
     /** The song whose start was last announced, so that the ticks of the same preview are not announced again. */
     let announcedPreview: string | null = null;
   ```
3. `createPanel({ … })` 옵션에서 `preview: api.preview ? …,` 줄 다음에 두 줄:
   ```ts
       onPreview: (now) => paintBar(now),
       onPreviewMessage: (text) => playBar?.message(text),
   ```
4. 지금의 두 줄
   ```ts
     /** The play bar at the bottom: a mock for now (backlog: '하단 재생 바 연동'). */
     app.append(createPlayBar().el);
   ```
   을 아래로 바꾼다:
   ```ts
     /** The play bar at the bottom shows and controls the 10-second preview (backlog 7). Without previews there is none. */
     if (panel.player) {
       playBar = createPlayBar({ onToggle: toggleBar, onPrevious: () => stepPreview(-1), onNext: () => stepPreview(1) });
       app.append(playBar.el);
       liftAbove(playBar.el, notices);
     }
   ```
5. `render()` 안의 `if (motion === null) return;` 바로 앞 줄에 `paintBar(panel.player?.now ?? null);`를 넣는다(추천이 바뀌면 1위 이름과 이전/다음 가능 여부가 바뀐다).
6. `forget()` 안의 `finalPick.updateTaste([]);` 다음 줄에 `panel.player?.stop();`을 넣는다(프로필을 지우면 소리도 멈춘다).
7. `// ---- Messages and saving ----` 구역 바로 앞에 새 구역을 넣는다:
   ```ts
     // ---- The play bar (backlog 7) -------------------------------------------

     /** The new formula's five in the order of the list: ▶ of the empty bar plays the first, the arrows move along them. */
     function previewOrder(): string[] {
       return results?.new.recommendations.map((r) => r.id) ?? [];
     }

     function paintBar(now: PreviewNow | null): void {
       if (!playBar) return;
       const order = previewOrder();
       const at = now ? order.indexOf(now.id) : -1;
       const known = now ? song(now.id) : null;
       playBar.update({
         track: known ? { title: known.title, artist: known.artist, art: known.cover ? coverSrc(known.id, 250) : null } : null,
         state: now?.state ?? 'empty',
         seconds: now?.seconds ?? 0,
         first: order[0] ? song(order[0]).title : null,
         canPrevious: at > 0,
         canNext: at >= 0 && at < order.length - 1,
       });
       if (!now) announcedPreview = null;
       else if (now.state === 'playing' && announcedPreview !== now.id && known) {
         announcedPreview = now.id;
         announce(PLAYBAR_TEXTS.nowPlaying(known.title, known.artist));
       }
     }

     /** ■ while something plays; ▶ on the empty bar plays the first recommendation. */
     function toggleBar(): void {
       const player = panel.player;
       if (!player) return;
       if (player.now) player.stop();
       else {
         const first = previewOrder()[0];
         if (first) player.toggle(first);
       }
     }

     /** The preview of the song before or after the one playing, in the list. */
     function stepPreview(step: -1 | 1): void {
       const player = panel.player;
       const now = player?.now;
       if (!player || !now) return;
       const order = previewOrder();
       const at = order.indexOf(now.id);
       const to = order[at + step];
       if (at >= 0 && to) player.toggle(to);
     }
   ```
   (함수 선언은 끌어올려지므로 `createPlayBar`에서 써도 된다. `paintBar`는 `playBar`가 null이면 아무것도 하지 않는다.)

### 4.4 테스트

#### `test/ui-playbar.test.ts` — 전체를 새로 쓴다 (`// @vitest-environment jsdom`)

| 테스트 이름 | 확인할 것 |
|---|---|
| `shows the empty bar in a labelled region, with ▶ for the first recommendation` | `role="region"`, `aria-label="재생 바"`, 글자 `재생 중인 곡 없음`, `▶를 누르면 추천 곡을 10초 들려줘요`, `0:00`, `0:10`. `update({ ...비어 있음, first: 'Dynamite' })` 뒤 ▶ 이름표 `'Dynamite' 10초 미리듣기`, `aria-disabled` 없음, `aria-pressed="false"`. 이전/다음은 `aria-disabled="true"`. `first: null`이면 ▶ 이름표 `미리듣기할 곡이 없어요`, `aria-disabled="true"` |
| `has no volume control, and no button is taken out of the Tab order` | `.pb-volume` 없음. 버튼 3개(이름표 순서: 이전, ▶, 다음), 어느 것도 `tabindex` 속성 없음 |
| `shows the song, the progress and ■ while it plays` | `update({ track: { title: 'Dynamite', artist: 'BTS', art: '/api/cover/x?size=250' }, state: 'playing', seconds: 3.4, first: 'Dynamite', canPrevious: true, canNext: false })` → 글자 `Dynamite`, `BTS`, `0:03`, `.pb-fill` 너비 `34%`, `data-state="playing"`, ▶ 이름표 `미리듣기 멈추기`, `aria-pressed="true"`, 이전 켜짐/다음 꺼짐, `.pb-art`의 `backgroundImage`에 `/api/cover/x` 포함. `state: 'loading'`이면 `aria-busy="true"` |
| `calls back only from buttons that are on` | 콜백 3개를 `vi.fn()`으로. 꺼진 버튼 클릭 → 호출 0. 켜진 버튼 클릭 → 각 1번 |
| `shows a message for a few seconds, and a new preview replaces it` | 가짜 시계. `message('미리듣기가 없어요')` → 둘째 줄에 그 글자, `data-message` 있음. 3999ms 뒤 그대로, 4000ms 뒤 빈 안내로. 다시 `message(...)` 뒤 `update({state:'playing', …})` → 메시지 사라짐 |
| `keeps the focus on ▶ when it turns into ■` | ▶에 `focus()` → `update(재생 중)` → `document.activeElement`가 같은 버튼 |
| `lifts the notices above the bar while it is in view` | `vi.stubGlobal('IntersectionObserver', class { constructor(cb){ saved = cb } observe(){} disconnect(){} })`. `liftAbove(bar, target)` → `saved([{ isIntersecting: true, intersectionRect: { height: 40 } }])` → `target.style.getPropertyValue('--playbar-lift')`가 `48px`. `isIntersecting: false` → `0px`. `IntersectionObserver`가 없으면(`vi.stubGlobal('IntersectionObserver', undefined)`) 오류 없이 아무것도 안 함 |
| `formats times` | `formatTime(75)` → `1:15`, `formatTime(-3)` → `0:00` |

#### `test/ui-preview.test.ts` — 추가

`describe('preview player', …)` 안에 (기존 `setup()`을 `onChange`, `onMessage`를 받을 수 있게 넓힌다: `setup(answer, extra: Partial<PreviewOptions> = {})`로 바꾸고 `createPreviewPlayer({ …, ...extra })`):

| 테스트 이름 | 확인할 것 |
|---|---|
| `tells what plays: loading, playing with the seconds, then nothing` | `onChange` 기록. ▶ 클릭 → 첫 값 `{ id: 'a', state: 'loading', seconds: 0 }`. `flush()` 뒤 `state: 'playing'`. 3000ms 뒤 마지막 값 `seconds`가 2.9~3.1. 10.5초 뒤 마지막 값 `null`. 같은 값이 연달아 두 번 오지 않음 |
| `toggle() plays and stops like the button, and says when there is nothing to play` | `player.toggle('a')` → `player.now?.id === 'a'`, 버튼 `data-state="playing"`. 다시 `toggle('a')` → `now === null`. 미리듣기 없는 곡: `toggle` 두 번 → 서버 요청 1번, 두 번째에 `onMessage('미리듣기가 없어요')` |
| `passes its messages on` | 네트워크 실패 → `onMessage('미리듣기를 불러오지 못했어요.')`, 그 직전 `onChange(null)` |

`describe('preview in the app', …)` 안에 (기존 `apiWithPreview()`, `FakeAudio` 그대로 사용, `bar = () => document.querySelector<HTMLElement>('.playbar')`):

| 테스트 이름 | 확인할 것 |
|---|---|
| `has no play bar without previews` | `startSignedUp()` → `.playbar` 없음 |
| `the bar shows the preview of a row and stops it, and none of this is a listen` | 2위 행 ▶ 클릭, `flush()` → 바 `data-state="playing"`, 바 제목 = 2위 행의 `.name` 글자. 3000ms 뒤 바에 `0:03`. 바 ■(`.pb-play`) 클릭 → `FakeAudio.made.at(-1)!.playing === false`, 행 ▶ `data-state="idle"`, 바 `data-state="empty"`. `stored().history` 빈 배열, `api.of('pool')` 길이 그대로 |
| `▶ of the empty bar plays the first recommendation, and the arrows move along the list` | 바 ▶ 클릭 → 요청 `[IDS[0]]`. 이전 꺼짐, 다음 켜짐. 다음 클릭 → `IDS[1]` 재생, 이전 켜짐. 다음을 세 번 더(각각 `flush()`) → `IDS[4]`, 다음 꺼짐. 행 ▶ 버튼과 바가 같은 곡을 `playing`으로 보임 |
| `goes back to empty when the preview ends, and does not go on by itself` | 1위 재생 → 10.5초 → 바 `empty`, 새 오디오가 더 생기지 않음(`FakeAudio.made.length` 그대로) |
| `says a failure in the bar` | `api.preview`가 오류를 던지게 → 바 ▶ → 바 둘째 줄 `미리듣기를 불러오지 못했어요.`, 바 `empty` |
| `announces the song once when it starts` | 1위 재생 → `document.querySelector('.sr-only[aria-live="polite"]')!.textContent`에 `미리듣기 중:` 포함. 3초 동안 같은 글이 다시 바뀌지 않음(값 비교) |

### 4.5 문서

- `docs/user-guide.md` `## 미리듣기`의 마지막 줄(`- 화면 아래 가운데의 반투명 재생 바는 아직 모양만 있는 자리입니다. …`)을 아래로 바꾼다:
  ```
  - **재생 바:** 화면 아래 가운데의 반투명 막대가 지금 나오는 미리듣기를 보여 줍니다(앨범 표지, 제목, 가수, `0:03 / 0:10` 진행). 가운데 버튼은 나오는 동안 ■(멈추기)이고, 비어 있을 때 ▶를 누르면 추천 1위를 들려줍니다. ⏮·⏭는 추천 목록 순서로 앞뒤 곡의 미리듣기로 옮기며, 1위와 5위에서는 꺼집니다. 끝나면 다음 곡으로 넘어가지 않고 비워집니다. 음량은 기기의 음량으로 조절합니다. 미리듣기 버튼과 재생 바는 늘 같은 곡, 같은 상태를 보여 줍니다. 재생 바도 들은 기록과 추천을 바꾸지 않습니다.
  - 휴대폰(너비 900px 미만)에서는 재생 바가 페이지 맨 끝에 놓입니다. 맨 아래까지 내려도 알림(되돌리기 등)은 재생 바 위에 뜹니다.
  ```
- 설계 문서 13장 `- **화면 (`src/ui/preview.ts`, `preview.css`):** …` 줄 다음에 새 줄:
  `- **재생 바 (`src/ui/playbar.ts`):** 미리듣기 플레이어의 `onChange`(곡, 불러오는 중/재생 중, 초)를 그대로 보여 준다. ■ 멈추기, 빈 상태의 ▶는 새 공식 1위, ⏮/⏭는 새 공식 목록 순서(끝에서 꺼짐), 일시정지·음량·자동 다음 곡 없음. 미리듣기가 없는 서버면 재생 바를 붙이지 않는다. 휴대폰에서는 페이지 끝 블록이고, 보이는 동안 알림을 그 위로 올린다(`--playbar-lift`).`
- README 주요 기능 표 `미리듣기` 행: `▶를 누르면 10초를 들려줍니다(iTunes). 화면 아래 재생 바에서 멈추기·이전·다음. 들은 기록으로 치지 않습니다`
- `docs/backlog.md`:
  - 3행 첫 문장의 `마지막 두 항목(음악 플랫폼 연동, 하단 재생 바 연동)은 아직 구현하지 않았으며` → 이 문장은 D 트랙도 고칠 수 있다. **재생 바 부분만** 지운다: 고칠 때 다시 읽고, 재생 바와 "가짜 재생 바"라는 말만 빼고 나머지 글은 그대로 둔다.
  - 11행 끝에 ` → **완료 (2026-12-26, A 트랙)**` 
  - 16행(알림 겹침) 끝에 ` → **완료**: 재생 바가 보이는 동안 알림을 그 위로 올림.`
  - `## 7.` 절 제목을 `## 7. 하단 재생 바 연동 (완료, 2026-12-26)`으로 바꾸고, 절 첫 단락을 `4.2의 결정표 요약`(일시정지 없음, 빈 상태 ▶ = 1위, 이전/다음 = 목록 순서·끝에서 꺼짐, 음량 버튼 없음, 자동 다음 곡 없음, 미리듣기 없는 서버는 바 없음) 5줄로 바꾼다. `### 할 일` 목록은 지운다.

---

## 5. 3단계 — 빠르게 휙 움직이면 작은 노드 조준이 어려움 (후속 3b)

### 5.1 원인

- 돋보기는 늘 포인터를 가운데로 한다(`src/ui/tree.ts:806~807` `lensAt = at`). 렌즈 가운데 근처는 2.5+1 = **3.5배**로 벌어지고(`lens.ts` `LENS_DISTORTION`), 화면 따라가기가 1.33배를 더한다. 그래서 그려진 노래까지의 거리는 포인터를 1px 옮길 때 약 3.5px씩 줄어든다: 손으로는 노래의 3.4px 안에 멈춰야 그려진 노래가 12px(`REACH`, 78행) 안에 들어온다. **움직이는 손에게는 작은 노드가 3.5배 더 작다.**
- 지금의 고정(`held`, 801~805행)은 포인터가 이미 그려진 노래 위(12px 안)에 와야 걸린다. 빠르게 휙 움직이면 그 좁은 창을 지나쳐 버린다(넘침).

### 5.2 결정: 고친다 — "느려지면 멈춤"

- 마우스가 **렌즈 안에서 느려지면**(0.1px/ms 미만 = 초당 100px) 그때의 렌즈 자리에 렌즈와 화면을 멈춘다. 이후 작은 고침 움직임은 멈춘 그림 위에서 1:1이라, 2.2배로 커진 노래를 그대로 겨눌 수 있다.
- 멈춘 자리에서 **48px 넘게** 벗어나거나 **1px/ms 넘게 빠르게**(새로 휙) 움직이면 다시 따라간다.
- 들어갈 때만 느려야 하고, 멈춘 뒤에는 48px 안에서 빠르기와 관계없이(1px/ms 미만이면) 멈춰 있다.
- 왜 이 방법인가: 바꾸는 곳이 `pointermove` 판단 한 곳과 `step()`의 한 줄뿐이고, 렌즈 수학, 클릭 판정, 키보드, 터치는 그대로다. 문턱이 낮아(초당 100px) 천천히 훑어보는 움직임은 대부분 그대로 부드럽게 따라간다. 남는 단점: 멈춘 뒤 천천히 48px을 벗어나면 렌즈가 한 번 포인터로 건너뛴다. 작업 로그에 적는다.
- 작업 복사본에서 확인: 아래 새 테스트는 지금 코드에서 실패하고 고친 코드에서 통과한다. 기존 `ui-lens`(16개), `ui-app` 테스트도 통과.

### 5.3 구현 단계 — `src/ui/tree.ts` (공유: 아래 다섯 곳만)

1. `const LENS_FADE_MS = 120;`(92행) 바로 아래:
   ```ts
   /**
    * A mouse that slows down below this speed (px per ms) inside the lens has found its target: the lens and the view stay where
    * they are, so that the magnified songs stop moving under it. They follow again when it goes further than SETTLE_RADIUS (px)
    * from there, or faster than FLICK_SPEED.
    */
   const SETTLE_SPEED = 0.1;
   const SETTLE_RADIUS = 48;
   const FLICK_SPEED = 1;
   ```
2. `let held = false;`(146행) 바로 아래(그 위의 주석은 그대로):
   ```ts
     /** The mouse slowed down inside the lens; the lens stays put (see the pointermove listener). */
     let settled = false;
     /** The last mouse move, for its speed. */
     let lastMove: { x: number; y: number; time: number } | null = null;
   ```
3. `canvas.addEventListener('pointermove', …)` 안에서, 지금의
   ```ts
       const area = canvas.getBoundingClientRect();
       const at = { x: e.clientX - area.left, y: e.clientY - area.top };
       if (over && shownLens && strength > 0 && Math.hypot(at.x - shownLens.x, at.y - shownLens.y) < LENS_RADIUS) {
         lensAt = shownLens;
         held = true;
         return wake();
       }
       held = false;
       lensAt = at;
       wake();
   ```
   를 아래로 바꾼다(그 위의 긴 주석과 `keyboardOff = false;`까지는 그대로):
   ```ts
       const area = canvas.getBoundingClientRect();
       const at = { x: e.clientX - area.left, y: e.clientY - area.top };
       const now = performance.now();
       const speed = lastMove ? Math.hypot(e.clientX - lastMove.x, e.clientY - lastMove.y) / Math.max(1, now - lastMove.time) : Infinity;
       lastMove = { x: e.clientX, y: e.clientY, time: now };
       // A quick flick overshoots small songs; once the mouse slows down near the target, the lens stops moving under it.
       const fromLens = shownLens ? Math.hypot(at.x - shownLens.x, at.y - shownLens.y) : Infinity;
       settled = shownLens !== null && strength >= 0.99 && fromLens < SETTLE_RADIUS && speed < FLICK_SPEED && (settled || speed < SETTLE_SPEED);
       if (settled || (over && shownLens && strength > 0 && fromLens < LENS_RADIUS)) {
         lensAt = shownLens;
         held = true;
         return wake();
       }
       held = false;
       lensAt = at;
       wake();
   ```
   - `performance.now()`를 쓴다(테스트의 가짜 시계가 이것과 `Event.timeStamp`를 함께 움직인다. 확인함).
4. `canvas.addEventListener('pointerleave', () => {` 안 `pointer = null;` 다음에 두 줄:
   ```ts
       settled = false;
       lastMove = null;
   ```
5. `step()` 안의
   ```ts
       const hold = held && wantLens && hovered !== null;
   ```
   를
   ```ts
       const hold = held && wantLens && (hovered !== null || settled);
   ```
   로 바꾼다(그 위 주석 `// The mouse is on a song: …`은 `// The mouse is on a song, or slowed down in the lens: the view does not glide under it.`으로).

### 5.4 테스트 — `test/ui-lens.test.ts`에 1개 추가

`it('shows titles of the songs near the mouse, …'` 바로 앞에 넣는다(같은 `describe('the graph with the mouse')`, 그 안의 `mouse`, `place`, `zoomOf`, `wait` 사용):

```ts
  it('a mouse that slows down near a song finds the lens still: small corrections hit what is drawn, a flick moves on', async () => {
    await startSignedUp([], true);
    mouse('pointermove', 600, 400);
    await wait(500);
    const before = { ...zoomOf() };
    const songs = all('.card').map((c) => c.dataset.key!).filter((id) => id !== ME);
    const drawn = Object.fromEntries(songs.map((id) => [id, place(id)]));
    // A slow move of 20 px to an empty spot (not onto a song): before, the lens and the view moved along.
    const spot = [[620, 400], [600, 420], [580, 400], [600, 380]].find(([x, y]) => songs.every((id) => Math.hypot(drawn[id]![0] - x!, drawn[id]![1] - y!) > 16))!;
    mouse('pointermove', spot[0]!, spot[1]!);
    await wait(500);
    expect(zoomOf()).toMatchObject(before);
    for (const id of songs) expect(Math.hypot(place(id)[0] - drawn[id]![0], place(id)[1] - drawn[id]![1])).toBeLessThan(0.5);
    // A quick flick far away: the lens and the view follow again.
    await wait(10);
    mouse('pointermove', 200, 150);
    await wait(500);
    expect(zoomOf().x).not.toBeCloseTo(before.x, 1);
  });
```

### 5.5 문서

- `docs/user-guide.md` `- **돋보기.**` 줄 끝에 문장 추가: ` 빠르게 움직이다가 노래 근처에서 느려지면 돋보기와 화면이 그 자리에 멈춰, 커진 노래를 그대로 누를 수 있습니다. 48px 넘게 벗어나거나 다시 빠르게 움직이면 따라갑니다.`
- 설계 문서 7.6 `**처음 화면과 마우스 (구현 메모):**` 줄 끝에 문장 추가: ` 마우스가 렌즈 안에서 0.1px/ms 아래로 느려지면 렌즈와 화면 따라가기를 멈추고, 멈춘 자리에서 48px을 넘거나 1px/ms보다 빨라지면 다시 따라간다(빠른 움직임의 넘침 방지).`
- `docs/backlog.md` 17행 끝에 ` → **완료**: 렌즈 안에서 느려지면 멈춤(A 트랙).`

---

## 6. 4단계 — 다른 환경에서 확인 (백로그 3) — 4개 트랙을 합친 뒤 마지막에

**사용자가 "합쳤다, 4단계 하라"고 할 때만 한다.** 그전에는 하지 않는다.

### 6.1 먼저 알아 둘 사실

- 서버는 `127.0.0.1`에서만 열리고, Host가 `localhost`나 `127.0.0.1`이 아니면 403이다(`server/routes.ts:37`, `server/index.ts:84`). **실제 휴대폰은 같은 와이파이로 이 컴퓨터에 접속할 수 없다.** 이 설계를 바꾸지 않는다.
  - Android 실기기·에뮬레이터: USB 디버깅 + `adb reverse tcp:5181 tcp:5181`이면 휴대폰의 `http://127.0.0.1:5181`이 이 컴퓨터로 이어진다(Host 검사 통과). `adb`는 이 컴퓨터의 `~/Library/Android/sdk/platform-tools/adb`에 있다. 연결과 실행은 사용자가 한다.
  - iPhone 실기기: 방법이 없다(서버를 LAN에 여는 것은 보안 결정이라 사용자만 정한다. Sonnet은 하지 않는다). 대신 Xcode가 있으면 **iOS 시뮬레이터의 Safari**는 이 컴퓨터의 `127.0.0.1`에 그대로 접속된다.
- 실제 Chrome 자동 확인 도구: `/private/tmp/claude-501/s/665314599928/scratchpad/ui/node_modules/playwright-core`(`chromium.launch({ channel: 'chrome' })`). 임시 폴더라 없을 수 있다. **없으면 받기 전에 사용자에게 묻는다.**
- Firefox·WebKit 자동 확인은 Playwright 브라우저(`npx playwright install firefox webkit`, 수백 MB)를 받아야 한다. **사용자에게 이름, 출처(Playwright CDN), 크기를 말하고 허락받은 뒤에만** 한다. Playwright WebKit은 Safari와 비슷하지만 같지 않다(최종 판단은 사용자의 Safari).
- Safari 자동화(`safaridriver`)는 사용자가 `safaridriver --enable`(관리자 암호)과 Safari 설정 "원격 자동화 허용"을 켜야 한다. **Sonnet은 켜지 않는다.** 수동 확인으로 한다.
- NVDA는 Windows 전용이다. Windows가 없으면 "확인 못 함"으로 적는다.

### 6.2 서버 띄우기 (자동·수동 공통)

```bash
cd /Users/jiwonhan/git/tune
npm run build                                   # 약 10초
D=$(mktemp -d)                                  # 임시 DATA_DIR (에이전트의 scratchpad 안이면 더 좋음)
PORT=5181 DATA_DIR=$D node --disable-warning=ExperimentalWarning server/index.ts > $D/server.log 2>&1 &
echo $! > $D/server.pid                         # 끌 때: kill $(cat $D/server.pid)
```
5181이 쓰이고 있으면 5191을 쓴다. 끝나면 반드시 pid로 끈다.

### 6.3 자동 확인 (Sonnet, 실제 Chrome)

스크립트는 scratchpad에 둔다(저장소에 넣지 않음). 화면 크기 3개: 데스크톱 1280×800, 휴대폰 390×844(`isMobile: true, hasTouch: true, deviceScaleFactor: 3`), 360×800(같은 설정).

| # | 확인 | 통과 기준 |
|---|---|---|
| 1 | 가입(이름 `테스트`, 장르 2개, 가수 건너뛰기, 시대 건너뛰기) → 그래프 | 추천 5곡, 콘솔 오류 0 |
| 2 | 회색 노래 누르기(휴대폰은 `page.touchscreen.tap`) | 기록 1개 늘어남, 새 추천 |
| 3 | `옛 공식과 비교` → `옛 공식` | 그래프 바뀜. 휴대폰 스크린샷 저장, 가장자리 쌓임 눈으로 확인 |
| 4 | 추천 ▶ → 재생 바 | 바 제목 = 그 곡, 진행이 움직임, ■로 멈춤, ⏭로 다음 곡 |
| 5 | 휴대폰: 맨 아래로 스크롤 → 추천 × → 되돌리기 알림 | 알림의 `getBoundingClientRect().bottom` ≤ 재생 바 `top` |
| 6 | 데스크톱: 마우스를 빠르게(10단계로 300px) 움직여 작은 회색 노드를 지나친 뒤 천천히(20단계로) 되돌아와 클릭, 20번 | 18번 이상 그 노드가 기록됨 |
| 7 | Tab만으로 가입부터 추천 확인까지 | 모든 단계 가능. `locator('aside').ariaSnapshot()`에 추천 줄 이름표(`1위 …`)와 재생 바 버튼 이름표가 있음 |
| 8 | 외부로 나간 브라우저 요청 목록 | `audio-ssl.itunes.apple.com`(미리듣기 음원)뿐 |

허락을 받아 Firefox/WebKit을 받았다면 1~5, 7을 그 두 브라우저로 다시 한다.

### 6.4 사용자 수동 확인표 (`docs/env-check.md`에 그대로 넣는다)

환경: macOS Safari(최신), Firefox(최신), Chrome(비교 기준), iOS 시뮬레이터 Safari(있으면), Android Chrome(`adb reverse`, 있으면), VoiceOver(macOS, `Cmd+F5`), NVDA(Windows, 있으면).

| # | 단계 | 볼 것 |
|---|---|---|
| 1 | http://127.0.0.1:5181 열기 | 가입 화면. 아래쪽 글이 가려지지 않음 |
| 2 | 이름칸에 한글 입력기로 `테스트` 입력 후 Enter | 조합 중 Enter로 넘어가지 않음, 조합이 끝난 뒤 다음으로 |
| 3 | 장르 2개(하나는 두 번 눌러 ♥♥), 가수 검색 `아이유` 고르기, 시대, 가입 | 하트·색·글자가 바뀜. 검색 결과가 나옴. 그래프가 자라남 |
| 4 | 회색 노래 하나 누르기 | `주변의 노래를 찾고 있어요` 뒤 추천이 바뀜 |
| 5 | 빨간 노래 누르기 | 오른쪽(휴대폰은 아래)에 추천된 까닭 |
| 6 | 추천 줄 ⌃ ⌄ × , 되돌리기 | 정확히 한 칸 이동, 되돌리기 알림 5초 |
| 7 | 상단 검색 `방탄` | 가수와 노래 결과 |
| 8 | ▶ 미리듣기 → 재생 바 ■, ⏭ | 소리 남(10초, 앞뒤로 작아짐: iPhone은 음량 변화 없음이 정상), 재생 바와 ▶가 같은 상태 |
| 9 | `최종 선택` | 카드가 천천히 흐름, 마우스를 올리면 멈춤, 카드를 누르면 YouTube 새 탭 |
| 10 | `옛 공식과 비교` → `옛 공식` | 그래프가 바뀜. 휴대폰: 곡이 가장자리에 줄지어 쌓이지 않음 |
| 11 | 새로고침 | 기록과 추천이 남음 |
| 12 | (휴대폰) 한 손가락으로 스크롤, 두 손가락으로 확대 | 스크롤은 페이지, 확대는 그래프 |
| 13 | (휴대폰) 맨 아래까지 내린 뒤 × | 되돌리기 알림이 재생 바 위에 뜸 |
| 14 | (스크린리더) Tab으로 이동, 그래프에서 방향키, 추천 줄, 재생 바 버튼 | 이름이 읽힘(`1위 …`, `'제목' 10초 미리듣기`, `미리듣기 멈추기`), ▶ 시작 때 `미리듣기 중: …`이 한 번 읽힘 |
| 15 | 화면에 이상한 점 | 반투명(재생 바, 최종 선택 배경), 둥근 모서리, 글꼴, 겹침 |

Safari에서 특히 볼 것: `:has()` 규칙(재생 바와 알림 자리), `inert`(가입 중 뒤 화면을 누를 수 없음), `<dialog>`(프로필 삭제 확인), `-webkit-backdrop-filter`. Firefox에서 특히 볼 것: 두 줄 제목 자르기(`-webkit-line-clamp`), 휠 확대, 포커스 테두리.

### 6.5 결과 기록

- 새 파일 `docs/env-check.md`: 맨 위에 6.1의 사실(실제 iPhone 불가 이유, `adb reverse` 방법), 6.2 명령, 6.4 표, 그리고 결과표:

  | 환경 | 버전 | 날짜 | 확인한 사람 | 1 | 2 | … | 15 | 메모 |
  |---|---|---|---|---|---|---|---|---|

  자동 확인한 줄(Chrome, 허락받았으면 Firefox/WebKit)은 Sonnet이 채우고, 나머지 줄은 빈칸으로 둔다(사용자가 채움).
- `docs/backlog.md` 7행 끝에 ` → 자동 확인(Chrome) 완료, 수동 확인표는 docs/env-check.md`를 붙인다. 작업 로그 6장 "Safari, Firefox, 실제 휴대폰, 스크린리더, 실제 한글 입력기는 확인하지 못했다." 문장을 결과에 맞게 고친다.
- README 문서 표에 한 줄: `| [다른 환경 확인](docs/env-check.md) | 브라우저·휴대폰·스크린리더 확인표와 결과 |`.

---

## 7. 작업 로그 (1~3단계 뒤)

`docs/2026-12-26-work-log.md`:

1. 6장 `- **화면 한계:**` 줄의 첫 문장 `휴대폰 폭에서 옛 공식 비교 그래프는 몇몇 경우 겹침이 남는다.`를 `휴대폰 폭에서 옛 공식 그래프는 잎이 아주 많은 노래가 있으면 가장자리 쪽이 붐빌 수 있다(60장면 중 13, 예전 24; 겹침·교차는 0).`으로 바꾼다.
2. `## 5. 실행과 확인 방법` 바로 앞에(다른 트랙이 먼저 넣었으면 그 소절들 다음, 여전히 `## 5` 앞) 새 소절:

```
### A 트랙: 화면 다듬기 (2026-12-26)

명세: docs/impl/A-screen-polish.md

| 항목 | 한 것 | 확인 |
|---|---|---|
| 옛 공식 휴대폰 배치 | 세로 ≥ 가로 화면에서 FLAT 해제, 잎 16개 초과 노래는 잎을 세 겹 고리로 (`layout.ts`) | `test/ui-layout-phone.test.ts`, 가장자리 쌓임 24→13/60 |
| 하단 재생 바 | 미리듣기와 연결(■, 빈 상태 ▶ = 1위, ⏮/⏭ 목록 순서), 음량 버튼 제거 | `test/ui-playbar.test.ts`, `test/ui-preview.test.ts` |
| 알림 겹침(휴대폰) | 재생 바가 보이는 동안 알림을 위로 (`--playbar-lift`) | `test/ui-playbar.test.ts`, 실제 Chrome 390px |
| 작은 노드 조준 | 렌즈 안에서 느려지면 렌즈·화면 멈춤 (`tree.ts`) | `test/ui-lens.test.ts`, 실제 Chrome 20회 중 N회 |

남은 것: 옛 공식 휴대폰 13/60장면은 아직 가장자리 쪽이 붐빔. 멈춘 렌즈에서 천천히 48px을 벗어나면 렌즈가 한 번 건너뜀. 옛 공식 배치는 최대 약 0.3초(데스크톱 측정).
```
(N과 테스트 개수는 실제 결과로 채운다.)

---

## 8. 확인 방법

```bash
cd /Users/jiwonhan/git/tune
npx tsc --noEmit
npx vitest run test/ui-layout-phone.test.ts test/ui-layout.test.ts test/ui-layout-pools.test.ts   # 약 30초
npx vitest run test/ui-playbar.test.ts test/ui-preview.test.ts test/ui-lens.test.ts test/ui-app.test.ts
npx vitest run test/ui-        # 화면 전체, 약 15초
npx vitest run test/server* ; npx vitest run test/core* test/data*
npm run build
```

실제 Chrome 확인(1~3단계 뒤, 4단계와 별개로 짧게):

```bash
npm run build
D=$(mktemp -d); PORT=5181 DATA_DIR=$D node --disable-warning=ExperimentalWarning server/index.ts > $D/server.log 2>&1 & echo $! > $D/server.pid
# playwright-core 스크립트(scratchpad)로: 390×844 휴대폰에서 옛 공식 그래프 스크린샷, ▶ → 재생 바, 맨 아래에서 × → 알림 위치,
# 1280×800에서 빠르게 지나친 뒤 천천히 돌아와 작은 노드 클릭 20회
kill $(cat $D/server.pid)       # 반드시 직접 끈다
```

- 콘솔 오류 0, 외부 요청은 `audio-ssl.itunes.apple.com`뿐인지 본다.
- 스크린샷은 직접 열어 본다. 확인한 것과 못 한 것을 나눠 보고한다.

---

## 9. 하지 말 것

- git 쓰기, PR 만들기.
- 포트 5173 사용, 남이 띄운 서버 끄기, 서버를 `127.0.0.1` 밖으로 열기(실제 iPhone 확인을 위해서라도).
- 묻지 않고 다운로드(Playwright 브라우저, npm 패키지).
- `safaridriver --enable`, Safari 설정 바꾸기 같은 사용자 설정 변경.
- 2.2의 앵커 밖 공유 파일 수정, 2.3 파일 수정, `src/ui/style.css` 수정.
- `test/ui-layout-phone.test.ts`의 기준(16, 0.125)이나 기존 배치 테스트 기준 완화.
- 가로가 긴 화면의 배치 바꾸기(`portrait`가 아닐 때는 지금과 같아야 한다).
- 일시정지, 음량 슬라이더, 자동 다음 곡, 미디어 키 추가(4.2에서 하지 않기로 함).
- 미리듣기나 재생 바가 들은 기록, 노래 모음 요청, 추천 계산을 바꾸게 하기.
- 브랜드 로고·아이콘, 개인정보를 코드·테스트·로그에 넣기.
- 외부 요청 간격 줄이기, 봇 차단 우회.
