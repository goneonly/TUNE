import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, MAX_HISTORY, ME, NO_TASTE, vectorizeTags } from '../src/core';
import type { Dataset, Result, Song, Tag } from '../src/core';

type Line = [a: string, b: string, score: number];

/** Songs come as { id: 'tag tag' }; every tag has count 1. */
function make(songs: Record<string, string>, lines: Line[] = []): Dataset {
  const nodes = Object.entries(songs).map(([id, tags]): Song => ({
    id, title: id, artist: id, region: 'OTHER', releaseDate: null, artists: [{ id, name: id }], tagOnly: false,
    tags: tags.split(' ').filter(Boolean).map((name) => ({ name, count: 1 })),
  }));
  return {
    meta: { schemaVersion: 1, collectedAt: '', source: 'test', algorithm: '', nodeCount: nodes.length, edgeCount: lines.length },
    nodes,
    edges: lines.map(([source, target, score]) => ({ source, target, score })),
  };
}

const ROOT = { id: ME, parent: null, strength: 1, depth: 0, weight: 0, tagOnlyLink: false, origin: null };

const ids = (result: Result) => result.recommendations.map((r) => r.id);

/** A path a-b-c-d-e-f-g-h without tags. */
const chain = make(
  { a: '', b: '', c: '', d: '', e: '', f: '', g: '', h: '' },
  [['a', 'b', 90], ['b', 'c', 80], ['c', 'd', 70], ['d', 'e', 60], ['e', 'f', 50], ['f', 'g', 40], ['g', 'h', 30]],
);

describe('tag vectors (4.3)', () => {
  it('uses (1 + ln count) * ln(1 + N / df)', () => {
    const tagged = (id: string, tags: Tag[]) => ({ id, tags });
    const vectors = vectorizeTags([
      tagged('a', [{ name: 'pop', count: 5 }, { name: 'rare', count: 1 }]),
      tagged('b', [{ name: 'pop', count: 1 }]),
      tagged('c', []),
    ]);
    expect(vectors.get('a')!.get('pop')).toBeCloseTo((1 + Math.log(5)) * Math.log(1 + 3 / 2), 12);
    expect(vectors.get('a')!.get('rare')).toBeCloseTo(Math.log(4), 12);
    expect(vectors.get('b')!.get('pop')).toBeCloseTo(Math.log(2.5), 12);
    expect(vectors.get('c')!.size).toBe(0);
  });
});

describe('graph (5.1)', () => {
  it('uses the co-listen strength alone when one side has no tags', () => {
    const rec = createRecommender(make({ a: 'x', b: '' }, [['a', 'b', 10]]));
    expect(rec.links).toEqual([{ a: 'a', b: 'b', w: 1, coListen: 1, tagSim: 0 }]);
  });

  it('uses tags alone when one side has no co-listen data', () => {
    const rec = createRecommender(make({ a: 'x', b: 'x', c: 'x' }, [['a', 'b', 10]]));
    const line = rec.links.find((l) => l.a === 'a' && l.b === 'c')!;
    expect(line.coListen).toBe(0);
    expect(line.w).toBe(line.tagSim);
    expect(line.w).toBeCloseTo(1, 12);
  });

  it('keeps every song connected when only the top lines are kept', () => {
    // Seven tight songs plus one song that is nobody's top five.
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const lines: Line[] = names.flatMap((x, i) => names.slice(i + 1).map((y): Line => [x, y, 100]));
    lines.push(['a', 'z', 1]);
    const rec = createRecommender(make(Object.fromEntries([...names, 'z'].map((n) => [n, ''])), lines));
    expect(rec.links.length).toBeLessThan(lines.length);
    expect(rec.recommend(NO_TASTE, ['z'], DEFAULT_SETTINGS).tree.size).toBe(8 + 1);
  });

  it('joins groups that no top-five line connects (spanning forest)', () => {
    const left = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
    const right = left.map((n) => n.replace('a', 'b'));
    const inside = (group: string[]) => group.flatMap((x, i) => group.slice(i + 1).map((y): Line => [x, y, 100]));
    const rec = createRecommender(make(
      Object.fromEntries([...left, ...right].map((n) => [n, ''])),
      [...inside(left), ...inside(right), ['a1', 'b1', 1]],
    ));
    expect(rec.links.some((l) => l.a === 'a1' && l.b === 'b1')).toBe(true);
    expect(rec.recommend(NO_TASTE, ['a5'], DEFAULT_SETTINGS).tree.size).toBe(14 + 1);
  });
});

describe('special cases (5.8)', () => {
  const rec = createRecommender(chain);

  it('neither listens nor taste: nothing to recommend', () => {
    for (const result of [rec.recommend(NO_TASTE, [], DEFAULT_SETTINGS), rec.recommendOld([])]) {
      expect(result).toEqual({
        root: ME, recommendations: [], tree: new Map([[ME, ROOT]]), tasteSongs: [], tasteWeight: 0,
      });
    }
  });

  it('one isolated song: empty list, tree with that song only', () => {
    const lonely = createRecommender(make({ a: 'x', b: 'x', z: 'other' }, [['a', 'b', 5]]));
    for (const result of [lonely.recommend(NO_TASTE, ['z'], DEFAULT_SETTINGS), lonely.recommendOld(['z'])]) {
      expect(result.recommendations).toEqual([]);
      expect([...result.tree.values()]).toEqual([
        ROOT,
        { id: 'z', parent: ME, strength: 1, depth: 1, weight: 1, tagOnlyLink: false, origin: 'listen' },
      ]);
    }
  });

  it('fewer than five candidates: returns only those', () => {
    expect(ids(rec.recommend(NO_TASTE, ['a', 'b', 'c', 'd', 'e'], DEFAULT_SETTINGS)).sort()).toEqual(['f', 'g', 'h']);
    expect(ids(rec.recommend(NO_TASTE, chain.nodes.map((n) => n.id), DEFAULT_SETTINGS))).toEqual([]);
  });

  it('ties go to the smaller id, whatever the order of the data', () => {
    const songs = { m: '', c: '', a: '', b: '' };
    const lines: Line[] = [['m', 'c', 7], ['a', 'm', 7], ['b', 'm', 7]];
    const forward = createRecommender(make(songs, lines));
    const backward = createRecommender({ ...make(songs, lines), nodes: make(songs).nodes.reverse(), edges: make(songs, lines).edges.reverse() });
    for (const r of [forward, backward]) {
      expect(ids(r.recommend(NO_TASTE, ['m'], DEFAULT_SETTINGS))).toEqual(['a', 'b', 'c']);
      expect(ids(r.recommendOld(['m']))).toEqual(['a', 'b', 'c']);
    }
  });

  it('counts only the latest 100 listens', () => {
    const pattern = Array.from({ length: MAX_HISTORY }, (_, i) => (i % 2 ? 'b' : 'c'));
    expect(rec.recommend(NO_TASTE, ['h', ...pattern], DEFAULT_SETTINGS)).toEqual(rec.recommend(NO_TASTE, pattern, DEFAULT_SETTINGS));
    expect(rec.recommendOld(['h', ...pattern])).toEqual(rec.recommendOld(pattern));
    // The forgotten song may be recommended again.
    const flat = { ...DEFAULT_SETTINGS, d: 0 };
    expect(ids(rec.recommend(NO_TASTE, ['a', ...pattern], flat))).toContain('a');
    expect(ids(rec.recommend(NO_TASTE, ['a', ...pattern.slice(1)], flat))).not.toContain('a');
  });
});

describe('history (5.2)', () => {
  const rec = createRecommender(chain);

  it('treats the same song several times in a row as one listen', () => {
    expect(rec.recommend(NO_TASTE, ['a', 'a', 'd', 'd', 'd'], DEFAULT_SETTINGS)).toEqual(rec.recommend(NO_TASTE, ['a', 'd'], DEFAULT_SETTINGS));
  });

  // p and q are mirror images around x, so their shares differ only through their influence.
  const mirror = createRecommender(make({ p: '', q: '', x: '' }, [['p', 'x', 10], ['q', 'x', 10]]));
  const shareRatio = (history: string[], d: number) => {
    const { shares } = mirror.recommend(NO_TASTE, history, { ...DEFAULT_SETTINGS, d }).recommendations[0]!.breakdown!.combined;
    const share = (id: string) => shares.find((s) => s.from === id)!.share;
    return share('p') / share('q');
  };

  it('influence is elapsed^-d, with the latest listen at 1', () => {
    for (const d of [0, 0.86, 1.5]) expect(shareRatio(['p', 'q'], d)).toBeCloseTo(Math.sqrt(2 ** -d), 9);
  });

  it('adds up repeats that are not in a row', () => {
    const expected = Math.sqrt((4 ** -0.86 + 2 ** -0.86) / (3 ** -0.86 + 1));
    expect(shareRatio(['p', 'q', 'p', 'q'], 0.86)).toBeCloseTo(expected, 9);
  });

  it('ignores unknown ids', () => {
    expect(rec.recommend(NO_TASTE, ['nope', 'a', 'gone', 'a', 'd', 'x'], DEFAULT_SETTINGS)).toEqual(rec.recommend(NO_TASTE, ['a', 'd'], DEFAULT_SETTINGS));
    expect(rec.recommend(NO_TASTE, ['nope'], DEFAULT_SETTINGS)).toEqual(rec.recommend(NO_TASTE, [], DEFAULT_SETTINGS));
    expect(rec.recommendOld(['a', 'nope'])).toEqual(rec.recommendOld(['a']));
  });
});

describe('diversity (5.4)', () => {
  // a is listened to; b and c share their tags, d does not.
  const rec = createRecommender(make({ a: 'x y', b: 'x', c: 'x', d: 'y' }, [['a', 'b', 50], ['a', 'c', 45], ['a', 'd', 30]]));

  it('names the pick that caused the penalty', () => {
    const picks = rec.recommend(NO_TASTE, ['a'], { ...DEFAULT_SETTINGS, lambda: 0.3 }).recommendations;
    expect(picks.map((p) => p.id)).toEqual(['b', 'd', 'c']);
    expect(picks[0]!.breakdown!.diversity).toMatchObject({ penalty: 0, similarTo: null });
    expect(picks[2]!.breakdown!.diversity.similarTo).toBe('b');
    expect(picks[2]!.breakdown!.diversity.penalty).toBeCloseTo(0.7, 9);
  });

  it('lambda = 1 sorts by score alone', () => {
    const picks = rec.recommend(NO_TASTE, ['a'], { ...DEFAULT_SETTINGS, lambda: 1 }).recommendations;
    expect(picks.map((p) => p.id)).toEqual(['b', 'c', 'd']);
    expect(picks.every((p) => p.breakdown!.diversity.penalty === 0 && p.breakdown!.diversity.similarTo === null)).toBe(true);
  });
});

describe('old formula (5.6)', () => {
  it('multiplies strengths along the strongest path', () => {
    const rec = createRecommender(make({ a: '', b: '', c: '', d: '' }, [['a', 'b', 100], ['b', 'c', 50], ['a', 'c', 40], ['c', 'd', 50]]));
    const { recommendations, tree, root } = rec.recommendOld(['a']);
    expect(root).toBe(ME);
    expect(recommendations).toEqual([
      { id: 'b', rank: 1, score: 1, breakdown: null },
      { id: 'c', rank: 2, score: 0.5, breakdown: null },
      { id: 'd', rank: 3, score: 0.25, breakdown: null },
    ]);
    expect(tree.get('d')).toEqual({ id: 'd', parent: 'c', strength: 0.25, depth: 4, weight: 0.5, tagOnlyLink: false, origin: null });
  });

  it('ignores tags', () => {
    const rec = createRecommender(make({ a: 'x', b: 'x', c: 'x' }, [['a', 'b', 10]]));
    expect(ids(rec.recommendOld(['a']))).toEqual(['b']);
  });

  it('hangs every listened song below ME with value 1', () => {
    // Two separate groups: p's group is weak, q's group is strong.
    const strong: Line[] = [['q', 'q1', 100], ['q', 'q2', 95], ['q', 'q3', 90], ['q', 'q4', 85], ['q', 'q5', 80]];
    const rec = createRecommender(make(
      { p: '', p1: '', q: '', q1: '', q2: '', q3: '', q4: '', q5: '' }, [...strong, ['p', 'p1', 20]],
    ));
    for (const history of [['q', 'p'], ['p', 'q']]) {
      const result = rec.recommendOld(history);
      expect(ids(result)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
      expect([...result.tree.values()].filter((n) => n.parent === ME).map((n) => n.id).sort()).toEqual(['p', 'q']);
      expect(result.tree.get('p')).toEqual({ id: 'p', parent: ME, strength: 1, depth: 1, weight: 1, tagOnlyLink: false, origin: 'listen' });
      expect(result.tree.get('p1')?.parent).toBe('p');
    }
  });
});

it('does not change its inputs', () => {
  const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object') Object.values(value).forEach(freeze);
    return Object.freeze(value);
  };
  const frozen = freeze(structuredClone(chain));
  const rec = createRecommender(frozen);
  const history = freeze(['a', 'a', 'nope', 'd']);
  rec.recommend(freeze({ genres: { jazz: 1 }, artists: { a: 2 }, eras: [] }), history, freeze({ ...DEFAULT_SETTINGS }));
  rec.recommendOld(history);
  expect(frozen).toEqual(chain);
});
