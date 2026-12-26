// The verified example of docs 5.9. All expected numbers come from the document.
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, GENRES, ME, NO_TASTE } from '../src/core';
import type { Dataset, Recommender, Song, TagVector, Taste } from '../src/core';

const song = (id: string): Song => ({
  id, title: id, artist: id, region: 'OTHER', releaseDate: null, tagOnly: false, tags: [], artists: [{ id, name: id }],
});

const dataset: Dataset = {
  meta: { schemaVersion: 1, collectedAt: '', source: 'example', algorithm: '', nodeCount: 4, edgeCount: 2 },
  nodes: ['A', 'B', 'C', 'D'].map(song),
  edges: [
    { source: 'A', target: 'B', score: 16 },
    { source: 'A', target: 'C', score: 9 },
  ],
};

const vectors = new Map<string, TagVector>([
  ['A', new Map([['x', 1]])],
  ['B', new Map([['x', 0.8], ['y', 0.6]])],
  ['C', new Map([['x', 0.6], ['y', 0.8]])],
  ['D', new Map([['y', 1]])],
]);

const near = (actual: number | undefined, expected: number) =>
  expect(Math.abs((actual ?? NaN) - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(1e-4);

const scores = (rec: Recommender, history: string[], taste = NO_TASTE) => {
  const result = rec.recommend(taste, history, DEFAULT_SETTINGS);
  const combined = new Map(result.recommendations.map((r) => [r.id, r.breakdown!.combined.value]));
  return { result, combined };
};

describe('docs 5.9 example: listens without taste', () => {
  const rec = createRecommender(dataset, vectors);

  it('builds the documented weights', () => {
    const w = new Map(rec.links.map((l) => [l.a + l.b, l.w]));
    expect([...w.keys()].sort()).toEqual(['AB', 'AC', 'BC', 'BD', 'CD']);
    near(w.get('AB'), 0.9);
    near(w.get('AC'), 0.675);
    near(w.get('BC'), 0.48);
    near(w.get('BD'), 0.6);
    near(w.get('CD'), 0.8);
  });

  it('[A]: scores, order and tree', () => {
    const { result, combined } = scores(rec, ['A']);
    near(combined.get('B'), 0.2777);
    near(combined.get('C'), 0.2069);
    near(combined.get('D'), 0.0592);
    // The walk keeps total probability 1, so V(A) is what is left.
    near(1 - combined.get('B')! - combined.get('C')! - combined.get('D')!, 0.4562);
    expect(result.recommendations.map((r) => r.id)).toEqual(['B', 'C', 'D']);
    near(result.recommendations[0]?.score, 0.7);
    near(result.recommendations[1]?.score, 0.3161);
    near(result.recommendations[2]?.score, 0.0831);
    expect([...result.tree.values()].map((n) => [n.parent, n.id]).sort()).toEqual([
      ['A', 'B'], ['A', 'C'], ['B', 'D'], [ME, 'A'], [null, ME],
    ].sort());
  });

  it('[B, A]: influence, scores and order', () => {
    const { result, combined } = scores(rec, ['B', 'A']);
    near(2 ** -DEFAULT_SETTINGS.d, 0.551);
    near(combined.get('C'), 0.4104);
    near(combined.get('D'), 0.1712);
    expect(result.recommendations.map((r) => r.id)).toEqual(['C', 'D']);
    near(result.recommendations[0]?.score, 0.7);
    near(result.recommendations[1]?.score, 0.2122);
  });
});

/**
 * The same four songs with a sign-up taste. The x axis is now exactly the reggae direction, so
 * cos(taste, tags) is A 1, B .8, C .6, D 0. B is from 1994, and D's artist is liked very much.
 *
 *   a(A) = 1 * 1         = 1.0    r = 1.0 / 4.8 = .2083
 *   a(B) = .8 * 1.5      = 1.2    r = .25          (era matches)
 *   a(C) = .6            = 0.6    r = .125
 *   a(D) = 0 * 1.5 + 2   = 2.0    r = .4167        (artist only; its era adds nothing)
 *
 * profile = (1, 0) both before listening and after listening to A, so the multipliers are
 * A 3, B 2.6, C 2.2, D 1 and the moves are those of "[A]" above: P(A->B) .6118, P(A->C) .3882, P(D->C) .5301.
 * V_me was solved as a linear system (V = alpha*r + (1-alpha)*V*P) by a separate script.
 */
describe('example with taste', () => {
  const reggae = GENRES.find((g) => g.id === 'reggae')!.tags;
  const vector = (x: number, y: number): TagVector =>
    new Map([...reggae.map((tag): [string, number] => [tag, x / Math.sqrt(reggae.length)]), ['y', y]]);
  const released: Record<string, string> = { B: '1994-05-10', D: '1999' };
  const rec = createRecommender(
    { ...dataset, nodes: dataset.nodes.map((s) => ({ ...s, releaseDate: released[s.id] ?? null })) },
    new Map([['A', vector(1, 0)], ['B', vector(0.8, 0.6)], ['C', vector(0.6, 0.8)], ['D', vector(0, 1)]]),
  );
  const taste: Taste = { genres: { reggae: 1 }, artists: { D: 2 }, eras: ['1990s'] };

  it('taste songs: score, share and reasons', () => {
    const { tasteSongs } = rec.recommend(taste, [], DEFAULT_SETTINGS);
    expect(tasteSongs.map((s) => [s.id, s.reasons])).toEqual([
      ['D', { genres: [], artist: 'D', era: null }], // chosen artist first
      ['B', { genres: ['reggae'], artist: null, era: '1990s' }],
      ['A', { genres: ['reggae'], artist: null, era: null }],
      ['C', { genres: ['reggae'], artist: null, era: null }],
    ]);
    [2, 1.2, 1, 0.6].forEach((a, i) => {
      near(tasteSongs[i]!.score, a);
      near(tasteSongs[i]!.share, a / 4.8);
    });
  });

  it('no listens: everything comes from the taste', () => {
    const { result, combined } = scores(rec, [], taste);
    near(combined.get('A'), 0.2837);
    near(combined.get('B'), 0.3076);
    near(combined.get('C'), 0.2378);
    near(combined.get('D'), 0.171);
    expect(result.tasteWeight).toBe(1);
    expect(result.recommendations.map((r) => r.id)).toEqual(['B', 'A', 'D', 'C']);
    [0.7, 0.4323, 0.3419, 0.3275].forEach((s, i) => near(result.recommendations[i]!.score, s));
    // C: directly .125, but through D .4167 * .5301 = .2209.
    expect(result.tree.get('C')).toMatchObject({ parent: 'D', depth: 2, origin: null });
    near(result.tree.get('C')!.strength, 0.2209);
    for (const id of ['A', 'B', 'D']) expect(result.tree.get(id)).toMatchObject({ parent: ME, depth: 1, origin: 'taste' });
    near(result.tree.get('D')!.strength, 0.4167);
    near(result.tree.get('D')!.weight, 1); // strongest line from ME
    near(result.tree.get('B')!.weight, 0.6); // 1.2 / 2
  });

  it('[A]: taste and listen together', () => {
    const { result, combined } = scores(rec, ['A'], taste);
    near(result.tasteWeight, 0.3552); // 2^-.86 / (1 + 2^-.86) = .5510 / 1.5510
    near(combined.get('B'), 0.5681);
    near(combined.get('C'), 0.4301);
    near(combined.get('D'), 0.1951);
    expect(result.recommendations.map((r) => r.id)).toEqual(['B', 'C', 'D']);
    [0.7, 0.3211, 0.1703].forEach((s, i) => near(result.recommendations[i]!.score, s));

    // A is a taste song and listened to: .6448 + .3552 * .2083 = .7188.
    expect(result.tree.get('A')).toMatchObject({ parent: ME, origin: 'both', weight: 1 });
    near(result.tree.get('A')!.strength, 0.7188);
    expect(result.tree.get('B')!.parent).toBe('A');
    expect(result.tree.get('D')).toMatchObject({ parent: ME, origin: 'taste' });

    const [b, , d] = result.recommendations.map((r) => r.breakdown!);
    expect(b!.combined.shares.map((s) => s.from)).toEqual(['A', ME]);
    near(b!.combined.shares[1]!.share, 0.4386);
    expect(b!.link).toMatchObject({ kind: 'song', parent: 'A' });
    expect(d!.combined.shares.map((s) => s.from)).toEqual([ME, 'A']);
    near(d!.combined.shares[0]!.share, 0.5579);
    expect(d!.walk.from).toBe(ME);
    near(d!.walk.value, 0.171);
    expect(d!.link).toEqual({ kind: 'me', parent: ME, weight: result.tree.get('D')!.weight });
  });

  it('[C, A, C, A]: the taste share is raised to 0.2', () => {
    // Raw: 5^-.86 = .2505 against C .8545 + A 1.3888, only .1005. The listens split the other .8:
    // C .3047, A .4953.
    const { result, combined } = scores(rec, ['C', 'A', 'C', 'A'], taste);
    expect(result.tasteWeight).toBe(0.2);
    expect(result.recommendations.map((r) => r.id)).toEqual(['B', 'D']);
    near(combined.get('B'), 0.7725);
    near(combined.get('D'), 0.3478);
    near(result.recommendations[1]!.score, 0.2897);
    near(result.recommendations[0]!.breakdown!.tasteMultiplier, 2.8627); // the profile uses the same shares
    near(result.recommendations[0]!.breakdown!.combined.shares.find((s) => s.from === ME)!.share, 0.2785);
    near(result.tree.get('A')!.strength, 0.5369); // .4953 + .2 * .2083
    near(result.tree.get('C')!.strength, 0.3297); // .3047 + .2 * .125
  });
});
