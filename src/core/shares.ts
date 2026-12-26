// '내 음악 취향': the share of each genre in what the recommendation starts from. No DOM here.
import { GENRES } from './genres.ts';
import type { GenreId } from './genres.ts';
import { cleanHistory } from './history.ts';
import { listenInfluence } from './recommend.ts';
import { vectorizeTags } from './tags.ts';
import type { TagVector } from './tags.ts';
import { genreFit, genresOf } from './taste.ts';
import type { Settings, Song, Taste } from './types.ts';

export interface GenreShare { genre: GenreId; share: number }

/** Tag vectors per song map, so that the same pool is vectorised once (the same values as createRecommender's graph). */
const vectorCache = new WeakMap<ReadonlyMap<string, Song>, Map<string, TagVector>>();
export function vectorsOf(songs: ReadonlyMap<string, Song>): ReadonlyMap<string, TagVector> {
  let vectors = vectorCache.get(songs);
  if (!vectors) {
    vectors = vectorizeTags([...songs.values()]);
    vectorCache.set(songs, vectors);
  }
  return vectors;
}

/**
 * The share of each genre in my taste, with the same final weights as the recommendation (recommend.ts):
 * - The sign-up taste counts tasteWeight (Result.tasteWeight), split over the chosen genres by strength (1 or 2):
 *   genre g gets tasteWeight * strength(g) / sum of strengths.
 * - Each listened song (clean history; weight elapsed^-d summed over its listens, the latest listen elapsed = 1)
 *   counts (1 - tasteWeight) * weight / total weight, split over its own genres (genresOf its tag vector)
 *   in proportion to genreFit.
 * - A song without a genre is '기타': its part is left out, as is the taste part when no genre was chosen,
 *   and the rest is renormalised so that the shares sum to 1.
 * Sorted by share, descending; ties in the order of GENRES. Zero shares are left out. Empty when nothing has a genre.
 */
export function genreShares(
  taste: Pick<Taste, 'genres'>,
  songs: ReadonlyMap<string, Song>,
  history: readonly string[],
  settings: Pick<Settings, 'd'>,
  tasteWeight: number,
  vectors: ReadonlyMap<string, TagVector> = vectorsOf(songs),
): GenreShare[] {
  const raw = new Map<GenreId, number>();
  const add = (genre: GenreId, value: number) => raw.set(genre, (raw.get(genre) ?? 0) + value);

  const chosen = GENRES.map(({ id }) => ({ id, strength: taste.genres[id] ?? 0 })).filter((g) => g.strength > 0);
  const strengthSum = chosen.reduce((sum, g) => sum + g.strength, 0);
  if (tasteWeight > 0) for (const { id, strength } of chosen) add(id, (tasteWeight * strength) / strengthSum);

  const influence = listenInfluence(cleanHistory(history, songs), settings.d);
  const listenTotal = [...influence.values()].reduce((sum, w) => sum + w, 0);
  for (const [id, w] of influence) {
    const vector = vectors.get(id) ?? new Map<string, number>();
    const fits = genresOf(vector).map((genre) => ({ genre, fit: genreFit(genre, vector) }));
    const fitSum = fits.reduce((sum, f) => sum + f.fit, 0);
    if (fitSum === 0) continue; // '기타'
    const part = ((1 - tasteWeight) * w) / listenTotal;
    for (const { genre, fit } of fits) add(genre, (part * fit) / fitSum);
  }

  const total = [...raw.values()].reduce((sum, x) => sum + x, 0);
  if (!(total > 0)) return [];
  return GENRES.map(({ id }) => ({ genre: id as GenreId, share: (raw.get(id) ?? 0) / total }))
    .filter((g) => g.share > 0)
    .sort((a, b) => (Math.abs(b.share - a.share) < 1e-12 ? 0 : b.share - a.share)); // stable: ties keep the GENRES order
}
