# 3. `전체 보기`에서는 올린 노드만 크게

작성일: 2026-12-26. 적용 순서: 1 → 2 → **3** → 4 → 5 → 6.

## Sonnet에게

1. 이 문서와 저장소만으로 그대로 구현한다. 정해지지 않은 것은 없다. 코드는 동작을 확인한 시제품에서 그대로 옮긴 것이므로 고쳐 쓰지 않는다.
2. `찾을 글`은 그 파일에 **정확히 한 번** 나온다. 앞 단계부터 차례로 바꾼다. 못 찾으면 추측하지 말고, 같은 뜻의 자리를 찾아 가장 작게 고친 뒤 작업 로그에 적는다. 줄 번호는 쓰지 않는다.
3. **git 쓰기 금지**(commit, push, branch, PR). 사용자가 한다.
4. 개인정보를 요청, 로그, 코드에 넣지 않는다. 외부 요청은 호스트당 1.1초에 1번(iTunes 3.1초), 봇 차단은 우회하지 않는다. 새 의존성, 내려받기, 브랜드 로고 금지.
5. 확인용 서버는 포트 5403과 임시 `DATA_DIR`로 띄우고 그 pid만 끈다. 5173은 사용자의 것이다. 시험용 브라우저는 `--mute-audio`.

## 1. 요청과 완료 기준

사용자: "전체보기로 하면 노드를 볼때 확대 기능은 없고 해당 노드를 클릭하려고 마우스를 올릴때만 그 노드만 크기가 확대되게끔 설정해줘."

- [ ] 확대가 100%(`전체 보기`)일 때 돋보기가 없다. 다른 노드, 선, 제목이 1px도 움직이지 않는다. 버튼, 휠, `−` 어느 것으로 100%가 되어도 같다.
- [ ] 올린 노드만 제자리에서 커지고, 이웃보다 위에 그려지고, 벗어나면 돌아온다. 설명창은 그대로 나온다.
- [ ] 약 12px 옆에서도 눌린다. 커져 보이는 노드가 곧 눌리는 노드다. 가까운 두 노드 사이에서 깜빡이지 않는다.
- [ ] 처음 화면(75%)과 직접 확대한 화면의 돋보기는 그대로다.
- [ ] 터치, 키보드, 기다리는 표시, 움직임 줄이기, 100%로 들어가고 나올 때가 아래 결정대로다.
- [ ] `npm test`, `npx tsc --noEmit`, `npm run build` 통과.

## 2. 결정과 이유

| 항목 | 결정 | 이유 |
|---|---|---|
| 크기 | 지름 `max(20, d + min(0.3·d, 12))`px | 가장 작은 노드는 5px(휴대폰 2.5px)이라 배율로 정하면 여전히 작다. 20px이면 추천 노드만큼 잘 보인다. 큰 노드는 30%, 나는 12px만 커진다 |
| 테두리와 선 굵기 | 고리는 늘 4px 밖, 선 굵기 그대로 | 5배로 커지는 노드의 고리까지 5배가 되면 이웃을 덮는다 |
| 시간 | 0.12초. 움직임 줄이기면 바로 | 렌즈가 켜지는 시간과 같다 |
| 그리는 순서 | 커진 노드를 카드 층의 맨 뒤로 옮기고, 끝나면 제자리로. 포커스가 있으면 그 노드 대신 나머지를 옮긴다 | 옮긴 요소는 포커스를 잃는다 |
| 판정 | 쉬는 크기로 재고 지금 커진 노드가 3px 유리하다 | 커진 크기로 재면 가려진 옆 노드에 닿을 수 없고, 유리함이 없으면 경계에서 깜빡인다 |
| 누르는 중 흔들림 | 5px 안이면 커진 채. 끌기가 되면 줄어든다 | 누르는 순간 줄면 놓친 것처럼 보인다 |
| 키보드 | 커지지 않는다. 지금처럼 파란 테두리와 설명창. 키를 누르면 마우스로 커진 노드도 줄어든다 | 요청은 마우스다. 두 곳이 동시에 강조되면 헷갈린다 |
| 터치, 펜 | 커지지 않는다. 누르기는 지금과 같다 | 손가락이 노드를 가린다 |
| 기다리는 표시 | 깜빡이는 테두리는 커진 노드에도 그대로 | |
| 100%로 갈 때 | 목표가 1이 되는 순간 렌즈가 사라지기 시작하고, 1에 도착하면 커진다. 나올 때는 반대. 둘이 겹치는 동안은 큰 쪽 배율 | 갑자기 튀지 않는다 |
| 장면이 바뀌는 동안 | 커지지 않는다. 끝나면 마우스 아래 노드가 다시 커진다 | 움직이는 노드를 쫓지 않는다 |

## 3. 지금 있는 것

- `src/ui/lens.ts`: 렌즈 계산. 바꾸지 않는다.
- `src/ui/tree.ts`: `project()`(확대와 렌즈), `place()`(그리기), `cardNear()`(판정), `pointermove` 듣기, `step()`(프레임), `setHovered()`. `follow`/`followK`/`goal`이 목표 확대다.
- 함께 고친 버그: `step()`이 노드를 그린 **뒤** `grown`을 바꿔서, 화면이 멈춘 마지막 프레임의 노드 크기가 한 프레임 전 값이었다. 그대로 두면 100%에서 처음 마우스를 올릴 때 모든 노드가 9% 줄어든다.

공유 파일: `src/ui/tree.ts`, `src/ui/style.css`(규칙 1개), `test/ui-lens.test.ts`. `app.ts`는 건드리지 않는다.

## 4. 코드

#### 3-1. 새 파일 `src/ui/hover.ts` (전체)

````ts
/** The whole graph (전체 보기) has no lens: only the song under the mouse grows, in its place (design doc 7.6). Pure numbers; tree.ts draws. */

/** A song under the mouse is at least this wide, in px. */
export const HOVER_LEAST = 20;
/** Larger ones grow by this share, but by no more than HOVER_MOST px. */
export const HOVER_SHARE = 0.3;
export const HOVER_MOST = 12;
/** How long a song takes to grow or to go back. */
export const HOVER_MS = 120;
/** The grown song is left only when another one is nearer by this much, in px. */
export const HOVER_HOLD = 3;

/** Factor for the size of a song of this diameter (px) when it has grown completely. */
export function hoverScale(diameter: number): number {
  if (!(diameter > 0)) return 1;
  return Math.max(HOVER_LEAST, diameter + Math.min(diameter * HOVER_SHARE, HOVER_MOST)) / diameter;
}
````

#### 3-2. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  scale: number;
  inside: boolean;
  opacity: number;
  label:
````

바꿀 글:

````ts
  scale: number;
  inside: boolean;
  /** How far it has grown under the mouse in the whole view (hover.ts): 0 at rest .. 1 full size. */
  swell: number;
  opacity: number;
  label:
````

#### 3-3. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
import { boxOf, LENS_NAMES,
````

바꿀 글:

````ts
import { HOVER_HOLD, HOVER_MS, hoverScale } from './hover';
import { boxOf, LENS_NAMES,
````

#### 3-4. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
  let hovered: Card | null = null;
````

바꿀 글:

````ts
  let hovered: Card | null = null;
  /** The song drawn above the others because it grows, and the song it stands before in the reading order (null: the last one). */
  let raised: { el: SVGGElement; next: Element | null } | null = null;
````

#### 3-5. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
scale: 1, inside: false, opacity: 1,
````

바꿀 글:

````ts
scale: 1, inside: false, swell: 0, opacity: 1,
````

#### 3-6. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
    return { width: width * grown * card.scale, height: height * grown * card.scale };
  }
````

바꿀 글:

````ts
    return { width: width * grown * card.scale, height: height * grown * card.scale };
  }

  /** Width of a song without the lens and without the growth under the mouse. */
  const restWidth = (card: Card) => drawnSize(card.node, card.look, scene).width * grown;
  /** Factor of the growth under the mouse in the whole view: 1 at rest. */
  const swellOf = (card: Card) => (card.swell ? 1 + (hoverScale(restWidth(card)) - 1) * card.swell : 1);
  /** Factor of the drawn size. While the lens gives way to the growth of one song, or the other way round, the larger counts. */
  const scaleOf = (card: Card) => Math.max(card.scale, swellOf(card));
````

#### 3-7. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
      const { sx: x, sy: y } = card;
      const size = grown * card.scale;
````

바꿀 글:

````ts
      const { sx: x, sy: y } = card;
      const size = grown * scaleOf(card);
      drawRing(card);
````

#### 3-8. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  /** Decides which names are visible at this zoom, and where.
````

바꿀 글:

````ts
  /** A song that grows keeps its ring 4 px away and its lines as thin as they are: only the song itself gets larger. */
  function drawRing(card: Card): void {
    if (!card.swell && !card.el.hasAttribute('data-grown')) return;
    setAttrs(card.el, { 'data-grown': card.swell > 0 });
    const r = drawnSize(card.node, card.look, scene).width / 2 + 4 / swellOf(card);
    card.el.querySelector('.ring')?.setAttribute('r', String(Number(r.toFixed(3))));
  }

  /** Decides which names are visible at this zoom, and where.
````

#### 3-9. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  /** Sets the view without it counting as the person's own zoom. */
````

바꿀 글:

````ts
  /** The view is the whole graph, or on its way there: no lens. `there`: it has arrived, so the song under the mouse grows. */
  const isWhole = (there = false) => (follow ? followK : goal) === 1 && (!there || view.k === 1);

  /** Sets the view without it counting as the person's own zoom. */
````

#### 3-10. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  /** The song a place on the screen belongs to: the nearest one within reach, or the one whose name is there. */
````

바꿀 글:

````ts
  /**
   * The song a place on the screen belongs to: the nearest one within reach, or the one whose name is there.
   * In the whole view a grown song counts with the size it has at rest, so a neighbour that it covers can still be reached,
   * but it is given up only when another one is nearer by HOVER_HOLD: on the line between two songs nothing flickers.
   */
````

#### 3-11. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
    let distance = REACH;
    for (const card of cards.values()) {
      if (!live(card)) continue; // Not
````

바꿀 글:

````ts
    let distance = REACH;
    const large = grownCard();
    for (const card of cards.values()) {
      if (!live(card)) continue; // Not
````

#### 3-12. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
      const d = Math.hypot(dx, dy);
      if (d < distance ||
````

바꿀 글:

````ts
      const d = Math.hypot(dx, dy) - (card === large ? HOVER_HOLD : 0);
      if (d < distance ||
````

#### 3-13. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
    if (best && distance <= TOUCHING) return best;
````

바꿀 글:

````ts
    if (best && distance <= TOUCHING) return best;
    // The grown song is seen here, also where a name lies on it: what is seen is what is pressed.
    if (best && best === large && Math.hypot(clientX - area.left - best.sx, clientY - area.top - best.sy) <= (restWidth(best) * scaleOf(best)) / 2) return best;
````

#### 3-14. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
    const over = e.buttons ? null : cardAt(e);
````

바꿀 글:

````ts
    // A hand that shakes a little while it presses does not let go of the grown song.
    const large = grownCard();
    const over = e.buttons ? (large && down?.card === large ? large : null) : cardAt(e);
````

#### 3-15. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
    if (settled || (over && shownLens && strength > 0 && fromLens < LENS_RADIUS)) {
````

바꿀 글:

````ts
    if (!isWhole() && (settled || (over && shownLens && strength > 0 && fromLens < LENS_RADIUS))) {
````

#### 3-16. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
    const wantLens = mouse && pointer !== null && !keyboardOff && !clock && !dragging;
````

바꿀 글:

````ts
    const wantLens = mouse && pointer !== null && !keyboardOff && !clock && !dragging && !isWhole();
````

#### 3-17. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
    if (panned && !clock && (!busy ||
````

바꿀 글:

````ts
    // In the whole view only the song under the mouse changes, in its place.
    const target = grownCard();
    raise(target);
    for (const card of cards.values()) {
      const full = card === target ? 1 : 0;
      if (card.swell === full) continue;
      card.swell = still ? full : clamp(card.swell + (full ? dt : -dt) / HOVER_MS, 0, 1);
      busy ||= card.swell !== full;
      redraw = true;
    }

    if (panned && !clock && (!busy ||
````

#### 3-18. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
    if (redraw || panned) {
      place();
````

바꿀 글:

````ts
    // Before the songs are drawn, or the last frame of a glide would leave them with the size of the frame before.
    if (!clock && panned) grown = growth(view.k);
    if (redraw || panned) {
      place();
````

#### 3-19. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
    if (!clock && panned) grown = growth(view.k);

    if (busy)
````

바꿀 글:

````ts

    if (busy)
````

#### 3-20. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
    if (busy) raf = requestAnimationFrame(step);
    else lastFrame = 0;
````

바꿀 글:

````ts
    if (busy) wake();
    if (!raf) lastFrame = 0;
````

#### 3-21. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
  function putInReadingOrder(): void {
````

바꿀 글:

````ts
  function putInReadingOrder(): void {
    raised = null;
````

#### 3-22. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
      hideTooltip();
      place();
    })
````

바꿀 글:

````ts
      hideTooltip();
      place();
      // Into the whole view or out of it: the lens and the growth of one song take turns, also when the mouse does not move.
      if (before === 1 || view.k === 1) wake();
    })
````

#### 3-23. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
    const card = repeated || e.button !== 0
````

바꿀 글:

````ts
    // A finger covers what it presses, so nothing grows for it.
    if (e.pointerType === 'touch' && isWhole()) {
      mouse = false;
      wake();
    }
    const card = repeated || e.button !== 0
````

#### 3-24. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
  /** The song under the pointer after things moved:
````

바꿀 글:

````ts
  /** The song that grows: the one under the mouse while the whole graph is in view and stands still. */
  function grownCard(): Card | null {
    return hovered && mouse && !keyboardOff && !clock && !dragging && isWhole(true) ? hovered : null;
  }

  /** Draws a song above the others by putting it last, and the one before it back in its place in the reading order. */
  function raise(card: Card | null): void {
    const el = card?.el ?? null;
    if (el === (raised?.el ?? null)) return;
    if (raised?.el.parentNode === cardLayer) putBefore(raised.el, raised.next?.parentNode === cardLayer ? raised.next : null);
    raised = el && { el, next: el.nextElementSibling };
    if (el) putBefore(el, null);
  }

  /** Moves a song in the drawing order. The focused one stays where it is, or it would lose the focus: the others move around it. */
  function putBefore(el: SVGGElement, next: Element | null): void {
    if (el.nextElementSibling === next) return;
    if (el !== document.activeElement) {
      cardLayer.insertBefore(el, next);
      return;
    }
    const order = [...cardLayer.children].filter((other) => other !== el);
    const at = next ? order.indexOf(next) : order.length;
    el.before(...order.slice(0, at));
    el.after(...order.slice(at));
  }

  /** The song under the pointer after things moved:
````

#### 3-25. 바꾸기 `src/ui/tree.ts` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````ts
      hovered = card;
      setAttrs(canvas,
````

바꿀 글:

````ts
      hovered = card;
      if (isWhole()) wake();
      setAttrs(canvas,
````

#### 3-26. 바꾸기 `src/ui/tree.ts`

찾을 글:

````ts
    const gap = sizeOf(card).height / 2 + 10;
````

바꿀 글:

````ts
    // Beside the size the song will have, so that the tooltip does not move while the song grows.
    const full = card === grownCard() ? restWidth(card) * hoverScale(restWidth(card)) : 0;
    const gap = Math.max(sizeOf(card).height, full) / 2 + 10;
````

#### 3-27. 바꾸기 `src/ui/style.css`

찾을 글:

````css
.card[data-pressed] .ring { stroke: var(--ink); stroke-width: 2.5; }
````

바꿀 글:

````css
.card[data-pressed] .ring { stroke: var(--ink); stroke-width: 2.5; }
/* Under the mouse in the whole view a small song grows several times: its lines stay as thin as they are. */
.card[data-grown] circle { vector-effect: non-scaling-stroke; }
````

## 5. 테스트

바뀌는 기존 테스트: `test/ui-lens.test.ts`의 도우미 `standStill` 하나(렌즈를 100%가 아니라 직접 확대한 화면에서 확인한다). 시제품(1·2·4번 위에 적용) 결과: 1298개 통과.

#### 3-28. 새 파일 `test/ui-full-view.test.ts` (전체)

````ts
// @vitest-environment jsdom
/** 전체 보기: no lens, and only the song under the mouse grows, in its place. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { HOVER_LEAST, HOVER_MOST, HOVER_MS, HOVER_SHARE, hoverScale } from '../src/ui/hover';
import type { Scene, SceneNode } from '../src/ui/select';
import { createTree, HOME_SHARE, type Motion } from '../src/ui/tree';
import { $, all, byText, card, S, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const canvas = () => $<SVGSVGElement>('svg.tree');
const zoomOf = () => (canvas() as unknown as { __zoom: { k: number } }).__zoom.k;
const pointer = (type: string, x: number, y: number, pointerType = 'mouse', init: MouseEventInit = {}, target: Element = canvas()) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
};
const wheel = (deltaY: number, x = 450, y = 300) => canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, clientX: x, clientY: y }));
const transform = (id: string) => card(id).getAttribute('transform')!;
const place = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(transform(id))!.slice(1).map(Number) as [number, number];
const scale = (id: string) => Number(/scale\(([\d.]+)\)/.exec(transform(id))?.[1] ?? 1);
const grown = () => all('.card[data-grown]').map((c) => c.dataset.key!);
const order = () => all('.card').map((c) => c.dataset.key!);
/** Everything that is drawn, without the song itself. */
const rest = (id: string) => [
  ...all('.card').filter((c) => c.dataset.key !== id).map((c) => `${c.dataset.key} ${c.getAttribute('transform')}`).sort(),
  ...all('.edge').map((e) => ['data-child', 'x1', 'y1', 'x2', 'y2'].map((a) => e.getAttribute(a)).join()).sort(),
  ...all('.label:not(.lens-name)').map((l) => `${l.dataset.key} ${l.getAttribute('transform')} ${l.getAttribute('display')}`).sort(),
];

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the size of the song under the mouse', () => {
  it('makes the smallest songs clearly visible and the large ones a little larger', () => {
    for (const d of [2.5, 3.5, 5, 8, 13]) expect(d * hoverScale(d)).toBeCloseTo(HOVER_LEAST);
    expect(20 * hoverScale(20)).toBeCloseTo(20 * (1 + HOVER_SHARE));
    expect(64 * hoverScale(64)).toBeCloseTo(64 + HOVER_MOST);
    expect(hoverScale(0)).toBe(1);
    for (let d = 1; d < 80; d++) expect(hoverScale(d)).toBeGreaterThan(1);
  });
});

describe('the whole app in 전체 보기', () => {
  const open = async (reduced = true) => {
    await startSignedUp([], reduced);
    byText('전체 보기').click();
    await wait(1500);
    expect(zoomOf()).toBe(1);
  };

  it('grows only the song under the mouse; nothing else moves, and it goes back when left', async () => {
    await open();
    const before = rest(S.s07);
    const reading = order();
    const [x, y] = place(S.s07);
    pointer('pointermove', x, y);
    await wait(50);
    expect(grown()).toEqual([S.s07]);
    expect(place(S.s07)).toEqual([x, y]);
    expect(scale(S.s07)).toBeGreaterThan(1.25);
    expect(rest(S.s07)).toEqual(before);
    // It lies above its neighbours, has its tooltip, and there are no names of the lens.
    expect(order().at(-1)).toBe(S.s07);
    expect($('.tooltip').hidden).toBe(false);
    expect(all('.lens-name').filter((el) => el.getAttribute('display') !== 'none')).toHaveLength(0);
    pointer('pointerleave', 0, 0);
    await wait(50);
    expect(grown()).toEqual([]);
    expect(scale(S.s07)).toBe(1);
    expect(rest(S.s07)).toEqual(before);
    expect(order()).toEqual(reading);
    expect($('.tooltip').hidden).toBe(true);
  });

  it('a press beside a small song, within 12 px, still gets it', async () => {
    await open();
    const half = Number(card(S.s07).querySelector('.box')!.getAttribute('r'));
    const [x, y] = place(S.s07);
    const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx! * (half + 11), y + dy! * (half + 11)] as const)
      .find(([px, py]) => order().every((id) => id === S.s07 || Math.hypot(place(id)[0] - px, place(id)[1] - py) > (id === ME ? 60 : 30)))!;
    pointer('pointermove', ...beside);
    await wait(50);
    expect(grown()).toEqual([S.s07]);
    pointer('pointerdown', ...beside);
    pointer('pointerup', ...beside);
    await wait(50);
    expect(stored().history).toEqual([S.s07]);
  });

  it('stays the whole view after a listen; the pressed song is marked, and the song under the mouse grows again', async () => {
    await open(false);
    document.elementFromPoint = () => canvas();
    const at = place(S.s07);
    pointer('pointermove', ...at);
    await wait(300);
    pointer('pointerdown', ...at);
    pointer('pointerup', ...at);
    await wait(100);
    expect(card(S.s07).hasAttribute('data-pending')).toBe(true);
    expect(grown()).toEqual([S.s07]);
    await wait(700);
    // The songs are on their way to their new places: nothing is grown meanwhile.
    expect(grown()).toEqual([]);
    await wait(3000);
    expect(zoomOf()).toBe(1);
    const over = card(order().at(-1)!).hasAttribute('data-hover');
    expect(grown().length).toBe(over ? 1 : 0);
    Reflect.deleteProperty(document, 'elementFromPoint');
  });
});

describe('the tree on its own', () => {
  const node = (id: string, x: number, y: number): SceneNode => ({
    id, x, y, latest: false, heard: false, role: id === ME ? 'me' : 'song', rank: null, taste: false, depth: id === ME ? 0 : 1,
    parent: id === ME ? null : ME, dashed: false, origin: id === ME ? null : 'taste', weight: 0.5, closeness: 0, room: 0.7, onPath: false,
  });
  const scene = (...nodes: SceneNode[]): Scene => ({ width: 900, height: 600, nodes: [node(ME, 450, 300), ...nodes] });
  const pressed: string[] = [];
  const make = async (nodes: SceneNode[], { reduced = true, whole = true, motion = 'none' as Motion } = {}) => {
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
    const tree = createTree({
      song: (id) => ({ id, title: id, artist: '가수' }), name: () => '지원', reason: () => null,
      onPress: (id) => { pressed.push(id); }, onResize: () => {}, isNarrow: () => false,
    });
    pressed.length = 0;
    document.body.replaceChildren(tree.el, tree.controls);
    tree.update(scene(...nodes), motion);
    await wait(0);
    if (whole) byText('전체 보기').click();
    await wait(1500);
    return tree;
  };

  it('grows and shrinks smoothly, and at once with reduced motion', async () => {
    await make([node('a', 200, 200)], { reduced: false });
    pointer('pointermove', 200, 200);
    await wait(HOVER_MS / 2);
    const half = scale('a');
    expect(half).toBeGreaterThan(1.2);
    await wait(HOVER_MS);
    const full = scale('a');
    expect(half).toBeLessThan(full - 0.5);
    expect(3.5 * full).toBeCloseTo(HOVER_LEAST, 1);
    // The ring stays 4 px outside the song.
    expect((Number(card('a').querySelector('.ring')!.getAttribute('r')) - 3.5 / 2) * full).toBeCloseTo(4, 1);
    pointer('pointermove', 700, 500);
    await wait(HOVER_MS / 2);
    expect(scale('a')).toBeLessThan(full - 0.5);
    expect(scale('a')).toBeGreaterThan(1);
    await wait(HOVER_MS);
    expect(scale('a')).toBe(1);
    expect(Number(card('a').querySelector('.ring')!.getAttribute('r'))).toBeCloseTo(3.5 / 2 + 4);

    await make([node('a', 200, 200)], { reduced: true });
    pointer('pointermove', 200, 200);
    await wait(20);
    expect(3.5 * scale('a')).toBeCloseTo(HOVER_LEAST, 1);
  });

  it('two close neighbours: both can be reached, one change on the way, and what is grown is what is pressed', async () => {
    await make([node('a', 200, 200), node('b', 207, 200)]);
    const seen: string[] = [];
    for (let x = 190; x <= 217; x += 0.5) {
      pointer('pointermove', x, 200);
      await wait(20);
      expect(grown()).toHaveLength(1);
      seen.push(grown()[0]!);
      pointer('pointerdown', x, 200);
      pointer('pointerup', x, 200);
      expect(pressed.at(-1) ?? grown()[0]).toBe(grown()[0]);
      pressed.length = 0;
      await wait(600);
    }
    expect(seen.filter((id, i) => i && id !== seen[i - 1])).toEqual(['b']);
    // An unsteady hand on the line between them changes nothing.
    const now = grown()[0];
    const back: string[] = [];
    for (let i = 0; i < 20; i++) {
      pointer('pointermove', 203.5 + (i % 2 ? 1 : -1), 200);
      await wait(20);
      back.push(grown()[0]!);
    }
    expect(new Set(back)).toEqual(new Set([now]));
    // The other one, although the grown song covers it, comes when the mouse gets to it.
    pointer('pointermove', 200, 200);
    await wait(20);
    expect(grown()).toEqual(['a']);
  });

  it('a hand that shakes while it presses keeps the song; a drag lets go of it', async () => {
    await make([node('a', 200, 200)]);
    pointer('pointermove', 200, 200);
    await wait(20);
    pointer('pointerdown', 200, 200);
    pointer('pointermove', 203, 200, 'mouse', { buttons: 1 });
    await wait(20);
    expect(grown()).toEqual(['a']);
    pointer('pointermove', 230, 200, 'mouse', { buttons: 1 });
    pointer('pointermove', 240, 200, 'mouse', { buttons: 1 });
    await wait(20);
    expect(grown()).toEqual([]);
    pointer('pointerup', 240, 200);
    expect(pressed).toEqual([]);
  });

  it('the wheel brings the lens back and takes the growth away, and the other way round, without a mouse move', async () => {
    await make([node('a', 200, 200), node('b', 240, 200)], { reduced: false });
    pointer('pointermove', 200, 200);
    await wait(500);
    expect(grown()).toEqual(['a']);
    expect(place('b')).toEqual([240, 200]);
    wheel(-200, 200, 200);
    await wait(500);
    expect(zoomOf()).toBeGreaterThan(1);
    expect(grown()).toEqual([]);
    // The lens pushes the neighbour further away than the zoom alone does.
    expect(place('b')[0]).toBeGreaterThan(200 + 40 * zoomOf() + 5);
    wheel(2000, 200, 200);
    await wait(500);
    expect(zoomOf()).toBe(1);
    expect(place('b')).toEqual([240, 200]);
    expect(grown()).toEqual(['a']);
  });

  it('− down to the whole graph counts as well; the first view and a zoom of the person keep the lens', async () => {
    await make([node('a', 200, 200), node('b', 240, 200)], { whole: false });
    expect(zoomOf()).toBeCloseTo(1 / HOME_SHARE);
    // The view that follows the mouse shows the place of the graph that the mouse points at.
    pointer('pointermove', 200, 200);
    await wait(1500);
    expect(grown()).toEqual([]);
    // The lens is at work: the two songs are further apart than the zoom alone puts them.
    expect(place('b')[0] - place('a')[0]).toBeGreaterThan(40 * zoomOf() * 1.2);
    byText('−').click();
    await wait(500);
    expect(zoomOf()).toBe(1);
    pointer('pointermove', 200, 200);
    await wait(50);
    expect(grown()).toEqual(['a']);
    expect(place('b')).toEqual([240, 200]);
  });

  it('the keyboard takes over: nothing is grown, the focus and its ring stay, also on the song under the mouse', async () => {
    await make([node('a', 200, 200), node('b', 240, 200), node('c', 300, 260)]);
    card('a').focus();
    pointer('pointermove', 200, 200);
    await wait(20);
    // Drawn last, without losing the focus.
    expect(order().at(-1)).toBe('a');
    expect(document.activeElement).toBe(card('a'));
    expect(grown()).toEqual(['a']);
    card('a').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await wait(20);
    expect(grown()).toEqual([]);
    expect(order()).toEqual([ME, 'a', 'b', 'c']);
    expect(document.activeElement).not.toBe(document.body);
    expect(scale(document.activeElement!.getAttribute('data-key')!)).toBe(1);
    const focused = document.activeElement!;
    focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(pressed).toEqual([focused.getAttribute('data-key')]);
  });

  it('a finger presses within reach and nothing grows, also where a mouse was before', async () => {
    await make([node('a', 200, 200), node('b', 400, 200)]);
    pointer('pointermove', 200, 200);
    await wait(20);
    expect(grown()).toEqual(['a']);
    pointer('pointerdown', 408, 200, 'touch');
    pointer('pointerup', 408, 200, 'touch');
    await wait(20);
    expect(pressed).toEqual(['b']);
    expect(grown()).toEqual([]);
  });
});
````

#### 3-29. 바꾸기 `test/ui-lens.test.ts`

찾을 글:

````ts
  /** The whole graph stands still, so that a place on the screen stays a place of the same song. */
  const standStill = async () => {
    byText('전체 보기').click();
    await wait(100);
  };

````

바꿀 글:

````ts
  /** A zoom of the person's own stands still, so that a place on the screen stays a place of the same song. (전체 보기 has no lens: ui-full-view.test.ts.) */
  const standStill = async () => {
    $('svg.tree').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 30, clientX: W / 2, clientY: H / 2 }));
    await wait(100);
    expect(zoomOf().k).toBeGreaterThan(1.05);
  };

````

## 6. 문서

#### 3-30. 바꾸기 `docs/user-guide.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- **돋보기.** 마우스 주변
````

바꿀 글:

````md
- **전체 보기에서는 돋보기가 없습니다.** `전체 보기`(확대 100%)에서는 마우스를 올린 노래 하나만 제자리에서 커지고(가장 작은 노래도 지름 20px), 다른 노래, 선, 제목은 움직이지 않습니다. 벗어나면 0.12초 동안 원래 크기로 돌아갑니다. 커진 노래가 눌리는 노래이고, 약 12px 옆을 눌러도 됩니다. 키보드와 손가락으로는 커지지 않습니다. 처음의 75% 화면과 직접 확대한 화면은 아래의 돋보기를 씁니다.
- **돋보기.** 마우스 주변
````

#### 3-31. 바꾸기 `docs/2026-12-26-live-catalog-design.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- **휴대폰 배치 (구현 메모):**
````

바꿀 글:

````md
- **`전체 보기`의 마우스 (구현 메모):** 목표 확대가 1이면(`isWhole()`) 렌즈를 끄고, 1에 도착하면 마우스 아래 노래 하나만 커진다(`grownCard()`, 크기는 `src/ui/hover.ts`: 지름 `max(20, d + min(0.3d, 12))` px, 0.12초). 그 노래는 맨 위에 그린다. 판정은 쉬는 크기로 재되 지금 커진 노래가 3px 유리하다(`HOVER_HOLD`): 가려진 옆 노래에도 닿을 수 있고 경계에서 깜빡이지 않는다. 터치, 키보드, 끌기, 장면이 바뀌는 동안에는 커지지 않는다. 움직임 줄이기면 바로 커진다.
- **휴대폰 배치 (구현 메모):**
````

#### 3-32. 바꾸기 `docs/backlog.md` (줄의 일부다. 앞뒤 글자는 그대로 둔다)

찾을 글:

````md
- **`전체 보기`에서는 돋보기 끄고 올린 노드만 크게** (2026-12-26 요청).
````

바꿀 글:

````md
- **`전체 보기`에서는 돋보기 끄고 올린 노드만 크게** (2026-12-26 요청, **완료**: `src/ui/hover.ts`, 지시서 `docs/impl/v2/3-fullview-hover.md`).
````

#### 3-33. 맨 끝에 덧붙이기 `docs/2026-12-26-work-log.md`

앞에 빈 줄, `---`, 빈 줄을 하나씩 둔다.

````md
## 전체 보기에서 올린 노래만 크게 (2026-12-26)

- **바꾼 것:** `전체 보기`(확대 1)에서는 렌즈가 꺼지고 마우스를 올린 노래만 제자리에서 커진다. `src/ui/hover.ts`(크기), `src/ui/tree.ts`(`isWhole`, `grownCard`, `raise`, `step`), `src/ui/style.css`(선 굵기 유지).
- **함께 고친 것:** 화면이 미끄러지다 멈춘 마지막 프레임에서 노래 크기가 한 프레임 전 값으로 남던 것.
- **테스트:** 새 `test/ui-full-view.test.ts`. `test/ui-lens.test.ts`의 렌즈 테스트 2개는 `전체 보기` 대신 직접 확대한 화면에서 확인한다.
````

## 7. 확인

```bash
npx tsc --noEmit && npm test && npm run build
DATA_DIR=$(mktemp -d) PORT=5403 npm start   # 다른 터미널에서 http://127.0.0.1:5403
```

- 가입 → `전체 보기` → 회색 노드에 마우스: 그 노드만 약 20px로 커지고 나머지는 멈춰 있다. 옆 노드로 옮기면 하나씩만 커진다. 누르면 그 노래가 기록된다.
- 휠로 확대: 돋보기가 돌아온다. 다시 끝까지 축소: 돋보기가 사라진다.
- 시제품을 Chrome과 WebKit(1280×800)에서 확인한 값: 노드 151개를 모두 올려 봄, 잘못 커진 것 0, 다른 것이 움직인 것 0, 콘솔 오류 0.
- `random tastes, histories and settings stay consistent`와 `is fast enough`는 컴퓨터가 바쁘면 시간 초과로 실패할 수 있다. 그 파일만 다시 돌려 본다.

## 8. 하지 말 것

렌즈의 값이나 75% 화면을 바꾸지 않는다. `Card`를 복제해 그리지 않는다. `cardNear`를 커진 크기로 재지 않는다.

## 9. 알려진 한계

커진 노드가 20px 안의 이웃과 제목 일부를 잠깐 가린다. 휴대폰에서 자주 생긴다(1280에서 가장 가까운 두 노드는 13px 안팎). 이웃 쪽으로 움직이면 그 노드가 커진다.
