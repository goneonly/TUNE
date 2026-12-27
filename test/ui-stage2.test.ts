// @vitest-environment jsdom
/** The second round of fixes: 전체 보기 stays through every change, marks for recommendations outside the view, two close songs by finger. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { MARK_GAP, MARK_INSET, marksFor } from '../src/ui/off-screen';
import type { Scene, SceneNode } from '../src/ui/select';
import { createTree } from '../src/ui/tree';
import { $, all, byText, startSignedUp, S, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const zoomOf = () => ($<SVGSVGElement>('svg.tree') as unknown as { __zoom: { k: number } }).__zoom.k;
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('marks for songs outside the view', () => {
  const view = { width: 400, height: 300 };
  const at = (id: string, x: number, y: number, r = 10) => ({ id, x, y, r });

  it('a song in the view, even in part, has none', () => {
    expect(marksFor([at('a', 200, 150), at('b', -5, 20), at('c', 405, 299)], view)).toEqual([]);
  });

  it('stands at the edge on the way to the song and points to it', () => {
    const [right] = marksFor([at('a', 900, 150)], view);
    expect(right).toMatchObject({ x: 400 - MARK_INSET, y: 150, angle: 0 });
    const [up] = marksFor([at('a', 200, -500)], view);
    expect(up).toMatchObject({ x: 200, y: MARK_INSET, angle: -90 });
    const [corner] = marksFor([at('a', -9000, 9000)], view);
    expect(corner!.y).toBeCloseTo(300 - MARK_INSET);
    expect(corner!.angle).toBeCloseTo(136.1, 1);
  });

  it('five in one direction do not cover each other and stay at the edge', () => {
    const marks = marksFor([0, 1, 2, 3, 4].map((i) => at(`s${i}`, 900 + i, 150 + i)), view);
    expect(marks).toHaveLength(5);
    marks.forEach((a, i) => marks.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBeGreaterThan(MARK_GAP - 1)));
    for (const { x, y } of marks) expect([MARK_INSET, view.width - MARK_INSET].some((e) => Math.abs(e - x) < 0.01) || [MARK_INSET, view.height - MARK_INSET].some((e) => Math.abs(e - y) < 0.01)).toBe(true);
  });
});

const node = (id: string, x: number, y: number, more: Partial<SceneNode> = {}): SceneNode => ({
  id, parent: id === ME ? null : ME, role: id === ME ? 'me' : 'song', rank: null, taste: false, heard: false, latest: false, onPath: false, weight: 1, dashed: false,
  origin: null, depth: id === ME ? 0 : 1, closeness: 0.5, room: 1, x, y, ...more,
});
function tree(nodes: SceneNode[]) {
  const pressed: string[] = [];
  const t = createTree({
    song: (id) => ({ id, title: `곡 ${id}`, artist: '가수' }), name: () => '나', reason: () => null, onPress: (id) => pressed.push(id), onResize: () => {}, isNarrow: () => false,
  });
  document.body.append(t.el, t.controls);
  const scene: Scene = { nodes, width: 800, height: 600 };
  t.update(scene, 'none');
  return { t, scene, pressed };
}
const button = (label: string) => all('.zoom button').find((b) => b.getAttribute('aria-label') === label)!;

describe('the marks on the graph', () => {
  it('come when a zoom leaves a recommendation outside, and lead to it at the same ratio', async () => {
    // Without motion: d3 has a clock of its own, which the fake timers do not turn.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: /reduced-motion/.test(query), addEventListener() {}, removeEventListener() {} }));
    tree([node(ME, 400, 300), node('far', 40, 40, { role: 'rec', rank: 2 }), node('near', 420, 320, { role: 'rec', rank: 1 })]);
    expect(all('.off-screen button')).toHaveLength(0);
    button('확대').click();
    button('확대').click();
    await wait(600);
    const marks = all('.off-screen button');
    expect(marks.map((m) => m.dataset.key)).toEqual(['far']);
    expect(marks[0]!.title).toContain('추천 2위');
    const k = zoomOf();
    marks[0]!.click();
    await wait(600);
    expect(zoomOf()).toBeCloseTo(k);
    expect(all('.off-screen button').map((m) => m.dataset.key)).not.toContain('far');
    button('전체 보기').click();
    await wait(1500);
    expect(all('.off-screen button')).toHaveLength(0);
  });
});

describe('전체 보기 stays', () => {
  it('when another scene comes that is no listen; from any other view the first view comes back', async () => {
    const { t, scene } = tree([node(ME, 400, 300), node('a', 100, 100)]);
    button('전체 보기').click();
    await wait(1500);
    t.update({ ...scene, width: 700 }, 'none');
    expect(zoomOf()).toBe(1);
    t.update(scene, 'adjust');
    await wait(1500);
    expect(zoomOf()).toBe(1);
    button('확대').click();
    await wait(600);
    t.update(scene, 'none');
    expect(zoomOf()).toBeCloseTo(4 / 3, 2);
  });

  it('but a graph that grows for the first time starts with the first view', async () => {
    const { t, scene } = tree([node(ME, 400, 300), node('a', 100, 100)]);
    button('전체 보기').click();
    await wait(1500);
    t.update(scene, 'grow');
    await wait(4000);
    expect(zoomOf()).toBeCloseTo(4 / 3, 2);
  });

  it('through 옛 공식과 비교 in the app', async () => {
    await startSignedUp([S.s07], true);
    byText('전체 보기').click();
    await wait(1500);
    const old = all('button').find((b) => /옛 공식/.test(b.textContent ?? ''));
    expect(old).toBeDefined();
    old!.click();
    await wait(1500);
    expect(zoomOf()).toBe(1);
  });
});

describe('two taps of a finger', () => {
  const tap = (el: Element, x: number, y: number) => {
    for (const type of ['pointerdown', 'pointerup', 'click']) {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      Object.defineProperty(e, 'pointerType', { value: 'touch' });
      el.dispatchEvent(e);
    }
  };
  const open = () => tree([node(ME, 400, 300), node('a', 100, 100), node('b', 118, 100)]);
  const el = (id: string) => $(`.card[data-key="${id}"]`);

  it('on two songs 18 px apart count for both', async () => {
    const { pressed } = open();
    tap(el('a'), 100, 100);
    await wait(200);
    tap(el('b'), 118, 100);
    expect(pressed).toEqual(['a', 'b']);
  });

  it('on the same song, or nearly the same place, stay one', async () => {
    const { pressed } = open();
    tap(el('a'), 100, 100);
    await wait(200);
    tap(el('a'), 115, 100);
    expect(pressed).toEqual(['a']);
    await wait(1000);
    tap(el('a'), 104, 100);
    await wait(200);
    tap(el('b'), 112, 100);
    expect(pressed).toEqual(['a', 'a']);
  });
});
