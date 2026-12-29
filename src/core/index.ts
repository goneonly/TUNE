// Pure calculation behind the app. No DOM here; see types.ts for the contract.
import { buildGraph } from './graph.ts';
import { cleanHistory } from './history.ts';
import { recommendOld } from './old.ts';
import { recommend } from './recommend.ts';
import { vectorizeTags } from './tags.ts';
import type { TagVector } from './tags.ts';
import { chosenSmall } from './small-genres.ts';
import { pickTasteSongs, tasteVector } from './taste.ts';
import type { Dataset, Recommender } from './types.ts';

export * from './types.ts';
export { cleanHistory } from './history.ts';
export { vectorizeTags } from './tags.ts';
export { genresOf, inGenre } from './taste.ts';
export { genreShares } from './shares.ts';
export { hasFeedback, moveSong, removeSong, restoreSong } from './feedback.ts';
export type { GenreShare } from './shares.ts';
export { listenRecap, playedRecap, RECAP_KINDS, RECAP_SIZE } from './recap.ts';
export type { PlayedSong, Recap, RecapKind, RecapRow } from './recap.ts';
export { AREA_PAD, genreGroups, linkDistance, mainGenres, MIN_GROUP } from './groups.ts';
export type { GenreGroup, GroupCircle, GroupPoint } from './groups.ts';
export { CATEGORY_ENOUGH, CATEGORY_LEAST, CATEGORY_WANTED, countOfGenre, TOP_CATEGORIES, topCategories, withGenreSongs } from './category.ts';
export type { GenreSongs } from './category.ts';
export { EVIDENCE_KEYS, mergeEvidence, NO_EVIDENCE, readIntent } from './intent.ts';
export type { Evidence, Intent } from './intent.ts';
export { cleanSmall, fewOfSmall, genreText, SMALL_GENRES, smallGenreLabel, smallGenreOf, smallGenresOf } from './small-genres.ts';
export type { SmallGenreId } from './small-genres.ts';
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
    recommend: (taste, history, settings, feedback, genre) => recommend(
      graph, tasteVector(taste.genres, taste.small), pickTasteSongs(graph, songs, taste), cleanHistory(history, songs), settings, feedback, genre,
      chosenSmall(taste).length > 0 ? (id) => songs.get(id)!.artists[0]!.name : null, dataset.prior ?? null),
    recommendOld: (history, feedback) => recommendOld(graph, cleanHistory(history, songs), feedback?.removed),
  };
}
