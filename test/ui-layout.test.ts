import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, GENRES, ME } from '../src/core';
import type { Dataset, Strength, Taste } from '../src/core';
import { mainArtists } from './artists';
import data from './fixtures/songs.json';
import { layoutTree, placeLabels, type LabelRequest, type LayoutNode, type Point, type Size } from '../src/ui/layout';
import { buildScene, drawnSize, type Scene } from '../src/ui/select';

const VIEW = { width: 904, height: 687 };
const VIEWS = [VIEW, { width: 1544, height: 967 }, { width: 904, height: 400 }, { width: 768, height: 620 }, { width: 390, height: 620 }];
/** A grey song as drawn. */
const NODE = { width: 14, height: 5 };

type Box = Point & Size;
const overlap = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 - 1e-6 && Math.abs(a.y - b.y) < (a.height + b.height) / 2 - 1e-6;
const inside = (a: Box, view: Size, margin = 0) =>
  a.x - a.width / 2 >= margin - 1e-6 && a.x + a.width / 2 <= view.width - margin + 1e-6
  && a.y - a.height / 2 >= margin - 1e-6 && a.y + a.height / 2 <= view.height - margin + 1e-6;

function pairs<T>(items: readonly T[], test: (a: T, b: T) => boolean): number {
  let count = 0;
  items.forEach((a, i) => { for (const b of items.slice(i + 1)) if (test(a, b)) count++; });
  return count;
}

function crossings(nodes: readonly LayoutNode[], at: ReadonlyMap<string, Point>): number {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const lines = nodes.filter((n) => n.parent !== null).map((n) => [at.get(n.parent!)!, at.get(n.id)!] as const);
  return pairs(lines, ([a, b], [c, d]) =>
    a !== c && a !== d && b !== c && b !== d && side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b));
}

/** Whether the line from p to q runs through a box. */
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

type SizeOf = (id: string) => Size;

/** Pairs of a line and a node that it does not belong to, but touches or nearly touches. */
function covered(nodes: readonly LayoutNode[], at: ReadonlyMap<string, Point>, sizeOf: SizeOf, clearance: number): string[] {
  return nodes.filter((n) => n.parent !== null).flatMap((n) => nodes
    .filter(({ id }) => id !== n.id && id !== n.parent)
    .filter(({ id }) => {
      const { width, height } = sizeOf(id);
      return hits(at.get(n.parent!)!, at.get(n.id)!, { ...at.get(id)!, width: width + 2 * clearance, height: height + 2 * clearance });
    })
    .map(({ id }) => `${n.parent} - ${n.id} over ${id}`));
}

function check(nodes: readonly LayoutNode[], root: string, view: Size, sizeOf: SizeOf = () => NODE, at = layoutTree(nodes, root, view, sizeOf)): Map<string, Point> {
  expect([...at.keys()].sort()).toEqual(nodes.map((n) => n.id).sort());
  for (const p of at.values()) expect(inside({ ...p, width: 0, height: 0 }, view, 24)).toBe(true);
  expect(pairs([...at].map(([id, p]) => ({ ...p, ...sizeOf(id) })), overlap)).toBe(0);
  expect(crossings(nodes, at)).toBe(0);
  expect(covered(nodes, at, sizeOf, 1)).toEqual([]);
  return at;
}

const recommender = createRecommender(data as Dataset);
const ids = [...recommender.songs.keys()];
let seed = 7;
const random = () => (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
const any = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
const strength = () => (random() < 0.5 ? 1 : 2) as Strength;
const artists = mainArtists(data as Dataset).map((a) => a.id);
/** From one genre to twelve genres and twelve artists, and from no listens to a full history. */
const people = Array.from({ length: 24 }, (_, i): { taste: Taste; history: string[] } => ({
  taste: {
    genres: i % 6 === 5 ? Object.fromEntries(GENRES.map((g) => [g.id, 1 as const])) : { [any(GENRES).id]: strength(), [any(GENRES).id]: strength() },
    artists: Object.fromEntries(Array.from({ length: i % 6 === 5 ? 12 : i % 3 }, () => [any(artists), strength()])),
    eras: [],
  },
  history: Array.from({ length: [0, 1, 5, 20, 45, 100][Math.floor(i / 4)]! }, () => any(ids)),
}));
const real = people.flatMap(({ taste, history }) => [
  { history, result: recommender.recommend(taste, history, DEFAULT_SETTINGS) },
  ...(history.length ? [{ history, result: recommender.recommendOld(history) }] : []),
]);
type Case = (typeof real)[number];

const done = new Map<string, Scene>();
/** Every arrangement is calculated once and used by several tests. */
function drawn(item: Case, view: Size) {
  const key = `${real.indexOf(item)} ${view.width}x${view.height}`;
  if (!done.has(key)) done.set(key, buildScene(item.result, item.history, view));
  const { nodes } = done.get(key)!;
  const sizes = new Map(nodes.map((n) => [n.id, drawnSize(n, n.role, view)]));
  return { nodes, at: new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y }])), sizeOf: (id: string) => sizes.get(id)! };
}

describe('layoutTree', () => {
  it('gets trees with many songs around me', () => {
    const children = real.map(({ result }) => [...result.tree.values()].filter((n) => n.parent === ME).length);
    expect(Math.max(...children)).toBeGreaterThan(50);
    expect(Math.max(...real.map(({ result }) => result.tasteSongs.length))).toBeGreaterThanOrEqual(18);
  });

  it.each(VIEWS)('draws real trees around me without crossings, overlaps or lines behind other songs at $width x $height', (view) => {
    for (const item of real) {
      const { nodes, at, sizeOf } = drawn(item, view);
      check(nodes, ME, view, sizeOf, at);
      expect(Math.abs(at.get(ME)!.x / view.width - 0.5)).toBeLessThan(0.25);
      expect(Math.abs(at.get(ME)!.y / view.height - 0.5)).toBeLessThan(0.25);
    }
  }, 30_000);

  it('gives the same result for the same input', () => {
    const { nodes } = drawn(real[0]!, VIEW);
    expect(layoutTree(nodes, ME, VIEW)).toEqual(layoutTree(nodes, ME, VIEW));
  });

  it('uses the whole view, also a wide one', () => {
    for (const view of VIEWS) {
      const points = [...drawn(real[0]!, view).at.values()];
      const span = (of: number[]) => Math.max(...of) - Math.min(...of);
      expect(span(points.map((p) => p.x))).toBeGreaterThan((view.width - 48) * 0.8);
      expect(span(points.map((p) => p.y))).toBeGreaterThan((view.height - 48) * 0.8);
    }
  });

  it('handles tiny trees, chains, stars and an empty list', () => {
    const chain = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, parent: i ? `n${i - 1}` : null }));
    const star = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, parent: i ? 'n0' : null }));
    expect(layoutTree([], 'n0', VIEW).size).toBe(0);
    expect(layoutTree(chain(1), 'n0', VIEW).get('n0')).toEqual({ x: VIEW.width / 2, y: VIEW.height / 2 });
    for (const view of VIEWS) for (const nodes of [chain(2), chain(8), chain(60), star(3), star(40)]) check(nodes, 'n0', view);
  });

  it('does not depend on parents being listed first', () => {
    check([{ id: 'c', parent: 'b' }, { id: 'b', parent: 'a' }, { id: 'a', parent: null }], 'a', VIEW);
  });

  it('survives a view without any room', () => {
    for (const p of layoutTree(drawn(real[0]!, VIEW).nodes, ME, { width: 0, height: 0 }).values()) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
  });
});

describe('placeLabels', () => {
  const size = (i: number, most = 180) => ({ width: Math.min(most, 60 + ((i * 47) % 121)), height: 28 });
  const place = (labels: LabelRequest[], at: ReadonlyMap<string, Point>, view: Size, sizeOf: SizeOf = () => NODE, links: [string, string][] = []) => {
    const found = placeLabels(labels, at, sizeOf, view, links);
    return labels.filter((l) => found.has(l.id)).map((l) => ({ ...l, ...found.get(l.id)! }));
  };
  const gap = (a: Box, b: Box) => Math.hypot(
    Math.max(0, Math.abs(a.x - b.x) - (a.width + b.width) / 2), Math.max(0, Math.abs(a.y - b.y) - (a.height + b.height) / 2),
  );

  it.each(VIEWS)('puts names closest to their own songs at $width x $height', (view) => {
    let hidden = 0;
    let wanted = 0;
    let covering = 0;
    for (const item of real) {
      const { nodes, at, sizeOf } = drawn(item, view);
      const ids = [...item.history.slice(-1), ...item.result.recommendations.map((r) => r.id)];
      const links = nodes.flatMap(({ id, parent }): [string, string][] => (parent === null ? [] : [[parent, id]]));
      const boxes = place(ids.map((id, i) => ({ id, ...size(i, view.width < 900 ? 104 : 168) })), at, view, sizeOf, links);
      expect(pairs(boxes, overlap)).toBe(0);
      for (const box of boxes) {
        expect(inside(box, view)).toBe(true);
        const own = gap(box, { ...at.get(box.id)!, ...sizeOf(box.id) });
        expect(own).toBeLessThanOrEqual(20);
        for (const id of [ME, ...ids]) if (id !== box.id) expect(gap(box, { ...at.get(id)!, ...sizeOf(id) })).toBeGreaterThan(own);
        covering += [...at].filter(([id, p]) => overlap(box, { ...p, ...sizeOf(id) })).length;
      }
      wanted += ids.length;
      hidden += ids.length - boxes.length;
    }
    const crowded = view.width < 400 || view.height < 500;
    expect(hidden / wanted).toBeLessThan(crowded ? 0.15 : 0.04);
    expect(covering / wanted).toBeLessThan(crowded ? 0.95 : 0.15); // 0.91 on Linux, a little less on a Mac
  }, 30_000);

  it('keeps 25 labels apart', () => {
    let count = 0;
    for (const item of real) {
      const { at } = drawn(item, VIEW);
      const boxes = place([...at.keys()].slice(1, 26).map((id, i) => ({ id, ...size(i) })), at, VIEW);
      count += boxes.length;
      expect(pairs(boxes, overlap)).toBe(0);
      for (const box of boxes) expect(inside(box, VIEW)).toBe(true);
    }
    expect(count / real.length).toBeGreaterThan(15);
  });

  it('avoids lines where it can', () => {
    const at = new Map([['a', { x: 470, y: 300 }], ['up', { x: 470, y: 100 }], ['down', { x: 470, y: 500 }], ['left', { x: 100, y: 300 }]]);
    const links: [string, string][] = [['a', 'up'], ['a', 'down'], ['a', 'left']];
    const [box] = place([{ id: 'a', width: 100, height: 28 }], at, VIEW, () => NODE, links);
    for (const [from, to] of links) expect(hits(at.get(from)!, at.get(to)!, box!)).toBe(false);
  });

  it('leaves out a label that could only stand nearer to another song', () => {
    const crowd = new Map([['a', { x: 100, y: 100 }]]);
    for (let i = 0; i < 24; i++) crowd.set(`b${i}`, { x: 100 + 30 * Math.cos((i * Math.PI) / 12), y: 100 + 20 * Math.sin((i * Math.PI) / 12) });
    const large = () => ({ width: 22, height: 14 });
    const label = (id: string) => ({ id, width: 80, height: 28 });
    expect(place([label('far'), label('a')], new Map([...crowd, ['far', { x: 600, y: 400 }]]), VIEW, large).map((l) => l.id)).toEqual(['far']);
  });

  it('stays inside the view for a song in the corner', () => {
    const [box] = place([{ id: 'a', width: 180, height: 28 }], new Map([['a', { x: 10, y: 5 }]]), VIEW);
    expect(inside(box!, VIEW)).toBe(true);
    expect(overlap(box!, { x: 10, y: 5, ...NODE })).toBe(false);
  });

  it('keeps clear of large obstacles', () => {
    const at = new Map([['a', { x: 470, y: 300 }], ['wall', { x: 470, y: 280 }]]);
    const found = placeLabels([{ id: 'a', width: 100, height: 28 }], at, (id) => (id === 'wall' ? { width: 200, height: 30 } : NODE), VIEW);
    expect(overlap({ ...found.get('a')!, width: 100, height: 28 }, { ...at.get('wall')!, width: 200, height: 30 })).toBe(false);
  });

  it('gives the same result for the same input', () => {
    const { at } = drawn(real[0]!, VIEW);
    const labels = [...at.keys()].slice(0, 6).map((id, i) => ({ id, ...size(i) }));
    expect(place(labels, at, VIEW)).toEqual(place(labels, at, VIEW));
    expect(placeLabels([], at, () => NODE, VIEW).size).toBe(0);
  });
});
