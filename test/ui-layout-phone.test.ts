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
