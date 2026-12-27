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
