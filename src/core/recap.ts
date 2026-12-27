// '리캡': Top 10 of what was listened to, by plain counts (no recency weight). No DOM here.
import { ERAS, GENRES, eraOf } from './genres.ts';
import { cleanHistory } from './history.ts';
import { vectorsOf } from './shares.ts';
import { smallGenreLabel, smallGenreOf } from './small-genres.ts';
import type { SmallGenreId } from './small-genres.ts';
import type { GenreId } from './genres.ts';
import type { TagVector } from './tags.ts';
import { genreFit, genresOf } from './taste.ts';
import type { Song, Tag } from './types.ts';

export const RECAP_SIZE = 10;
export type RecapKind = 'artists' | 'songs' | 'genres' | 'eras' | 'albums';
/** The order of the buttons in the view. */
export const RECAP_KINDS: readonly RecapKind[] = ['artists', 'songs', 'genres', 'eras', 'albums'];

export interface RecapRow {
  /** artist id, song id, genre id, era id, or `<album name, trimmed, lower case>|<main artist id>`. */
  key: string;
  /** Artist name, song title, Korean genre label, Korean era label, or album name (trimmed). */
  label: string;
  /** songs: Song.artist (the credit as it came); albums: the main artist's name; genres: the 2 small genres heard most in it, or null; otherwise null. */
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

/** Listens per small genre, below the big genre that fits a song best: the two heard most are written below the big one. */
function smallTally() {
  const found = new Map<string, Map<SmallGenreId, number>>();
  return {
    add(tags: readonly Tag[], big: GenreId | undefined, n: number): void {
      const small = smallGenreOf(tags, big);
      if (big === undefined || small === null) return;
      const within = found.get(big) ?? new Map<SmallGenreId, number>();
      found.set(big, within.set(small, (within.get(small) ?? 0) + n));
    },
    name(genres: readonly Entry[]): void {
      for (const genre of genres) {
        const most = [...(found.get(genre.key) ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 2);
        if (most.length) genre.sub = most.map(([id]) => smallGenreLabel(id)).join(', ');
      }
    },
  };
}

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
  const smalls = smallTally();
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
    smalls.add(song.tags, fits[0]?.genre, 1);
    const fitSum = fits.reduce((s, f) => s + f.fit, 0);
    if (fitSum > 0) {
      for (const { genre, fit } of fits) byGenre.add(genre, GENRES.find((g) => g.id === genre)!.label, null, i, fit / fitSum);
    }
  });

  const genreAt = (e: Entry) => GENRES.findIndex((g) => g.id === e.key);
  const eraAt = (e: Entry) => ERAS.findIndex((x) => x.id === e.key);
  const eras = byEra.entries(), genres = byGenre.entries();
  smalls.name(genres);
  return {
    total, counted,
    artists: rows(byArtist.entries(), counted, recent),
    songs: rows(bySong.entries(), counted, recent),
    genres: rows(genres, sum(genres), (a, b) => genreAt(a) - genreAt(b)),
    eras: rows(eras, sum(eras), (a, b) => eraAt(a) - eraAt(b)),
    albums: rows(byAlbum.entries(), counted, recent),
  };
}

/** A song with the number of its listens, as a music platform reports it. */
export interface PlayedSong {
  title: string;
  /** The credit as it came. */
  artist: string;
  /** Credited artists, the main one first; `id` null when the platform does not say. */
  artists: readonly { id: string | null; name: string }[];
  album: string | null;
  count: number;
  /** Bigger = heard later: decides ties. */
  last: number;
  /** From the catalog; null or empty when unknown. */
  releaseDate: string | null;
  vector: TagVector;
}

/** The recap of a platform's songs: every listen counts, also the same song twice in a row, as on the platform. */
export function playedRecap(songs: readonly PlayedSong[]): { recap: Recap; genreShare: number; eraShare: number } {
  const counted = songs.reduce((s, song) => s + song.count, 0);
  const nameKey = (name: string) => name.normalize('NFKC').trim().toLowerCase();
  // An artist that has an id somewhere is the same one where only the name came.
  const idOfName = new Map(songs.flatMap((song) => song.artists.flatMap((a) => (a.id ? [[nameKey(a.name), a.id] as const] : []))));
  const keyOf = (artist: { id: string | null; name: string }) => artist.id ?? idOfName.get(nameKey(artist.name)) ?? nameKey(artist.name);

  const bySong = tally(), byArtist = tally(), byAlbum = tally(), byEra = tally(), byGenre = tally();
  const smalls = smallTally();
  for (const song of [...songs].sort((a, b) => a.last - b.last)) {
    const { count, last } = song;
    const main = song.artists[0] ?? { id: null, name: song.artist };
    const mainKey = keyOf(main);
    bySong.add(`${song.title.trim().toLowerCase()}|${mainKey}`, song.title, song.artist, last, count);
    for (const [key, name] of new Map(song.artists.map((a) => [keyOf(a), a.name.trim()]))) {
      if (name !== '' && !/^\[unknown\]$/i.test(name)) byArtist.add(key, name, null, last, count);
    }
    const album = song.album?.trim();
    if (album) byAlbum.add(`${album.toLowerCase()}|${mainKey}`, album, main.name, last, count);
    const era = eraOf(song.releaseDate);
    if (era !== null) byEra.add(era, ERAS.find((e) => e.id === era)!.label, null, last, count);
    const fits = genresOf(song.vector).map((genre) => ({ genre, fit: genreFit(genre, song.vector) }));
    // The vector is all that is known of these songs; its values rank the tags well enough.
    smalls.add([...song.vector].map(([name, count]) => ({ name, count })), fits[0]?.genre, count);
    const fitSum = fits.reduce((s, f) => s + f.fit, 0);
    for (const { genre, fit } of fits) byGenre.add(genre, GENRES.find((g) => g.id === genre)!.label, null, last, (count * fit) / fitSum);
  }
  const genreAt = (e: Entry) => GENRES.findIndex((g) => g.id === e.key);
  const eraAt = (e: Entry) => ERAS.findIndex((x) => x.id === e.key);
  const eras = byEra.entries(), genres = byGenre.entries();
  smalls.name(genres);
  const [genreSum, eraSum] = [sum(genres), sum(eras)];
  return {
    recap: {
      total: counted, counted,
      artists: rows(byArtist.entries(), counted, recent),
      songs: rows(bySong.entries(), counted, recent),
      genres: rows(genres, genreSum, (a, b) => genreAt(a) - genreAt(b)),
      eras: rows(eras, eraSum, (a, b) => eraAt(a) - eraAt(b)),
      albums: rows(byAlbum.entries(), counted, recent),
    },
    genreShare: counted > 0 ? Math.min(1, genreSum / counted) : 0,
    eraShare: counted > 0 ? Math.min(1, eraSum / counted) : 0,
  };
}
