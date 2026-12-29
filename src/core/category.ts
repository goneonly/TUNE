// '추천 카테고리': which genres stand in the bar above the five songs, and what a pool holds of one genre. No DOM here.
import { GENRES } from './genres.ts';
import type { GenreId } from './genres.ts';
import { vectorsOf } from './shares.ts';
import { inGenre } from './taste.ts';
import type { CoListen, Dataset, Relation, Song, Taste } from './types.ts';

/** Genres in the bar next to '종합'. */
export const TOP_CATEGORIES = 3;
/** With fewer unheard songs of a genre than this the screen asks the server for more of them. */
export const CATEGORY_ENOUGH = 10;
/** With fewer than this the five are not full: more are asked for again, also after songs were taken out. */
export const CATEGORY_LEAST = 5;
/** So many unheard songs of the chosen genre a pool should have; the server adds what is missing. */
export const CATEGORY_WANTED = 12;

/**
 * The genres of the bar: `listened` (most listened first, the order of the recap), then the genres chosen at the sign-up,
 * stronger first (ties in the order of GENRES), until there are three. Fewer when there are no more.
 * `chosen` stays although it is not one of them any more: it takes the last place.
 */
export function topCategories(listened: readonly GenreId[], taste: Taste['genres'], chosen: GenreId | null = null): GenreId[] {
  const liked = GENRES.map(({ id }) => id).filter((id) => (taste[id] ?? 0) > 0).sort((a, b) => taste[b]! - taste[a]!);
  const top = [...new Set([...listened, ...liked])].slice(0, TOP_CATEGORIES);
  if (chosen === null || top.includes(chosen)) return top;
  return [...top.slice(0, TOP_CATEGORIES - 1), chosen];
}

/** How many songs of the genre could be recommended: songs of the pool that are not in `without` (listened to or taken out). */
export function countOfGenre(songs: ReadonlyMap<string, Song>, genre: GenreId, without: ReadonlySet<string>): number {
  const vectors = vectorsOf(songs);
  return [...songs.keys()].filter((id) => !without.has(id) && inGenre(genre, vectors.get(id)!)).length;
}

/** What a pool answer brings for the chosen genre: songs to add, their lines, and the ordinary songs that make room. */
export interface GenreSongs {
  id: GenreId;
  songs: Song[];
  /** Lines with at least one end in `songs`. */
  edges: CoListen[];
  relations: Relation[];
  listenCounts: Record<string, number>;
  /** Songs of the pool that are left out while this genre is chosen, so that the graph stays at 150 songs. */
  without: string[];
}

/** The pool with the songs of a genre added. The pool itself is not changed: '종합' goes on using it as it came. */
export function withGenreSongs(pool: Dataset, more: Omit<GenreSongs, 'id'>): Dataset {
  const out = new Set(more.without);
  const nodes = [...pool.nodes.filter((song) => !out.has(song.id)), ...more.songs];
  const ids = new Set(nodes.map((song) => song.id));
  const inside = (line: { source: string; target: string }) => ids.has(line.source) && ids.has(line.target);
  return {
    nodes,
    edges: [...pool.edges, ...more.edges].filter(inside),
    relations: [...(pool.relations ?? []), ...more.relations].filter(inside),
    listenCounts: { ...pool.listenCounts, ...more.listenCounts },
    ...(pool.prior ? { prior: pool.prior } : {}),
  };
}
