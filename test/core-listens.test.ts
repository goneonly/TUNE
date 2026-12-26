// Design 6: normalizing by listen counts (6.1) and telling artists apart by id (6.2).
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, NO_TASTE } from '../src/core';
import type { Dataset, Song } from '../src/core';
import songs from './fixtures/songs.json';

const song = (id: string, artists = [{ id: `artist-${id}`, name: id }]): Song => ({
  id, title: id, artist: artists[0]!.name, region: 'OTHER', releaseDate: null, tagOnly: false, tags: [], artists,
});

/** Three songs without tags: a - b (4 together) and a - c (9 together). */
const tiny = (listenCounts?: Record<string, number>): Dataset => ({
  nodes: ['a', 'b', 'c'].map((id) => song(id)),
  edges: [{ source: 'a', target: 'b', score: 4 }, { source: 'a', target: 'c', score: 9 }],
  ...(listenCounts ? { listenCounts } : {}),
});

const lines = (dataset: Dataset) => new Map(createRecommender(dataset).links.map((l) => [`${l.a}-${l.b}`, l]));

describe('listenCounts (6.1)', () => {
  it('without them the lines are divided by the sums of the scores', () => {
    // totals a = 13, b = 4, c = 9: a-b = 4 / sqrt(52), a-c = 9 / sqrt(117) (the larger one, so the 95th percentile).
    const found = lines(tiny());
    expect(found.get('a-b')!.coListen).toBeCloseTo(2 / 3, 12);
    expect(found.get('a-c')!.coListen).toBe(1);
  });

  it('with them the lines are divided by the listen counts', () => {
    // totals a = 100, b = 4, c = 25: a-b = 4 / sqrt(400) = 0.2, a-c = 9 / sqrt(2500) = 0.18; 0.2 is the 95th percentile.
    const found = lines(tiny({ a: 100, b: 4, c: 25 }));
    expect(found.get('a-b')).toMatchObject({ coListen: 1, w: 1, tagSim: 0 });
    expect(found.get('a-c')!.coListen).toBeCloseTo(0.9, 12);
    expect(found.get('a-c')!.w).toBeCloseTo(0.9, 12);
  });

  it('a count below 1 counts as 1', () => {
    // totals 1, 1, 1: a-b = 4, a-c = 9; the larger is the 95th percentile.
    const found = lines(tiny({ a: 0, b: -5, c: 0.2 }));
    expect(found.get('a-b')!.coListen).toBeCloseTo(4 / 9, 12);
    expect(found.get('a-c')!.coListen).toBe(1);
  });

  it('leaves out songs it does not know and songs without lines', () => {
    const [x, y] = [tiny({ a: 100 }), tiny({ a: 100, b: 13, c: 13 })];
    // b and c fall back to the sums of their scores (4 and 9); 13 is neither.
    expect(lines(x).get('a-b')!.coListen).toBeCloseTo(4 / Math.sqrt(100 * 4) / (9 / Math.sqrt(100 * 9)), 12);
    expect(lines(y).get('a-b')!.coListen).not.toBeCloseTo(lines(x).get('a-b')!.coListen, 3);
    const alone: Dataset = { ...tiny(), nodes: [...tiny().nodes, song('d')] };
    expect(createRecommender({ ...alone, listenCounts: { d: 999 } }).links).toEqual(createRecommender(alone).links);
  });

  it('listen counts equal to the sums of the scores change nothing', () => {
    const dataset = songs as unknown as Dataset;
    const sums: Record<string, number> = {};
    for (const { source, target, score } of dataset.edges) {
      sums[source] = (sums[source] ?? 0) + score;
      sums[target] = (sums[target] ?? 0) + score;
    }
    const plain = createRecommender(dataset);
    const counted = createRecommender({ ...dataset, listenCounts: sums });
    expect(counted.links).toEqual(plain.links);
    const taste = { ...NO_TASTE, genres: { kpop: 1 as const } };
    const history = dataset.nodes.slice(0, 4).map((n) => n.id);
    expect(counted.recommend(taste, history, DEFAULT_SETTINGS)).toEqual(plain.recommend(taste, history, DEFAULT_SETTINGS));
  });

  it('works without meta', () => {
    expect(() => createRecommender(tiny())).not.toThrow();
  });
});

describe('artists by id (6.2)', () => {
  const [x, y] = ['one', 'two'].map((id) => ({ id: `artist-${id}`, name: 'Same Name' }));
  const dataset: Dataset = {
    nodes: [song('s1', [x!]), song('s2', [y!]), song('s3', [{ id: 'artist-other', name: 'Other' }, y!])],
    edges: [{ source: 's1', target: 's2', score: 1 }, { source: 's2', target: 's3', score: 1 }],
  };
  const rec = createRecommender(dataset);
  const chosen = (artistId: string) =>
    rec.recommend({ ...NO_TASTE, artists: { [artistId]: 1 } }, [], DEFAULT_SETTINGS).tasteSongs;

  it('two artists with the same name are chosen separately', () => {
    expect(chosen(x!.id).map((s) => s.id)).toEqual(['s1']);
    expect(chosen(y!.id).map((s) => s.id).sort()).toEqual(['s2', 's3']);
    expect(chosen(y!.id).every((s) => s.reasons.artist === 'Same Name')).toBe(true);
  });

  it('a name is not an id', () => {
    expect(chosen('Same Name')).toEqual([]);
    expect(chosen('toString')).toEqual([]);
  });

  it('a credited artist counts, and the reason is the name of that artist', () => {
    const [featured] = chosen(y!.id).filter((s) => s.id === 's3');
    expect(featured!.reasons.artist).toBe('Same Name');
  });
});
