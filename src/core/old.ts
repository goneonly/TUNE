// The old formula, kept only for comparison, docs 5.6. It knows nothing about the sign-up taste.
import type { Graph } from './graph.ts';
import { byValueThenId } from './order.ts';
import { PICKS } from './recommend.ts';
import { growTree } from './tree.ts';
import type { Start } from './tree.ts';
import { ME } from './types.ts';
import type { Recommendation, Result } from './types.ts';

/** history must already be clean (see cleanHistory). removed songs are never recommended (live catalog docs 14). */
export function recommendOld(graph: Graph, history: readonly string[], removed: readonly string[] = []): Result {
  const { ids, index, rawScores } = graph;
  let strongest = 0;
  for (const row of rawScores) for (const score of row.values()) strongest = Math.max(strongest, score);
  const steps = rawScores.map((row) => [...row].map(([to, score]) => ({ to, value: score / strongest })));

  const starts = new Map(history.map((id): [number, Start] => [index.get(id)!, { value: 1, origin: 'listen' }]));
  const tree = growTree(ids, starts, steps, (a, b) => ({ weight: rawScores[a]!.get(b)! / strongest, tagOnlyLink: false }));

  const recommendations = [...tree.values()]
    .filter(({ id }) => id !== ME && !starts.has(index.get(id)!) && !removed.includes(id))
    .sort((x, y) => byValueThenId(x.strength, x.id, y.strength, y.id))
    .slice(0, PICKS)
    .map(({ id, strength }, i): Recommendation => ({ id, rank: i + 1, score: strength, breakdown: null }));

  return { root: ME, recommendations, tree, tasteSongs: [], tasteWeight: 0 };
}
