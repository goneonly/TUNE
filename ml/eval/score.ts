// What is calculated for one case: all methods with fixed settings, or the tuning grids.
import { createRecommender, DEFAULT_SETTINGS, NO_TASTE, vectorizeTags } from '../../src/core/index.ts';
import type { Dataset, Settings } from '../../src/core/index.ts';
import type { Vectors } from './data.ts';
import { candidatesOf, formula, learnedPairs, oldFormula, popular, vectorsOnly, widened } from './methods.ts';
import type { Near } from './methods.ts';
import { ceiling, likeness, ndcg, recall } from './metrics.ts';
import type { SongBook } from './pools.ts';

export interface Mix extends Settings { share: number }

const grid = <T, U>(as: readonly T[], bs: readonly U[]) => as.flatMap((a) => bs.map((b) => [a, b] as const));
const settingsOf = (alphas: number[], ds: number[], lambdas: number[]): Settings[] =>
  grid(grid(alphas, ds), lambdas).map(([[alpha, d], lambda]) => ({ alpha, d, lambda }));

/** ③': 5 x 2 x 2 = 20 combinations of the present formula. Few, because there are only about 300 val cases. */
export const PRESENT_GRID: Settings[] = settingsOf([0.1, 0.15, 0.25, 0.4, 0.6], [0.4, 0.86], [0.7, 1]);
/** ⑤: also 5 x 2 x 2 = 20. Share 0 is the present formula, and every setting here is in PRESENT_GRID too. */
export const MIXED_GRID: Mix[] = grid([0, 0.25, 0.5, 0.75, 1], settingsOf([0.25, 0.4], [0.86], [0.7, 1]))
  .map(([share, settings]) => ({ share, ...settings }));

/** NDCG@5 of every combination, in the order of the grid. */
export function tunePresent(dataset: Dataset, history: string[], targets: ReadonlySet<string>): number[] {
  const recommender = createRecommender(dataset);
  return PRESENT_GRID.map((settings) => ndcg(recommender.recommend(NO_TASTE, history, settings).recommendations.map((r) => r.id), targets));
}

export function tuneMixed(dataset: Dataset, history: string[], targets: ReadonlySet<string>, vectors: Vectors, book: SongBook): number[] {
  const pairs = learnedPairs(dataset, vectors, book);
  let share = NaN;
  let recommender = createRecommender(dataset);
  return MIXED_GRID.map((mix) => {
    if (mix.share !== share) { share = mix.share; recommender = createRecommender({ ...dataset, learned: { pairs, share } }); }
    return ndcg(recommender.recommend(NO_TASTE, history, mix).recommendations.map((r) => r.id), targets);
  });
}

export interface Scored { ndcg: number; recall: number; picks: number[]; artists: number; likeness: number }
export interface CaseScores {
  case: string; kr: boolean; krAny: boolean; pool: number; ceiling: number;
  /** Method name -> numbers; the learned ones once per seed ("mixed-s1"). */
  methods: Record<string, Scored>;
}
export interface Frozen { present: Settings; mixed: Mix }

export function scoreCase(
  row: { case: string; kr: boolean; targets: string[]; heard?: string[] }, dataset: Dataset, history: string[], frozen: Frozen | null, vectors: readonly Vectors[], book: SongBook,
): CaseScores {
  const targets = new Set(row.targets);
  const visible = new Set(history);
  const heard = new Set(row.heard ?? []);
  const wrong = dataset.nodes.find((song) => heard.has(song.id) && !visible.has(song.id));
  if (wrong) throw new Error(`case ${row.case}: the pool holds a song that was heard before the history`);
  const tags = vectorizeTags(dataset.nodes);
  const measure = (picks: string[]): Scored => {
    if (picks.some((id) => visible.has(id) || heard.has(id))) throw new Error(`case ${row.case}: a heard song was recommended`);
    return numbers(picks);
  };
  const numbers = (picks: string[]): Scored => ({
    ndcg: ndcg(picks, targets), recall: recall(picks, targets), picks: picks.map((id) => book.index.get(id)!),
    artists: new Set(picks.map((id) => book.songs[book.index.get(id)!]!.artists[0]?.id)).size, likeness: likeness(picks, tags),
  });
  const methods: Record<string, Scored> = {
    popular: measure(popular(dataset, history)), old: measure(oldFormula(dataset, history)), present: measure(formula(dataset, history, DEFAULT_SETTINGS)),
  };
  if (frozen) methods.tuned = measure(formula(dataset, history, frozen.present));
  for (const one of vectors) {
    methods[`vectors-s${one.info.seed}`] = measure(vectorsOnly(dataset, history, one, book));
    if (!frozen) continue;
    const { share, ...settings } = frozen.mixed;
    const learned = { pairs: learnedPairs(dataset, one, book), share };
    methods[`mixed-s${one.info.seed}`] = measure(formula({ ...dataset, learned }, history, settings));
  }
  return { case: row.case, kr: row.kr, krAny: row.targets.some((id) => book.songs[book.index.get(id)!]!.region === 'KR'), pool: dataset.nodes.length, ceiling: ceiling(candidatesOf(dataset, history), targets), methods };
}

export interface Wide { places: number; how: Near }
/** The extra: places for the nearest songs by vector. 0 places is the pool as it is. */
export const WIDE_GRID: Wide[] = grid([10, 20, 30], ['average', 'latest'] as const).map(([places, how]) => ({ places, how }));

/** Per choice: the share of the targets that the changed pool holds. */
export function widenCase(targets: ReadonlySet<string>, dataset: Dataset, history: string[], vectors: Vectors, book: SongBook, choices: readonly Wide[], removed: readonly string[] = []): number[] {
  const heard = new Set(history);
  return choices.map(({ places, how }) => ceiling(widened(dataset, history, vectors, book, places, how, removed).filter((id) => !heard.has(id)), targets));
}
