/**
 * The pool of songs that belongs to a state (design doc 25). The server learns more all the time, so the same question gets another answer
 * later. The answer that a state was shown with is therefore kept: for a reload in this browser (one, `tune:pool`), and for an undo in memory.
 */
import { readPool } from '../api/client';
import type { PoolResponse } from '../api/types';
import { GENRES, type GenreId, type Taste } from '../core/types';
import { isRecord } from './profile';

export const POOL_KEY = 'tune:pool';
/** The song set of a state is asked for again only after this long, and only at a reload or another action. */
export const POOL_KEEP_MS = 86_400_000;
/** The same for one that came while a service had trouble, or without the songs of a chosen artist. */
export const POOL_WEAK_MS = 10 * 60_000;
const VERSION = 1;
/** Answers that brought songs of a genre: only the latest are stored. */
const MAX_GENRES = 3;

export interface Kept {
  /** See keyOf(). */
  key: string;
  at: number;
  /** The songs that were taken out when it was asked for: it may lack them. */
  asked: readonly string[];
  pool: PoolResponse;
  /** The categories that were asked about, with the answer that had their songs; null: `pool` itself is the answer. */
  genres: ReadonlyMap<GenreId, PoolResponse | null>;
}

type Source = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const sorted = (record: object) => Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1));

/** What a pool is about. The removed songs are not part of it: they are left out of the calculation here, whether or not the pool has them. */
export const keyOf = (taste: Taste, history: readonly string[]): string =>
  // The small genres stand at the end, and only when there are any: a pool stored before they counted still fits a taste without them.
  JSON.stringify([sorted(taste.genres), sorted(taste.artists), [...taste.eras].sort(), history, ...(taste.small?.length ? [[...taste.small].sort()] : [])]);

/** Whether it can serve these removed songs: one that was brought back is in it, and one that was taken out has a name. */
export function fits({ asked, pool, genres }: Kept, removed: readonly string[]): boolean {
  if (asked.some((id) => !removed.includes(id) && !pool.songs.some((song) => song.id === id))) return false;
  const answers = [pool, ...[...genres.values()].filter((answer) => answer !== null)];
  const named = new Set(answers.flatMap((answer) => [...answer.songs, ...answer.removed ?? [], ...answer.genre?.songs ?? []].map((song) => song.id)));
  return removed.every((id) => asked.includes(id) || named.has(id));
}

export function isFresh({ at, pool }: Kept, now = Date.now()): boolean {
  // A clock that was set back a little is no reason to ask; one that was set back far is.
  return Math.abs(now - at) < (pool.degraded || pool.pendingArtists.length ? POOL_WEAK_MS : POOL_KEEP_MS);
}

// ---- In the browser --------------------------------------------------------

/** The lines are two thirds of an answer; with the places of the songs instead of their ids they are a tenth of that. */
function pack(pool: PoolResponse): unknown {
  const place = new Map([...pool.songs, ...pool.genre?.songs ?? []].map((song, i) => [song.id, i]));
  const lines = (edges: PoolResponse['edges']) => edges.map(({ source, target, score }) => [place.get(source) ?? source, place.get(target) ?? target, score]);
  return { ...pool, edges: lines(pool.edges), ...(pool.genre ? { genre: { ...pool.genre, edges: lines(pool.genre.edges) } } : {}) };
}

function unpack(value: unknown): PoolResponse | null {
  if (!isRecord(value) || !Array.isArray(value.songs)) return null;
  const genre = isRecord(value.genre) && Array.isArray(value.genre.songs) ? value.genre : null;
  const ids = [...value.songs, ...(genre?.songs as unknown[] | undefined) ?? []].map((song) => (isRecord(song) ? song.id : null));
  const id = (at: unknown) => (typeof at === 'number' ? ids[at] : at);
  const lines = (edges: unknown) => (Array.isArray(edges) ? edges.map((e) => (Array.isArray(e) ? { source: id(e[0]), target: id(e[1]), score: e[2] } : null)) : null);
  return readPool({ ...value, edges: lines(value.edges), ...(genre ? { genre: { ...genre, edges: lines(genre.edges) } } : {}) });
}

/** The first line says what it is for, so that anything else need not be read. */
const headOf = (key: string) => `${JSON.stringify([VERSION, key])}\n`;

/** What is stored for this state; null when there is nothing, or nothing that can be used. */
export function readKept(source: Source, key: string): Kept | null {
  try {
    const text = source().getItem(POOL_KEY);
    if (!text?.startsWith(headOf(key))) return null;
    const data: unknown = JSON.parse(text.slice(headOf(key).length));
    if (!isRecord(data) || typeof data.at !== 'number' || !Array.isArray(data.asked) || !Array.isArray(data.genres)) return null;
    const pool = unpack(data.pool);
    if (!pool) return null;
    const genres = new Map<GenreId, PoolResponse | null>();
    for (const entry of data.genres as unknown[]) {
      if (!Array.isArray(entry) || !GENRES.some((g) => g.id === entry[0])) return null;
      const answer = entry[1] === null ? null : unpack(entry[1]);
      if (entry[1] === null || answer) genres.set(entry[0] as GenreId, answer);
    }
    return { key, at: data.at, asked: data.asked.filter((id): id is string => typeof id === 'string'), pool, genres };
  } catch {
    return null;
  }
}

/** Replaces what was stored. A refused write is no problem: the next reload asks the server. */
export function writeKept(source: Source, { key, at, asked, pool, genres }: Kept): void {
  const answers = [...genres].filter(([, answer]) => answer !== null).slice(-MAX_GENRES).map(([id]) => id);
  const stored = [...genres].filter(([id, answer]) => answer === null || answers.includes(id)).map(([id, answer]) => [id, answer && pack(answer)]);
  try {
    source().setItem(POOL_KEY, headOf(key) + JSON.stringify({ at, asked, pool: pack(pool), genres: stored }));
  } catch {
    // Too big together with something else: rather none than an old one.
    dropKept(source);
  }
}

/** Removes it, unless it is the one for this state (another tab may have stored it already). */
export function dropKept(source: Source, except?: string): void {
  try {
    if (except !== undefined && source().getItem(POOL_KEY)?.startsWith(headOf(except))) return;
    source().removeItem(POOL_KEY);
  } catch { /* refused: nothing could be stored either */ }
}
