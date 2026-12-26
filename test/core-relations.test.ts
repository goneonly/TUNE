// Artist relations in the graph (live catalog design, chapter on Korean non-idol songs).
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, NO_TASTE } from '../src/core';
import type { Dataset, Relation, Song } from '../src/core';

const song = (id: string, artist: string): Song => ({
  id, title: id, artist, region: 'KR', releaseDate: null, tagOnly: true, tags: [], artists: [{ id: artist, name: artist }],
});
const nodes = [song('A', 'a1'), song('B', 'a1'), song('C', 'a2'), song('D', 'a3')];
const relations: Relation[] = [
  { source: 'A', target: 'B', kind: 'artist', strength: 1 },
  { source: 'A', target: 'C', kind: 'similar', strength: 0.5 },
];
const make = (extra: Partial<Dataset> = {}): Dataset => ({ nodes, edges: [], ...extra });
const run = (dataset: Dataset, heard = ['A']) =>
  createRecommender(dataset).recommend(NO_TASTE, heard, DEFAULT_SETTINGS);
const ids = (result: ReturnType<typeof run>) => result.recommendations.map((r) => r.id);

describe('artist relations', () => {
  it('without relations a song with no tags and no co-listen data has nothing to recommend', () => {
    expect(createRecommender(make()).links).toEqual([]);
    expect(ids(run(make()))).toEqual([]);
  });

  it('relations become lines of max(tag similarity, weight × strength)', () => {
    const { links } = createRecommender(make({ relations }));
    expect(links).toHaveLength(2);
    expect(links).toEqual(expect.arrayContaining([
      { a: 'A', b: 'B', w: 0.6, coListen: 0, tagSim: 0, relation: { kind: 'artist', value: 0.6 } },
      { a: 'A', b: 'C', w: 0.25, coListen: 0, tagSim: 0, relation: { kind: 'similar', value: 0.25 } },
    ]));
  });

  it('hand-computed walk: B 36/119, C 15/119, ranked B then C', () => {
    const result = run(make({ relations }));
    expect(ids(result)).toEqual(['B', 'C']);
    const [b, c] = result.recommendations;
    expect(b!.breakdown!.combined.value).toBeCloseTo(0.302521, 4);
    expect(c!.breakdown!.combined.value).toBeCloseTo(0.12605, 4);
    expect(c!.breakdown!.diversity.finalScore).toBeCloseTo(0.451848, 4);
    expect(b!.breakdown!.link).toEqual({
      kind: 'song', parent: 'A', w: 0.6, coListen: 0, tagSim: 0, relation: { kind: 'artist', value: 0.6 },
    });
    expect(result.tree.get('B')!.tagOnlyLink).toBe(true);
  });

  it('a relation between two songs with co-listen data changes nothing', () => {
    const lines = [{ source: 'A', target: 'B', score: 10 }, { source: 'B', target: 'C', score: 10 }];
    const plain = createRecommender(make({ edges: lines })).links;
    const withRelation = createRecommender(make({
      edges: lines, relations: [{ source: 'A', target: 'C', kind: 'artist', strength: 1 }],
    })).links;
    expect(withRelation).toEqual(plain);
  });

  it('two songs of the same artist count as similar in the final five', () => {
    const all: Relation[] = [
      { source: 'A', target: 'B', kind: 'artist', strength: 1 },
      { source: 'A', target: 'C', kind: 'artist', strength: 1 },
      { source: 'B', target: 'C', kind: 'artist', strength: 1 },
    ];
    const result = run(make({ relations: all }));
    expect(ids(result)).toEqual(['B', 'C']);
    const c = result.recommendations[1]!.breakdown!.diversity;
    expect(c.penalty).toBeCloseTo(0.3 * 0.6, 10);
    expect(c.similarTo).toBe('B');
  });

  it('bad relations are ignored', () => {
    const bad = [
      { source: 'A', target: 'zzz', kind: 'artist', strength: 1 },
      { source: 'A', target: 'B', kind: 'friend', strength: 1 },
      { source: 'A', target: 'B', kind: 'artist', strength: 0 },
      { source: 'A', target: 'C', kind: 'artist', strength: -1 },
      { source: 'A', target: 'D', kind: 'artist', strength: Number.NaN },
    ] as unknown as Relation[];
    expect(ids(run(make({ relations: bad })))).toEqual([]);
  });
});
