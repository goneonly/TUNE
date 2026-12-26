// Pure calculation behind the app. No DOM here; see types.ts for the contract.
import { buildGraph } from './graph.ts';
import { cleanHistory } from './history.ts';
import { recommendOld } from './old.ts';
import { recommend } from './recommend.ts';
import { vectorizeTags } from './tags.ts';
import type { TagVector } from './tags.ts';
import { pickTasteSongs, tasteVector } from './taste.ts';
import type { Dataset, Recommender } from './types.ts';

export * from './types.ts';
export { cleanHistory } from './history.ts';
export { vectorizeTags } from './tags.ts';
export { genresOf } from './taste.ts';
export { genreShares } from './shares.ts';
export { hasFeedback, moveSong, removeSong, restoreSong } from './feedback.ts';
export type { GenreShare } from './shares.ts';
export { listenRecap, RECAP_KINDS, RECAP_SIZE } from './recap.ts';
export type { Recap, RecapKind, RecapRow } from './recap.ts';
export { AREA_PAD, genreGroups, linkDistance, mainGenres, MIN_GROUP } from './groups.ts';
export type { GenreGroup, GroupCircle, GroupPoint } from './groups.ts';
export { KOREAN_NAMES } from './aliases.ts';
export type { TagVector } from './tags.ts';

/** vectors defaults to the document's tag values; tests may pass their own. */
export function createRecommender(
  dataset: Dataset,
  vectors: ReadonlyMap<string, TagVector> = vectorizeTags(dataset.nodes),
): Recommender {
  const songs = new Map(dataset.nodes.map((song) => [song.id, song]));
  const graph = buildGraph(dataset, vectors);
  return {
    songs,
    links: graph.links,
    recommend: (taste, history, settings, feedback) => recommend(
      graph, tasteVector(taste.genres), pickTasteSongs(graph, songs, taste), cleanHistory(history, songs), settings, feedback),
    recommendOld: (history, feedback) => recommendOld(graph, cleanHistory(history, songs), feedback?.removed),
  };
}
