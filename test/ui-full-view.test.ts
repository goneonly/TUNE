// @vitest-environment jsdom
/** 전체 보기: no lens, and only the song under the mouse grows, in its place. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { PRESS_CALM_MS } from '../src/ui/hand';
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
    // The new graph waits until the hand is calm (hand.ts).
    await wait(PRESS_CALM_MS + 200);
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
