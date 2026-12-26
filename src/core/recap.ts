// '리캡': Top 10 of what was listened to, by plain counts (no recency weight). No DOM here.
import { ERAS, GENRES, eraOf } from './genres.ts';
import { cleanHistory } from './history.ts';
import { vectorsOf } from './shares.ts';
import type { TagVector } from './tags.ts';
import { genreFit, genresOf } from './taste.ts';
import type { Song } from './types.ts';

export const RECAP_SIZE = 10;
export type RecapKind = 'artists' | 'songs' | 'genres' | 'eras' | 'albums';
/** The order of the buttons in the view. */
export const RECAP_KINDS: readonly RecapKind[] = ['artists', 'songs', 'genres', 'eras', 'albums'];

export interface RecapRow {
  /** artist id, song id, genre id, era id, or `<album name, trimmed, lower case>|<main artist id>`. */
  key: string;
  /** Artist name, song title, Korean genre label, Korean era label, or album name (trimmed). */
  label: string;
  /** songs: Song.artist (the credit as it came); albums: the main artist's name; otherwise null. */
  sub: string | null;
  /** Listens. Fractional for genres (a song is split over its genres). */
  count: number;
  /** songs, artists, albums: count / counted. genres: count / listens that have a genre. eras: count / listens that have an era. */
  share: number;
}

export interface Recap {
  /** Listens in the cleaned history, known or not (cleanHistory with every id known). */
  total: number;
  /** Listens whose song is in `songs`: the ones that were counted. */
  counted: number;
  artists: RecapRow[]; songs: RecapRow[]; genres: RecapRow[]; eras: RecapRow[]; albums: RecapRow[];
}

interface Entry { key: string; label: string; sub: string | null; count: number; last: number }

/** Counts per key. A repeat adds up and takes the newer label (the most recent spelling) and position. */
function tally() {
  const map = new Map<string, Entry>();
  return {
    add(key: string, label: string, sub: string | null, last: number, n = 1): void {
      const entry = map.get(key);
      if (entry) Object.assign(entry, { label, sub, last, count: entry.count + n });
      else map.set(key, { key, label, sub, count: n, last });
    },
    entries: () => [...map.values()],
  };
}

const SAME = 1e-9;

/** Sorts, cuts to the top 10 and gives each row its share of `denominator`; no denominator means nothing to show. */
function rows(entries: Entry[], denominator: number, tie: (a: Entry, b: Entry) => number): RecapRow[] {
  if (!(denominator > 0)) return [];
  return entries
    .sort((a, b) => (Math.abs(b.count - a.count) > SAME ? b.count - a.count : tie(a, b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)))
    .slice(0, RECAP_SIZE)
    .map(({ key, label, sub, count }) => ({ key, label, sub, count, share: count / denominator }));
}

const sum = (entries: readonly Entry[]) => entries.reduce((s, e) => s + e.count, 0);
const recent = (a: Entry, b: Entry) => b.last - a.last;

export function listenRecap(
  history: readonly string[],
  songs: ReadonlyMap<string, Song>,
  vectors: ReadonlyMap<string, TagVector> = vectorsOf(songs),
): Recap {
  const total = cleanHistory(history, { has: () => true }).length;
  const listens = cleanHistory(history, songs);
  const counted = listens.length;
  if (counted === 0) return { total, counted, artists: [], songs: [], genres: [], eras: [], albums: [] };

  const bySong = tally(), byArtist = tally(), byAlbum = tally(), byEra = tally(), byGenre = tally();
  listens.forEach((id, i) => {
    const song = songs.get(id)!;
    bySong.add(song.id, song.title, song.artist, i);

    const seen = new Set<string>();
    for (const { id: artistId, name } of song.artists) {
      const label = name.trim();
      if (seen.has(artistId)) continue;
      seen.add(artistId);
      if (label === '' || /^\[unknown\]$/i.test(label)) continue;
      byArtist.add(artistId, label, null, i);
    }

    const album = song.album?.trim();
    const main = song.artists[0];
    if (album && main) byAlbum.add(`${album.toLowerCase()}|${main.id}`, album, main.name, i);

    const era = eraOf(song.releaseDate);
    if (era !== null) byEra.add(era, ERAS.find((e) => e.id === era)!.label, null, i);

    const vector = vectors.get(song.id) ?? new Map<string, number>();
    const fits = genresOf(vector).map((genre) => ({ genre, fit: genreFit(genre, vector) }));
    const fitSum = fits.reduce((s, f) => s + f.fit, 0);
    if (fitSum > 0) {
      for (const { genre, fit } of fits) byGenre.add(genre, GENRES.find((g) => g.id === genre)!.label, null, i, fit / fitSum);
    }
  });

  const genreAt = (e: Entry) => GENRES.findIndex((g) => g.id === e.key);
  const eraAt = (e: Entry) => ERAS.findIndex((x) => x.id === e.key);
  const eras = byEra.entries(), genres = byGenre.entries();
  return {
    total, counted,
    artists: rows(byArtist.entries(), counted, recent),
    songs: rows(bySong.entries(), counted, recent),
    genres: rows(genres, sum(genres), (a, b) => genreAt(a) - genreAt(b)),
    eras: rows(eras, sum(eras), (a, b) => eraAt(a) - eraAt(b)),
    albums: rows(byAlbum.entries(), counted, recent),
  };
}
