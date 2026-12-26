// Properties that must hold on the shipped dataset, whatever the user answers and clicks (docs 7, item 11).
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, ERAS, GENRES, ME, NO_TASTE, SETTING_RANGES } from '../src/core';
import type { Dataset, Recommender, Result, Settings, Strength, Taste } from '../src/core';
import { mainArtists } from './artists';
import songs from './fixtures/songs.json';

const dataset = songs as unknown as Dataset;
const rec = createRecommender(dataset);
const allIds = dataset.nodes.map((n) => n.id);

/** Small seeded generator (mulberry32) so that failures can be repeated. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function randomHistory(next: () => number, length: number): string[] {
  return Array.from({ length }, () => allIds[Math.floor(next() * allIds.length)]!);
}

const artistIds = mainArtists(dataset).map((a) => a.id);

/** From empty to nearly everything, with an unknown artist now and then. */
function randomTaste(next: () => number): Taste {
  const strength = (): Strength => (next() < 0.5 ? 1 : 2);
  const some = <T>(all: readonly T[]) => {
    const chance = next() ** 2;
    return all.filter(() => next() < chance);
  };
  return {
    genres: Object.fromEntries(some(GENRES).map((g) => [g.id, strength()])),
    artists: Object.fromEntries([...some(artistIds), 'nobody'].map((name) => [name, strength()])),
    eras: some(ERAS).map((e) => e.id),
  };
}

const { alpha, d, lambda } = SETTING_RANGES;
const extremes: Settings[] = [alpha.min, alpha.max].flatMap((a) =>
  [d.min, d.max].flatMap((x) => [lambda.min, lambda.max].map((l) => ({ alpha: a, d: x, lambda: l }))));

function numbersIn(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (value instanceof Map) return [...value.values()].flatMap(numbersIn);
  if (value && typeof value === 'object') return Object.values(value).flatMap(numbersIn);
  return [];
}

function checkTree({ tree, root, tasteSongs }: Result, history: readonly string[]) {
  expect(root).toBe(ME);
  expect(tree.get(ME)).toEqual({ id: ME, parent: null, strength: 1, depth: 0, weight: 0, tagOnlyLink: false, origin: null });
  const taste = new Set(tasteSongs.map((s) => s.id));
  const heard = new Set(history);
  for (const id of [...taste, ...heard]) expect(tree.has(id)).toBe(true);
  for (const node of tree.values()) {
    if (node.id === ME) continue;
    const parent = tree.get(node.parent!)!;
    expect(parent, `parent of ${node.id}`).toBeDefined(); // so ME is the only root
    expect(node.depth).toBe(parent.depth + 1); // depth grows on every step, so there is no cycle
    expect(node.strength).toBeLessThanOrEqual(parent.strength);
    expect(node.strength).toBeGreaterThan(0);
    expect(node.weight).toBeGreaterThan(0);
    expect(node.weight).toBeLessThanOrEqual(1);
    const origin = taste.has(node.id) ? (heard.has(node.id) ? 'both' : 'taste') : 'listen';
    expect(node.origin).toBe(node.parent === ME ? origin : null);
    if (origin === 'listen' && node.parent === ME) expect(heard.has(node.id)).toBe(true);
  }
}

function checkTaste({ tasteSongs, tasteWeight }: Result, taste: Taste, history: readonly string[], settings: Settings) {
  expect(tasteSongs.length).toBeLessThanOrEqual(24);
  if (tasteSongs.length === 0) return expect(tasteWeight).toBe(0);
  expect(tasteSongs.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 9);
  const perArtist = new Map<string, number>();
  for (const { id, score, reasons } of tasteSongs) {
    const song = rec.songs.get(id)!;
    const artist = song.artists[0]!.id;
    expect(score).toBeGreaterThan(0);
    expect(reasons.genres.length > 0 || reasons.artist !== null).toBe(true);
    for (const genre of reasons.genres) expect(taste.genres[genre]).toBeDefined();
    perArtist.set(artist, (perArtist.get(artist) ?? 0) + 1);
    if (reasons.artist !== null) {
      const credit = song.artists.find((a) => a.name === reasons.artist);
      expect(credit).toBeDefined();
      expect(taste.artists[credit!.id]).toBeDefined();
    }
    if (reasons.era !== null) expect(taste.eras).toContain(reasons.era);
  }
  expect(Math.max(...perArtist.values())).toBeLessThanOrEqual(2);
  const firstOther = tasteSongs.findIndex((s) => s.reasons.artist === null);
  if (firstOther >= 0) expect(tasteSongs.slice(firstOther).every((s) => s.reasons.artist === null)).toBe(true);

  // Consecutive repeats are one listen.
  const n = history.filter((id, i) => id !== history[i - 1]).length;
  if (n === 0) return expect(tasteWeight).toBe(1);
  const listens = history.filter((id, i) => id !== history[i - 1]).reduce((sum, _, i) => sum + (n - i) ** -settings.d, 0);
  const own = (n + 1) ** -settings.d;
  expect(tasteWeight).toBeCloseTo(Math.max(0.2, own / (own + listens)), 9);
}

function checkResult(r: Recommender, history: string[], settings: Settings, taste = NO_TASTE) {
  const result = r.recommend(taste, history, settings);
  const heard = new Set(history);
  const startingPoints = new Set(result.tasteSongs.length > 0 ? [ME, ...heard] : heard);
  expect(numbersIn(result).every(Number.isFinite)).toBe(true);
  checkTree(result, history);
  checkTaste(result, taste, history, settings);

  expect(result.recommendations.length).toBeLessThanOrEqual(5);
  expect(new Set(result.recommendations.map((x) => x.id)).size).toBe(result.recommendations.length);
  result.recommendations.forEach((pick, i) => {
    const { link, tasteMultiplier, walk, combined, diversity } = pick.breakdown!;
    expect(pick.rank).toBe(i + 1);
    expect(heard.has(pick.id)).toBe(false);

    expect(diversity.relevance - diversity.penalty).toBeCloseTo(pick.score, 12);
    expect(diversity.finalScore).toBe(pick.score);
    if (i > 0) expect(pick.score).toBeLessThanOrEqual(result.recommendations[i - 1]!.score + 1e-9);
    if (diversity.similarTo !== null) {
      expect(result.recommendations.slice(0, i).map((x) => x.id)).toContain(diversity.similarTo);
    }

    expect(combined.shares.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 9);
    expect(new Set(combined.shares.map((s) => s.from))).toEqual(startingPoints);
    combined.shares.forEach((s, j) => {
      if (j > 0) expect(s.share).toBeLessThanOrEqual(combined.shares[j - 1]!.share + 1e-9);
    });
    expect(walk.from).toBe(combined.shares[0]!.from);
    expect(walk.value).toBeGreaterThan(0);
    expect(tasteMultiplier).toBeGreaterThanOrEqual(1);
    expect(tasteMultiplier).toBeLessThanOrEqual(3);

    const node = result.tree.get(pick.id)!;
    expect(link.parent).toBe(node.parent);
    expect(link.kind).toBe(link.parent === ME ? 'me' : 'song');
    expect(link.kind === 'me' ? link.weight : link.w).toBe(node.weight);
  });
  return result;
}

describe('shipped dataset', () => {
  it('has valid lines', () => {
    expect(rec.links.length).toBeGreaterThan(0);
    for (const { a, b, w, coListen, tagSim } of rec.links) {
      expect(a < b).toBe(true);
      expect(w).toBeGreaterThan(0);
      for (const x of [w, coListen, tagSim]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
      }
    }
  });

  it('every song works as the only listened song', () => {
    for (const id of allIds) checkResult(rec, [id], DEFAULT_SETTINGS);
  });

  it('random histories with extreme settings stay consistent', () => {
    const next = random(20261225);
    for (let i = 0; i < 160; i++) {
      const length = 1 + Math.floor(next() ** 3 * 100);
      checkResult(rec, randomHistory(next, length), extremes[i % extremes.length]!);
    }
  });

  it('random tastes, histories and settings stay consistent', () => {
    const next = random(4);
    for (let i = 0; i < 300; i++) {
      const length = i % 5 === 0 ? 0 : Math.floor(next() ** 3 * 100);
      checkResult(rec, randomHistory(next, length), i % 2 ? DEFAULT_SETTINGS : extremes[(i / 2) % extremes.length]!, randomTaste(next));
    }
  });

  it('one listened song: share is 1 and the combined score equals the walk score', () => {
    for (const pick of rec.recommend(NO_TASTE, [allIds[0]!], DEFAULT_SETTINGS).recommendations) {
      const { walk, combined } = pick.breakdown!;
      expect(combined.shares).toEqual([{ from: allIds[0], share: 1 }]);
      expect(combined.value).toBeCloseTo(walk.value, 12);
    }
  });

  it('the old formula stays consistent', () => {
    const next = random(7);
    for (let i = 0; i < 150; i++) {
      const history = randomHistory(next, 1 + Math.floor(next() * 12));
      const result = rec.recommendOld(history);
      expect(numbersIn(result).every(Number.isFinite)).toBe(true);
      checkTree(result, history);
      expect(result).toMatchObject({ tasteSongs: [], tasteWeight: 0 });
      for (const pick of result.recommendations) {
        expect(history).not.toContain(pick.id);
        expect(pick.breakdown).toBeNull();
        expect(result.tree.get(pick.id)!.strength).toBe(pick.score);
      }
      for (const id of history) expect(result.tree.get(id)).toMatchObject({ parent: ME, weight: 1, origin: 'listen' });
    }
  });

  it('gives the same answer every time, also from shuffled data', () => {
    const next = random(99);
    const shuffled = createRecommender({
      ...dataset,
      nodes: [...dataset.nodes].reverse(),
      edges: [...dataset.edges].reverse().map((e) => ({ ...e, source: e.target, target: e.source })),
    });
    for (let i = 0; i < 30; i++) {
      const history = randomHistory(next, 1 + Math.floor(next() * 20));
      const taste = i % 3 === 0 ? NO_TASTE : randomTaste(next);
      const first = rec.recommend(taste, history, DEFAULT_SETTINGS);
      expect(rec.recommend(taste, history, DEFAULT_SETTINGS)).toEqual(first);
      const reversed = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).reverse()) as T;
      const reordered = { genres: reversed(taste.genres), artists: reversed(taste.artists), eras: [...taste.eras].reverse() };
      expect(rec.recommend(reordered, history, DEFAULT_SETTINGS)).toEqual(first);
      const other = shuffled.recommend(taste, history, DEFAULT_SETTINGS);
      expect(other.tasteSongs.map((s) => s.id)).toEqual(first.tasteSongs.map((s) => s.id));
      expect(other.recommendations.map((r) => r.id)).toEqual(first.recommendations.map((r) => r.id));
      expect([...other.tree.values()].map((n) => [n.id, n.parent]).sort())
        .toEqual([...first.tree.values()].map((n) => [n.id, n.parent]).sort());
      expect(shuffled.recommendOld(history)).toEqual(rec.recommendOld(history));
    }
  });
});
