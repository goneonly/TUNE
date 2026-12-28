// The ways to pick five songs from the same pool (contract, chapter 5).
import { createRecommender, DEFAULT_SETTINGS, NO_TASTE } from '../../src/core/index.ts';
import type { CoListen, Dataset, Settings } from '../../src/core/index.ts';
import { listenInfluence } from '../../src/core/recommend.ts';
import { plain, plainTitle } from '../../scripts/select.mjs';
import { isPlaceholderArtist, isVariantSong } from '../../server/variants.ts';
import { HISTORY_SEEDS, PER_ARTIST, POOL_SIZE } from '../../server/config.ts';
import type { Vectors } from './data.ts';
import type { SongBook } from './pools.ts';
import { AT } from './metrics.ts';

const byValue = (a: { id: string; value: number }, b: { id: string; value: number }) => b.value - a.value || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const best = (ids: readonly string[], valueOf: (id: string) => number) =>
  ids.map((id) => ({ id, value: valueOf(id) })).sort(byValue).slice(0, AT).map((row) => row.id);

/** The songs every method may choose from: the pool without everything that was heard. */
export function candidatesOf(dataset: Dataset, history: readonly string[]): string[] {
  const heard = new Set(history);
  return dataset.nodes.map((song) => song.id).filter((id) => !heard.has(id));
}

/** ① The most listened songs of the training period. */
export const popular = (dataset: Dataset, history: readonly string[]) =>
  best(candidatesOf(dataset, history), (id) => dataset.listenCounts![id]!);

/** ② */
export const oldFormula = (dataset: Dataset, history: readonly string[]) =>
  createRecommender(dataset).recommendOld(history).recommendations.map((r) => r.id);

/** ③, ③' and, with dataset.learned, ⑤ */
export const formula = (dataset: Dataset, history: readonly string[], settings: Settings) =>
  createRecommender(dataset).recommend(NO_TASTE, history, settings).recommendations.map((r) => r.id);

function dotRows(values: Float32Array, dim: number, a: number, b: number) {
  let sum = 0;
  for (let k = 0; k < dim; k++) sum += values[a * dim + k]! * values[b * dim + k]!;
  return sum;
}
const isLearned = ({ info: { dim }, values }: Vectors, row: number) => {
  for (let k = 0; k < dim; k++) if (values[row * dim + k] !== 0) return true;
  return false;
};

/** The average vector of the listened songs, later and repeated listens weighing more (the same weights as in the app). */
export function profileOf(vectors: Vectors, book: SongBook, history: readonly string[], d = DEFAULT_SETTINGS.d): Float64Array {
  const { info: { dim }, values } = vectors;
  const profile = new Float64Array(dim);
  for (const [id, weight] of listenInfluence(history, d)) {
    const row = book.index.get(id);
    if (row !== undefined) for (let k = 0; k < dim; k++) profile[k]! += weight * values[row * dim + k]!;
  }
  const length = Math.sqrt(profile.reduce((sum, x) => sum + x * x, 0));
  return length === 0 ? profile : profile.map((x) => x / length);
}
const near = ({ info: { dim }, values }: Vectors, profile: Float64Array, row: number) => {
  let sum = 0;
  for (let k = 0; k < dim; k++) sum += profile[k]! * values[row * dim + k]!;
  return sum;
};

/** ④ The closest songs to the average of the listened songs. */
export function vectorsOnly(dataset: Dataset, history: readonly string[], vectors: Vectors, book: SongBook) {
  const profile = profileOf(vectors, book, history);
  return best(candidatesOf(dataset, history), (id) => near(vectors, profile, book.index.get(id)!));
}

/** For ⑤: the learned value of every pair of songs of the pool that both have a vector. */
export function learnedPairs(dataset: Dataset, vectors: Vectors, book: SongBook): CoListen[] {
  const known = dataset.nodes.map((song) => ({ id: song.id, row: book.index.get(song.id)! })).filter(({ row }) => isLearned(vectors, row))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const pairs: CoListen[] = [];
  for (let i = 0; i < known.length; i++) {
    for (let j = i + 1; j < known.length; j++) {
      const score = Math.min(1, Math.max(0, dotRows(vectors.values, vectors.info.dim, known[i]!.row, known[j]!.row)));
      pairs.push({ source: known[i]!.id, target: known[j]!.id, score });
    }
  }
  return pairs;
}

export type Near = 'average' | 'latest';
/**
 * Extra, not one of the five methods: the ids of a pool in which up to `places` of the 150 went to the nearest songs by vector.
 * They push out the last songs of the pool that were not heard. The limits of the pool hold: no variants, one song per
 * title and artist, PER_ARTIST per artist. 'average': near the average of the listens; 'latest': near one of the latest ones.
 */
export function widened(dataset: Dataset, history: readonly string[], vectors: Vectors, book: SongBook, places: number, how: Near, removed: readonly string[] = []): string[] {
  const heard = new Set([...history, ...removed]);
  const artistOf = (row: number) => plain(book.songs[row]!.artists[0]?.name ?? book.songs[row]!.artist);
  const keyOf = (row: number) => `${plainTitle(book.songs[row]!.title)}\u0000${artistOf(row)}`;
  const rows = dataset.nodes.map((song) => book.index.get(song.id)!);
  const inPool = new Set(rows);
  const keys = new Set(rows.map(keyOf));
  const perArtist = new Map<string, number>();
  for (const row of rows) perArtist.set(artistOf(row), (perArtist.get(artistOf(row)) ?? 0) + 1);

  const profile = profileOf(vectors, book, history);
  const latest = [...new Set([...history].reverse())].slice(0, HISTORY_SEEDS).map((id) => book.index.get(id)).filter((row) => row !== undefined);
  const valueOf = (row: number) => (how === 'average' ? near(vectors, profile, row)
    : latest.reduce((top, other) => Math.max(top, dotRows(vectors.values, vectors.info.dim, row, other)), 0));
  const ranked = book.songs.map((song, row) => ({ id: song.id, row, value: valueOf(row) })).filter((x) => x.value > 0).sort(byValue);
  const added: string[] = [];
  for (const { id, row } of ranked) {
    if (added.length >= places) break;
    const song = book.songs[row]!;
    if (inPool.has(row) || heard.has(id) || keys.has(keyOf(row)) || (perArtist.get(artistOf(row)) ?? 0) >= PER_ARTIST) continue;
    if (song.title === '' || isVariantSong(song) || isPlaceholderArtist(song.artists[0]?.name ?? song.artist)) continue;
    keys.add(keyOf(row));
    perArtist.set(artistOf(row), (perArtist.get(artistOf(row)) ?? 0) + 1);
    added.push(id);
  }
  const ids = dataset.nodes.map((song) => song.id);
  let over = ids.length + added.length - POOL_SIZE;
  for (let i = ids.length - 1; i >= 0 && over > 0; i--) if (!heard.has(ids[i]!)) { ids.splice(i, 1); over--; }
  return [...ids, ...added];
}
