/** A small stand-in for the calculation: results around ME that tests can predict. Used with vi.mock of createRecommender. */
import { vi } from 'vitest';
import { userOrder } from '../src/core/feedback';
import { ME, type Breakdown, type Dataset, type Recommender, type Result, type TreeNode } from '../src/core/types';

/** Every recommender that was made, newest last. */
export const made: Recommender[] = [];
export const lastRecommender = () => made.at(-1)!;

/**
 * Star-shaped results around ME. The new formula recommends the first 5 unheard songs of the pool, the old one the last 5.
 * The 1st song (because of BTS) and the 9th (because of the first genre) are taste songs.
 * Like the real one, removed songs are left out and the moves decide the order (live catalog docs 14).
 */
/** Tests set `control.fail` to see what the app does with a pool that the calculation cannot use. */
export const control = { fail: false };

export function fakeRecommender(dataset: Dataset): Recommender {
  if (control.fail) throw new Error('a pool that cannot be used');
  const songs = new Map(dataset.nodes.map((song) => [song.id, song]));
  const ids = dataset.nodes.map((song) => song.id);
  const second = ids[8];
  const star = (history: readonly string[], pick: (rest: string[]) => string[], taste: string[]): Result => {
    const heardIds = history.filter((id) => songs.has(id));
    const root: TreeNode = { id: ME, parent: null, strength: 1, depth: 0, weight: 0, tagOnlyLink: false, origin: null };
    const tree = new Map<string, TreeNode>([[ME, root]]);
    if (!taste.length && !heardIds.length) return { root: ME, recommendations: [], tree, tasteSongs: [], tasteWeight: 0 };
    for (const id of ids) {
      const heard = heardIds.lastIndexOf(id);
      const origin = heard < 0 ? 'taste' : taste.includes(id) ? 'both' : 'listen';
      tree.set(id, { id, parent: ME, strength: 0.5, depth: 1, weight: heard < 0 ? 0.1 : (heard + 1) / heardIds.length, tagOnlyLink: false, origin });
    }
    const breakdown = (id: string): Breakdown => ({
      link: taste.includes(id) ? { kind: 'me', parent: ME, weight: 0.42 } : { kind: 'song', parent: second ?? ME, w: 0.6, coListen: 0.8, tagSim: 0.4 },
      tasteMultiplier: 1.8, walk: { from: ME, value: 0.0123 },
      combined: { value: 0.02, shares: heardIds.length ? [{ from: ME, share: 0.6 }, { from: heardIds.at(-1)!, share: 0.4 }] : [{ from: ME, share: 1 }] },
      diversity: { relevance: 0.7, penalty: 0.1, similarTo: ids[1] ?? null, finalScore: 0.6 },
    });
    return {
      root: ME, tree, tasteWeight: taste.length ? Math.max(0.2, 1 / (heardIds.length + 1)) : 0,
      tasteSongs: taste.map((id) => ({ id, score: 1, share: 1 / taste.length, reasons: id === ids[0] ? { genres: [], artist: 'BTS', era: null } : { genres: ['jazz'], artist: null, era: null } })),
      recommendations: pick(ids.filter((id) => !heardIds.includes(id))).map((id, i) => ({ id, rank: i + 1, score: 0.9 - i / 10, breakdown: taste.length ? breakdown(id) : null })),
    };
  };
  const tasteIds = [ids[0], second].filter((id): id is string => id !== undefined);
  const recommender: Recommender = {
    songs,
    links: dataset.edges.map((e) => ({ a: e.source, b: e.target, w: 0.5, coListen: 0.5, tagSim: 0 })),
    recommend: vi.fn((_taste, history, _settings, feedback) => star(history,
      (rest) => userOrder(rest.filter((id) => !feedback?.removed.includes(id)).slice(0, 5), feedback?.moves ?? []), tasteIds)),
    recommendOld: vi.fn((history, feedback) => star(history, (rest) => rest.filter((id) => !feedback?.removed.includes(id)).slice(-5).reverse(), [])),
  };
  made.push(recommender);
  return recommender;
}
