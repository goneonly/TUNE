// A store for the comparison (ml/data/eval.db) that holds only what the training period knows: songs and lists of ml/data/out.
// The pools are built from it with the real server code; the outside services are never asked.
import { GENRES, inGenre, vectorizeTags } from '../../src/core/index.ts';
import { createCatalog } from '../../server/catalog.ts';
import type { Catalog } from '../../server/catalog.ts';
import { genresFromTags } from '../../server/db.ts';
import type { Db } from '../../server/db.ts';
import { UpstreamError } from '../../server/upstream.ts';
import type { Upstream } from '../../server/upstream.ts';
import type { OutList, OutSong } from './data.ts';

/** The clock of the comparison: everything was stored now, so nothing is ever old. */
export const NOW = Date.parse('2026-12-28T00:00:00Z');
const SEEDS_PER_GENRE = 8;

/** Tag -> biggest count over the songs of each main artist: stands for the artist's own tags. */
function artistTags(songs: readonly OutSong[]) {
  const found = new Map<string, Map<string, number>>();
  for (const song of songs) {
    const main = song.artists[0];
    if (!main) continue;
    let tags = found.get(main.id);
    if (!tags) found.set(main.id, tags = new Map());
    for (const { name, count } of song.tags) tags.set(name, Math.max(tags.get(name) ?? 0, count));
  }
  return found;
}

/** Puts songs, artists, listens and lists into an empty store, in the shape the server stores them. */
export async function fillDb(db: Db, songs: readonly OutSong[], lists: Iterable<OutList> | AsyncIterable<OutList>) {
  const known = new Set(songs.map((song) => song.id));
  const tagsOf = artistTags(songs);
  let listRows = 0;
  let unknownRows = 0;
  db.transaction(() => {
    const listed = new Set<string>();
    for (const song of songs) {
      db.saveSongInfo({
        id: song.id, title: song.title, artist: song.artist, releaseDate: song.releaseDate, region: song.region,
        tags: { recording: song.tags.map(({ name, count }) => ({ tag: name, count })), artist: [] }, performers: [],
        artists: song.artists.map((artist) => ({
          ...artist, genres: genresFromTags([...(tagsOf.get(artist.id) ?? [])].map(([tag, count]) => ({ tag, count }))),
        })),
      }, NOW);
      for (const { id } of song.artists) {
        if (listed.has(id)) continue;
        listed.add(id);
        // "All songs of the artist are here, and no similar artist is known": the server has nothing to ask.
        db.setTopAt(id, NOW);
        db.saveSimilarArtists(id, [], NOW);
      }
      db.saveList(song.id, [], NOW);
    }
    db.setListens(songs.map((song) => [song.id, song.listens] as const), NOW);
  });
  db.sqlite.exec('BEGIN');
  const insert = db.sqlite.prepare('INSERT OR REPLACE INTO similar_songs (song_id, other_id, score) VALUES (?, ?, ?)');
  const size = db.sqlite.prepare('UPDATE similar_lists SET size = ? WHERE song_id = ?');
  for await (const { id, similar } of lists) {
    if (!known.has(id)) { unknownRows++; continue; }
    let rows = 0;
    for (const [other, score] of similar) {
      if (!known.has(other)) { unknownRows++; continue; }
      if (other === id || !(score > 0)) continue;
      insert.run(id, other, Math.max(1, Math.round(score))); // whole numbers from 1, like server/sources.ts
      rows++;
    }
    size.run(rows, id);
    listRows += rows;
  }
  db.sqlite.exec('COMMIT');
  return { songs: songs.length, listRows, unknownRows };
}

/** Songs that stand for a genre: the most listened ones that belong to it, one per artist. Only bridges use them (NO_TASTE). */
export function genreSeedsOf(songs: readonly OutSong[]): Record<string, string[]> {
  const vectors = vectorizeTags(songs);
  const ranked = [...songs].sort((a, b) => b.listens - a.listens || (a.id < b.id ? -1 : 1));
  return Object.fromEntries(GENRES.map(({ id: genre }) => {
    const picked: string[] = [];
    const artists = new Set<string>();
    for (const song of ranked) {
      if (picked.length >= SEEDS_PER_GENRE) break;
      const artist = song.artists[0]?.id;
      if (!artist || artists.has(artist) || !inGenre(genre, vectors.get(song.id)!)) continue;
      artists.add(artist);
      picked.push(song.id);
    }
    return [genre, picked];
  }));
}

/** Refuses and counts every request to an outside service. */
export function refusingUpstream(): Upstream & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    request(url) { asked.push(new URL(url).pathname); return Promise.reject(new UpstreamError('network', 'no outside requests in the comparison')); },
    close() {},
  };
}

export function evalCatalog(db: Db, genreSeeds: Record<string, string[]>): { catalog: Catalog; asked: string[] } {
  const upstream = refusingUpstream();
  return { catalog: createCatalog({ db, upstream, now: () => NOW, genreSeeds }), asked: upstream.asked };
}
