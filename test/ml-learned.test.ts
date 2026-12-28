// Dataset.learned: learned values mixed into the weights of the lines (docs/impl/dl/contract.md, chapter 4).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, NO_TASTE } from '../src/core';
import type { Dataset, Learned, Link, Song } from '../src/core';
import songs from './fixtures/songs.json';

const real = songs as unknown as Dataset;
const realIds = real.nodes.map((n) => n.id).sort();

/** Everything the app shows of a data set: lines, trees and both formulas for twelve histories. */
function everything(dataset: Dataset) {
  const rec = createRecommender(dataset);
  const out: unknown[] = [rec.links];
  for (let k = 0; k < 12; k++) {
    const history = Array.from({ length: 3 + k }, (_, i) => realIds[(k * 37 + i * 11) % realIds.length]!);
    const result = rec.recommend(NO_TASTE, history, DEFAULT_SETTINGS);
    out.push(result.recommendations, [...result.tree], rec.recommendOld(history).recommendations);
  }
  return out;
}

/** Song k has the tag of `tags[k]`; lines are co-listens. Without listenCounts a total is the sum of the scores. */
function make(tags: Record<string, string>, lines: [string, string, number][], learned?: Learned): Dataset {
  const nodes = Object.entries(tags).map(([id, tag]): Song => ({
    id, title: id, artist: id, region: 'OTHER', releaseDate: null, artists: [{ id, name: id }], tagOnly: false,
    tags: tag ? [{ name: tag, count: 1 }] : [],
  }));
  return { nodes, edges: lines.map(([source, target, score]) => ({ source, target, score })), ...(learned ? { learned } : {}) };
}
const line = (links: Link[], a: string, b: string) => links.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));

describe('without learned values', () => {
  it('gives exactly the results from before Dataset.learned existed', () => {
    // Calculated with src/core/graph.ts of commit 8ce0666.
    // Ten digits: the last ones differ between a Mac and the Linux of GitHub.
    const text = JSON.stringify(everything(real), (_, x) => (typeof x === 'number' ? Number(x.toPrecision(10)) : x));
    const hash = createHash('sha256').update(text).digest('hex');
    expect(hash).toBe('2f2247caa13e72e0fbca3db7e3b931ce9091268dcff964c0183954f63f9fb90b');
  });

  it('is the same with share 0, with no pairs, and with pairs of unknown songs', () => {
    const before = everything(real);
    const some = [{ source: realIds[0]!, target: realIds[90]!, score: 0.9 }];
    expect(everything({ ...real, learned: { pairs: some, share: 0 } })).toEqual(before);
    expect(everything({ ...real, learned: { pairs: [], share: 0.5 } })).toEqual(before);
    expect(everything({ ...real, learned: { pairs: [{ source: 'x', target: realIds[1]!, score: 1 }], share: 0.5 } })).toEqual(before);
  });
});

describe('with learned values', () => {
  it('mixes them by share, and leaves a pair without a value alone', () => {
    const plain = createRecommender(make({ a: 'x', b: 'x', c: 'x' }, [['a', 'b', 10], ['b', 'c', 5]])).links;
    const mixed = createRecommender(make({ a: 'x', b: 'x', c: 'x' }, [['a', 'b', 10], ['b', 'c', 5]],
      { pairs: [{ source: 'a', target: 'b', score: 0.2 }], share: 0.25 })).links;
    expect(line(mixed, 'a', 'b')!.w).toBeCloseTo(0.75 * line(plain, 'a', 'b')!.w + 0.25 * 0.2, 12);
    expect(line(mixed, 'a', 'b')!.learned).toBe(0.2);
    expect(line(mixed, 'b', 'c')).toEqual(line(plain, 'b', 'c'));
    expect(line(mixed, 'b', 'c')).not.toHaveProperty('learned');
  });

  it('makes a line between songs that nothing else joins', () => {
    const songs = { a: 'x', b: 'x', c: 'y', d: 'y' };
    expect(line(createRecommender(make(songs, [])).links, 'a', 'c')).toBeUndefined();
    const rec = createRecommender(make(songs, [], { pairs: [{ source: 'a', target: 'c', score: 0.8 }], share: 0.5 }));
    expect(line(rec.links, 'a', 'c')).toMatchObject({ w: 0.4, learned: 0.8, coListen: 0, tagSim: 0 });
    expect(rec.recommend(NO_TASTE, ['b'], DEFAULT_SETTINGS).recommendations.map((r) => r.id)).toContain('c');
  });

  it('considers only the five best learned songs of each song', () => {
    const ids = 'abcdefgh'.split('');
    const pairs = ids.slice(1).map((target, i) => ({ source: 'a', target, score: 0.9 - i / 10 }));
    const links = createRecommender(make(Object.fromEntries(ids.map((id) => [id, ''])), [], { pairs, share: 1 })).links;
    // Every other song knows only a, so its best is a: all seven lines come from one side or the other.
    expect(links.map((l) => l.b).sort()).toEqual(ids.slice(1));
    const crowded = [...pairs, ...ids.slice(1).flatMap((x, i) => ids.slice(i + 2).map((y) => ({ source: x, target: y, score: 0.95 })))];
    const fewer = createRecommender(make(Object.fromEntries(ids.map((id) => [id, ''])), [], { pairs: crowded, share: 1 })).links;
    expect(fewer.filter((l) => l.a === 'a' || l.b === 'a')).toHaveLength(5);
  });

  it('keeps values in 0..1, and a line worth nothing is no line', () => {
    const lines: [string, string, number][] = [['a', 'b', 10]];
    const with_ = (score: number, share: number) =>
      createRecommender(make({ a: '', b: '' }, lines, { pairs: [{ source: 'a', target: 'b', score }], share }));
    expect(with_(3, 0.5).links[0]!.learned).toBe(1);
    expect(with_(-1, 0.5).links[0]).toMatchObject({ w: 0.5, learned: 0 });
    expect(with_(0, 1).links).toEqual([]);
    expect(with_(0, 1).recommend(NO_TASTE, ['a'], DEFAULT_SETTINGS).recommendations).toEqual([]);
  });
});
