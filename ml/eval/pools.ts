// The pool of every case, built once by the real server code and kept on disk in a short form (it does not depend on the method).
import { cleanHistory, NO_TASTE } from '../../src/core/index.ts';
import type { Dataset, Relation, Song } from '../../src/core/index.ts';
import type { PoolService } from '../../server/pool.ts';
import { NoSongsError } from '../../server/pool.ts';
import type { Case, OutSong } from './data.ts';

/** How much of the history counts: all of it (at most 100), or only the last few listens. */
export const CUTS = { full: 100, last10: 10, last3: 3 } as const;
export type Cut = keyof typeof CUTS;

/** Positions instead of ids: songs in songs.jsonl, tags in SongBook.tagNames, lines within the pool. */
export interface StoredPool {
  songs: number[];
  /** Per song: tag, count, tag, count ... */
  tags: number[][];
  /** source, target, score, source ... */
  edges: number[];
  relations: [number, number, Relation['kind'], number][];
  degraded: boolean;
}

export interface SongBook { songs: OutSong[]; index: Map<string, number>; tagNames: string[]; tagIndex: Map<string, number> }

export function songBook(songs: OutSong[]): SongBook {
  const tagNames = [...new Set(songs.flatMap((song) => song.tags.map((tag) => tag.name)))].sort();
  return { songs, index: new Map(songs.map((song, i) => [song.id, i])), tagNames, tagIndex: new Map(tagNames.map((name, i) => [name, i])) };
}

const everything = { has: () => true };
/** The listens a method may see, cleaned up like in the app and then cut. */
export const historyOf = (row: Pick<Case, 'history'>, cut: Cut) => cleanHistory(row.history, everything).slice(-CUTS[cut]);

/** Songs heard before the cut that are not in the history: they are no candidates, whatever the method (contract, chapter 7). */
export function removedOf(row: Pick<Case, 'heard'>, history: readonly string[]): string[] {
  const visible = new Set(history);
  return [...new Set(row.heard ?? [])].filter((id) => !visible.has(id));
}

export async function buildPool(service: PoolService, book: SongBook, history: string[], removed: string[] = []): Promise<StoredPool> {
  let answer;
  try {
    answer = await service.build({ taste: NO_TASTE, history, ...(removed.length > 0 ? { removed } : {}) }, new AbortController().signal);
  } catch (error) {
    if (error instanceof NoSongsError) return { songs: [], tags: [], edges: [], relations: [], degraded: false };
    throw error;
  }
  const at = new Map(answer.songs.map((song, i) => [song.id, i]));
  return {
    songs: answer.songs.map((song) => book.index.get(song.id)!),
    tags: answer.songs.map((song) => song.tags.flatMap(({ name, count }) => [book.tagIndex.get(name)!, count])),
    edges: answer.edges.flatMap(({ source, target, score }) => [at.get(source)!, at.get(target)!, score]),
    relations: (answer.relations ?? []).map(({ source, target, kind, strength }) => [at.get(source)!, at.get(target)!, kind, strength]),
    degraded: answer.degraded,
  };
}

/** The stored pool as the data set the app would get. */
export function datasetOf(pool: StoredPool, book: SongBook): Dataset {
  const connected = new Set(pool.edges.filter((_, i) => i % 3 !== 2));
  const nodes = pool.songs.map((position, i): Song => {
    const { id, title, artist, region, releaseDate, artists } = book.songs[position]!;
    const flat = pool.tags[i]!;
    const tags = Array.from({ length: flat.length / 2 }, (_, k) => ({ name: book.tagNames[flat[2 * k]!]!, count: flat[2 * k + 1]! }));
    return { id, title, artist, region, releaseDate, artists, tags, tagOnly: !connected.has(i) };
  });
  const idOf = (i: number) => nodes[i]!.id;
  return {
    nodes,
    edges: Array.from({ length: pool.edges.length / 3 }, (_, k) => (
      { source: idOf(pool.edges[3 * k]!), target: idOf(pool.edges[3 * k + 1]!), score: pool.edges[3 * k + 2]! })),
    relations: pool.relations.map(([a, b, kind, strength]) => ({ source: idOf(a), target: idOf(b), kind, strength })),
    listenCounts: Object.fromEntries(pool.songs.map((position) => [book.songs[position]!.id, Math.max(1, book.songs[position]!.listens)])),
  };
}
