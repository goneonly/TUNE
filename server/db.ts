// The SQLite file (design doc 4.1). It is a cache: when the schema version differs, everything is dropped and rebuilt.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { plain } from '../scripts/select.mjs';
import { KOREAN_NAMES } from '../src/core/aliases.ts';
import { GENRES, genresOf } from '../src/core/index.ts';
import type { GenreId } from '../src/core/index.ts';
import { SCHEMA_VERSION, TTL } from './config.ts';

export interface RawTag { tag: string; count: number; genre_mbid?: string; artist_mbid?: string }
export interface StoredTags { recording: RawTag[]; artist: RawTag[]; /** The album's (release group's) tags, when ④ gave any. */ release_group?: RawTag[] }

export interface SongRow {
  id: string; title: string; artist: string; search: string;
  release_date: string | null; album: string | null; region: string | null; tags: string | null;
  cover_release: string | null; cover_id: number | null; release_group: string | null; length_ms: number | null;
  /** When the Cover Art Archive last said it has no picture for this song (server/covers.ts). */
  cover_missing_at: number | null;
  meta_at: number | null; meta_missing: number; listens: number | null; listens_at: number | null;
  /** How many people listened to it; null: not asked yet. */
  listeners: number | null;
  /** When the song was last read (design doc 4.3); NULL until then. The least recently used songs are removed first. */
  used_at: number | null;
  /** JSON string[]: artists who sang or played on the song (④ recording.rels). NULL: not known. */
  performers: string | null;
}
export interface ArtistRow {
  id: string; name: string; search: string; genres: string | null; top_at: number | null; similar_at: number | null;
}

/** Everything ④ tells about one song, ready to store. */
export interface SongInfo {
  id: string; title: string; artist: string; releaseDate: string | null; region: 'KR' | 'OTHER';
  /** The album name, when known. */
  album?: string | null;
  /** The Cover Art Archive picture (server/covers.ts): the release that has it and its number; the release group as a fallback. */
  coverRelease?: string | null; coverId?: number | null; releaseGroup?: string | null;
  /** The song's length in milliseconds. */
  lengthMs?: number | null;
  tags: StoredTags;
  /** In credit order. genres: the artist's genres when known, null when this answer does not say. */
  artists: { id: string; name: string; genres: GenreId[] | null }[];
  /** Artists who sang or played on the song, not credited ones; at most MAX_PERFORMERS. */
  performers?: string[] | null;
}

export interface NamedSong { id: string; title: string; artist: string; artists?: { id: string; name: string }[] }
export interface ListRow { id: string; score: number }
export interface BootstrapSong {
  id: string; title: string; artist: string; artists: { id: string; name: string }[];
  region: 'KR' | 'OTHER'; releaseDate: string | null; album?: string | null; tags: StoredTags;
  coverRelease?: string; coverId?: number; releaseGroup?: string; lengthMs?: number;
  performers?: string[];
  /** Added after the first collection (scripts/collect-more.ts). */
  later?: true;
}
export interface Bootstrap {
  version: 1;
  collectedAt: string;
  songs: BootstrapSong[];
  lists: Record<string, [string, number][]>;
  genreSeeds: Record<string, string[]>;
  /** The small genres that the later songs were added for. They stand for no other one (small-seeds.ts). */
  filled?: string[];
}

/** The genres of an artist from its tags (design doc 4.1): one value 1 + ln(count) per tag. No usable tag: []. */
export function genresFromTags(tags: readonly RawTag[]): GenreId[] {
  const vector = new Map<string, number>();
  for (const { tag, count } of tags) {
    if (!(count >= 1)) continue;
    vector.set(tag, Math.max(vector.get(tag) ?? 0, 1 + Math.log(count)));
  }
  return vector.size === 0 ? [] : genresOf(vector);
}

/** Every word of a search must be in the text. Letters and digits only, so `%` and `_` cannot reach the pattern. */
export const searchWords = (query: string) =>
  query.split(/\s+/).map(plain).filter((word) => word !== '');
const escapeLike = (word: string) => word.replace(/[\\%_]/g, '\\$&');

export const songSearchText = (title: string, artist: string) => `${plain(title)} ${plain(artist)}`;
export const artistSearchText = (name: string) => `${plain(name)} ${plain(KOREAN_NAMES[name] ?? '')}`;

const TABLES = ['songs', 'artists', 'song_artists', 'similar_songs', 'similar_lists', 'similar_artists', 'search_cache', 'artist_parts'];
const SCHEMA = `
CREATE TABLE songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  search TEXT NOT NULL,
  release_date TEXT,
  album TEXT,
  cover_release TEXT,
  cover_id INTEGER,
  release_group TEXT,
  length_ms INTEGER,
  cover_missing_at INTEGER,
  region TEXT,
  tags TEXT,
  performers TEXT,
  meta_at INTEGER,
  meta_missing INTEGER NOT NULL DEFAULT 0,
  listens INTEGER, listens_at INTEGER,
  used_at INTEGER
) STRICT;
CREATE INDEX songs_by_use ON songs(used_at);
CREATE TABLE artists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  search TEXT NOT NULL,
  genres TEXT,
  top_at INTEGER, similar_at INTEGER
) STRICT;
CREATE TABLE song_artists (song_id TEXT, artist_id TEXT, position INTEGER, PRIMARY KEY (song_id, artist_id)) STRICT;
CREATE INDEX song_artists_by_artist ON song_artists(artist_id);
CREATE TABLE similar_songs (song_id TEXT, other_id TEXT, score INTEGER, PRIMARY KEY (song_id, other_id)) STRICT;
CREATE TABLE similar_lists (song_id TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL, size INTEGER NOT NULL) STRICT;
CREATE TABLE similar_artists (artist_id TEXT, other_id TEXT, score INTEGER, PRIMARY KEY (artist_id, other_id)) STRICT;
CREATE TABLE search_cache (key TEXT PRIMARY KEY, mode TEXT NOT NULL, hits TEXT NOT NULL, fetched_at INTEGER NOT NULL) STRICT;
`;

const CHUNK = 400;
const chunks = <T>(items: readonly T[], size = CHUNK): T[][] => {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
};
const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

export function openDb(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = OFF');

  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (version !== SCHEMA_VERSION) {
    for (const table of TABLES) db.exec(`DROP TABLE IF EXISTS ${table}`);
    // Freed pages go back to the file system after a removal (PRAGMA incremental_vacuum), so the file shrinks.
    // The mode only takes effect through a VACUUM, which is cheap now that the tables are gone.
    db.exec('PRAGMA auto_vacuum = INCREMENTAL');
    db.exec('VACUUM');
    db.exec(SCHEMA);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
  // Artists that were searched: when their best known songs came (at), how many recordings the service has of them (total; NULL: not known
  // yet) and the part of those to ask for next (catalog.ts completeArtist). Not in SCHEMA, so that a store in use is kept.
  db.exec('CREATE TABLE IF NOT EXISTS artist_parts (artist_id TEXT PRIMARY KEY, at INTEGER NOT NULL, next INTEGER NOT NULL, total INTEGER) STRICT');

  // Later than the rest as well, and added to a store in use.
  if (!db.prepare('PRAGMA table_info(songs)').all().some((column) => column.name === 'listeners')) db.exec('ALTER TABLE songs ADD COLUMN listeners INTEGER');

  const statements = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  const stmt = (sql: string) => {
    let s = statements.get(sql);
    if (!s) { s = db.prepare(sql); statements.set(sql, s); }
    return s;
  };
  const all = <T>(sql: string, ...params: (string | number | null)[]) => stmt(sql).all(...params) as unknown as T[];
  const get = <T>(sql: string, ...params: (string | number | null)[]) => stmt(sql).get(...params) as unknown as T | undefined;
  const run = (sql: string, ...params: (string | number | null)[]) => { stmt(sql).run(...params); };

  let depth = 0;
  function transaction<T>(work: () => T): T {
    if (depth > 0) return work();
    db.exec('BEGIN');
    depth++;
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      depth--;
    }
  }

  const byIds = <T extends { id: string }>(sql: (marks: string) => string, ids: readonly string[]): Map<string, T> => {
    const found = new Map<string, T>();
    for (const part of chunks([...new Set(ids)])) {
      for (const row of all<T>(sql(marks(part.length)), ...part)) found.set(row.id, row);
    }
    return found;
  };

  /** Songs read since the last flush. Written down in one go (flushTouches), not on every read. */
  const touched = new Set<string>();
  const touch = (id: string) => { touched.add(id); };

  function flushTouches(at: number) {
    if (touched.size === 0) return;
    const ids = [...touched];
    touched.clear();
    transaction(() => {
      for (const part of chunks(ids)) run(`UPDATE songs SET used_at = ? WHERE id IN (${marks(part.length)})`, at, ...part);
    });
  }

  const hasTable = (name: string) =>
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?`, name)!.n > 0;
  const pragma = (name: string) => (db.prepare(`PRAGMA ${name}`).get() as Record<string, number>)[name]!;

  function upsertArtistRow(id: string, name: string, genres: GenreId[] | null) {
    run(
      `INSERT INTO artists (id, name, search, genres) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, search = excluded.search,
         genres = CASE WHEN excluded.genres IS NULL OR (excluded.genres = '[]' AND artists.genres IS NOT NULL)
                       THEN artists.genres ELSE excluded.genres END`,
      id, name, artistSearchText(name), genres === null ? null : JSON.stringify(genres));
  }

  return {
    close: () => { try { flushTouches(Date.now()); } catch { /* the file may be gone */ } db.close(); },
    /** The connection itself, for a feature that keeps its own table (server/preview.ts). */
    sqlite: db,
    transaction,

    // --- songs
    getSongs: (ids: readonly string[]) => {
      const found = byIds<SongRow>((m) => `SELECT * FROM songs WHERE id IN (${m})`, ids);
      for (const id of found.keys()) touch(id);
      return found;
    },
    getSong: (id: string) => {
      const row = get<SongRow>('SELECT * FROM songs WHERE id = ?', id);
      if (row) touch(id);
      return row;
    },
    songCount: () => get<{ n: number }>('SELECT COUNT(*) AS n FROM songs')!.n,

    /** Rows that only have names. A row that is already there, with or without information, is left alone. */
    addNamedSongs(songs: readonly NamedSong[]) {
      transaction(() => {
        for (const song of songs) {
          run('INSERT OR IGNORE INTO songs (id, title, artist, search) VALUES (?, ?, ?, ?)',
            song.id, song.title, song.artist, songSearchText(song.title, song.artist));
          if (song.artists) {
            song.artists.forEach((artist, position) => {
              run('INSERT OR IGNORE INTO song_artists (song_id, artist_id, position) VALUES (?, ?, ?)', song.id, artist.id, position);
              run('INSERT OR IGNORE INTO artists (id, name, search) VALUES (?, ?, ?)', artist.id, artist.name, artistSearchText(artist.name));
            });
          }
        }
      });
    },

    saveSongInfo(info: SongInfo, at: number) {
      transaction(() => {
        run(
          `INSERT INTO songs (id, title, artist, search, release_date, album, cover_release, cover_id, release_group, length_ms,
             region, tags, performers, meta_at, meta_missing)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, artist = excluded.artist, search = excluded.search,
             release_date = excluded.release_date, album = excluded.album, cover_release = excluded.cover_release,
             cover_id = excluded.cover_id, release_group = excluded.release_group, length_ms = excluded.length_ms,
             region = excluded.region, tags = excluded.tags, performers = excluded.performers, meta_at = excluded.meta_at,
             meta_missing = 0`,
          info.id, info.title, info.artist, songSearchText(info.title, info.artist),
          info.releaseDate, info.album ?? null, info.coverRelease ?? null, info.coverId ?? null, info.releaseGroup ?? null,
          info.lengthMs ?? null, info.region, JSON.stringify(info.tags),
          info.performers == null ? null : JSON.stringify(info.performers), at);
        run('DELETE FROM song_artists WHERE song_id = ?', info.id);
        info.artists.forEach((artist, position) => {
          run('INSERT OR REPLACE INTO song_artists (song_id, artist_id, position) VALUES (?, ?, ?)', info.id, artist.id, position);
          upsertArtistRow(artist.id, artist.name, artist.genres);
        });
      });
    },

    /** ids the service does not know. A row that has information is kept as it is, only marked. */
    markSongsMissing(ids: readonly string[], at: number) {
      transaction(() => {
        for (const id of ids) {
          // A song we know nothing about gets an empty row, so that the next question can be answered from the store.
          run(`INSERT OR IGNORE INTO songs (id, title, artist, search) VALUES (?, '', '', ' ')`, id);
          run(`UPDATE songs SET meta_at = ?, meta_missing = CASE WHEN tags IS NULL THEN 1 ELSE meta_missing END WHERE id = ?`, at, id);
        }
      });
    },

    /** For each song, its artists in credit order. */
    songArtists(ids: readonly string[]) {
      const found = new Map<string, { id: string; name: string }[]>();
      for (const part of chunks([...new Set(ids)])) {
        const rows = all<{ song_id: string; id: string; name: string }>(
          `SELECT sa.song_id, a.id, a.name FROM song_artists sa JOIN artists a ON a.id = sa.artist_id
           WHERE sa.song_id IN (${marks(part.length)}) ORDER BY sa.song_id, sa.position`, ...part);
        for (const row of rows) {
          const list = found.get(row.song_id) ?? [];
          list.push({ id: row.id, name: row.name });
          found.set(row.song_id, list);
        }
      }
      return found;
    },

    // --- lists of songs listened to together
    getListState: (id: string) => {
      const row = get<{ fetched_at: number; size: number }>('SELECT fetched_at, size FROM similar_lists WHERE song_id = ?', id);
      return row ? { fetchedAt: row.fetched_at, size: row.size } : undefined;
    },
    getList: (id: string) => {
      touch(id);
      return all<ListRow>('SELECT other_id AS id, score FROM similar_songs WHERE song_id = ? ORDER BY score DESC, other_id', id);
    },
    /** A list replaces the old one in one transaction. The names in it make new rows searchable. */
    saveList(id: string, rows: readonly (ListRow & { title?: string | null; artist?: string | null })[], at: number) {
      transaction(() => {
        run('DELETE FROM similar_songs WHERE song_id = ?', id);
        for (const row of rows) {
          run('INSERT OR REPLACE INTO similar_songs (song_id, other_id, score) VALUES (?, ?, ?)', id, row.id, row.score);
          if (row.title && row.artist) {
            run('INSERT OR IGNORE INTO songs (id, title, artist, search) VALUES (?, ?, ?, ?)',
              row.id, row.title, row.artist, songSearchText(row.title, row.artist));
          }
        }
        run('INSERT OR REPLACE INTO similar_lists (song_id, fetched_at, size) VALUES (?, ?, ?)', id, at, rows.length);
      });
    },
    /** The stored lists of these songs, only for songs that have one. */
    listsOf(ids: readonly string[]) {
      const found = new Map<string, ListRow[]>();
      for (const part of chunks([...new Set(ids)])) {
        const rows = all<{ song_id: string; other_id: string; score: number }>(
          `SELECT song_id, other_id, score FROM similar_songs WHERE song_id IN (${marks(part.length)}) ORDER BY song_id, score DESC, other_id`,
          ...part);
        for (const row of rows) {
          const list = found.get(row.song_id) ?? [];
          list.push({ id: row.other_id, score: row.score });
          found.set(row.song_id, list);
        }
      }
      return found;
    },

    // --- covers (server/covers.ts)
    setCoverMissing(id: string, at: number | null) { run('UPDATE songs SET cover_missing_at = ? WHERE id = ?', at, id); },

    // --- listens
    setListens(entries: readonly (readonly [id: string, listens: number | null, listeners?: number])[], at: number) {
      transaction(() => {
        for (const [id, count, people] of entries) run('UPDATE songs SET listens = ?, listens_at = ?, listeners = COALESCE(?, listeners) WHERE id = ?', count, at, people ?? null, id);
      });
    },

    // --- artists
    getArtists: (ids: readonly string[]) => byIds<ArtistRow>((m) => `SELECT * FROM artists WHERE id IN (${m})`, ids),
    upsertArtist(id: string, name: string, genres: GenreId[] | null = null) { upsertArtistRow(id, name, genres); },
    /** All songs credited to an artist, at any position. */
    songsOfArtist: (artistId: string) => all<SongRow>(
      `SELECT s.* FROM songs s JOIN song_artists sa ON sa.song_id = s.id
       WHERE sa.artist_id = ? AND s.meta_missing = 0 ORDER BY s.id`, artistId),
    /** Songs with information whose main artist has the genre, most listened first. */
    songsOfGenre: (genre: GenreId, limit: number) => all<SongRow>(
      `SELECT s.* FROM songs s JOIN song_artists sa ON sa.song_id = s.id AND sa.position = 0 JOIN artists a ON a.id = sa.artist_id
       WHERE s.meta_missing = 0 AND s.tags IS NOT NULL AND a.genres LIKE ? ORDER BY COALESCE(s.listens, 0) DESC, s.id LIMIT ?`,
      `%"${genre}"%`, limit),
    /** Songs with information that carry this tag themselves, most listened first. */
    songsTagged: (tag: string, limit: number) => all<SongRow>(
      `SELECT s.* FROM songs s WHERE s.meta_missing = 0 AND s.tags IS NOT NULL
         AND EXISTS (SELECT 1 FROM json_each(s.tags, '$.recording') t WHERE json_extract(t.value, '$.tag') = ? AND json_extract(t.value, '$.count') >= 1)
       ORDER BY COALESCE(s.listens, 0) DESC, s.id LIMIT ?`, tag, limit),
    setTopAt(artistId: string, at: number) {
      run(`INSERT OR IGNORE INTO artists (id, name, search) VALUES (?, '', ' ')`, artistId);
      run('UPDATE artists SET top_at = ? WHERE id = ?', at, artistId);
    },
    getArtistParts: (artistId: string) =>
      get<{ at: number; next: number; total: number | null }>('SELECT at, next, total FROM artist_parts WHERE artist_id = ?', artistId),
    setArtistParts(artistId: string, at: number, next: number, total: number | null) {
      run('INSERT OR REPLACE INTO artist_parts (artist_id, at, next, total) VALUES (?, ?, ?, ?)', artistId, at, next, total);
    },
    getSimilarArtists(artistId: string) {
      const at = get<{ similar_at: number | null }>('SELECT similar_at FROM artists WHERE id = ?', artistId)?.similar_at ?? null;
      const rows = all<{ other_id: string; score: number }>(
        'SELECT other_id, score FROM similar_artists WHERE artist_id = ? ORDER BY score DESC, other_id', artistId);
      return { at, ids: rows.map((row) => row.other_id) };
    },
    /** The stored similar artists (③) of these artists, with their scores, best first. Artists without a list are left out. */
    similarArtistRows(artistIds: readonly string[]) {
      const found = new Map<string, ListRow[]>();
      for (const part of chunks([...new Set(artistIds)])) {
        const rows = all<{ artist_id: string; other_id: string; score: number }>(
          `SELECT artist_id, other_id, score FROM similar_artists WHERE artist_id IN (${marks(part.length)}) ORDER BY artist_id, score DESC, other_id`,
          ...part);
        for (const row of rows) {
          const list = found.get(row.artist_id) ?? [];
          list.push({ id: row.other_id, score: row.score });
          found.set(row.artist_id, list);
        }
      }
      return found;
    },
    saveSimilarArtists(artistId: string, rows: readonly { id: string; score: number }[], at: number) {
      transaction(() => {
        run(`INSERT OR IGNORE INTO artists (id, name, search) VALUES (?, '', ' ')`, artistId);
        run('DELETE FROM similar_artists WHERE artist_id = ?', artistId);
        for (const row of rows) run('INSERT OR REPLACE INTO similar_artists (artist_id, other_id, score) VALUES (?, ?, ?)', artistId, row.id, row.score);
        run('UPDATE artists SET similar_at = ? WHERE id = ?', at, artistId);
      });
    },
    /** How many usable songs these artists have in the store. */
    songCountsOf(artistIds: readonly string[]) {
      const found = new Map<string, number>();
      for (const part of chunks([...new Set(artistIds)])) {
        for (const row of all<{ artist_id: string; n: number }>(
          `SELECT sa.artist_id, COUNT(*) AS n FROM song_artists sa JOIN songs s ON s.id = sa.song_id
           WHERE s.meta_missing = 0 AND sa.artist_id IN (${marks(part.length)}) GROUP BY sa.artist_id`, ...part)) {
          found.set(row.artist_id, row.n);
        }
      }
      return found;
    },
    /** Every artist with at least one stored song: genres, and the listens of all their songs together. */
    artistsWithSongs: () => all<{ id: string; name: string; genres: string | null; listens: number }>(
      `SELECT a.id, a.name, a.genres, COALESCE(SUM(s.listens), 0) AS listens
       FROM artists a JOIN song_artists sa ON sa.artist_id = a.id JOIN songs s ON s.id = sa.song_id
       WHERE s.meta_missing = 0 GROUP BY a.id ORDER BY a.id`),

    // --- outside search answers (server/search.ts), by a hash of the mode and the normalized query
    getSearch: (key: string) => {
      const row = get<{ hits: string; fetched_at: number }>('SELECT hits, fetched_at FROM search_cache WHERE key = ?', key);
      return row ? { hits: JSON.parse(row.hits) as unknown, fetchedAt: row.fetched_at } : undefined;
    },
    saveSearch(key: string, mode: string, hits: unknown, at: number) {
      run('INSERT OR REPLACE INTO search_cache (key, mode, hits, fetched_at) VALUES (?, ?, ?, ?)', key, mode, JSON.stringify(hits), at);
    },

    // --- size and removal (server/cache.ts, design doc 4.3)
    flushTouches,
    /** Bytes the tables and indexes take, free pages not counted. */
    usedBytes: () => (pragma('page_count') - pragma('freelist_count')) * pragma('page_size'),
    counts() {
      const n = (sql: string) => get<{ n: number }>(sql)!.n;
      return {
        songs: n('SELECT COUNT(*) AS n FROM songs'),
        songsWithInfo: n('SELECT COUNT(*) AS n FROM songs WHERE meta_at IS NOT NULL AND meta_missing = 0'),
        lists: n('SELECT COUNT(*) AS n FROM similar_lists'),
        listRows: n('SELECT COUNT(*) AS n FROM similar_songs'),
        artists: n('SELECT COUNT(*) AS n FROM artists'),
        searches: n('SELECT COUNT(*) AS n FROM search_cache'),
        previews: hasTable('previews') ? n('SELECT COUNT(*) AS n FROM previews') : 0,
      };
    },
    /**
     * Removes up to `limit` songs, least recently used first: never one in `keep`, nor one used (or fetched) at or after
     * `usedBefore`. With a song go its list, its credits, its preview, and the "fresh" mark of the songs of its artists
     * (so that they are fetched again). Artists left without songs go too. Returns how many songs and artists went.
     */
    evictSongs(limit: number, usedBefore: number, keep: ReadonlySet<string>) {
      return transaction(() => {
        db.exec('CREATE TEMP TABLE IF NOT EXISTS keep_songs (id TEXT PRIMARY KEY)');
        db.exec('DELETE FROM keep_songs');
        for (const id of keep) run('INSERT OR IGNORE INTO keep_songs (id) VALUES (?)', id);
        const ids = all<{ id: string }>(
          `SELECT id FROM songs WHERE id NOT IN (SELECT id FROM keep_songs)
             AND COALESCE(used_at, meta_at, listens_at, 0) < ?
           ORDER BY COALESCE(used_at, meta_at, listens_at, 0), id LIMIT ?`, usedBefore, limit).map((row) => row.id);
        const previews = hasTable('previews');
        const credited = new Set<string>();
        for (const part of chunks(ids)) {
          const m = marks(part.length);
          for (const row of all<{ artist_id: string }>(`SELECT DISTINCT artist_id FROM song_artists WHERE song_id IN (${m})`, ...part)) {
            credited.add(row.artist_id);
          }
          run(`UPDATE artists SET top_at = NULL WHERE id IN (SELECT artist_id FROM song_artists WHERE song_id IN (${m}))`, ...part);
          run(`DELETE FROM artist_parts WHERE artist_id IN (SELECT artist_id FROM song_artists WHERE song_id IN (${m}))`, ...part);
          run(`DELETE FROM song_artists WHERE song_id IN (${m})`, ...part);
          run(`DELETE FROM similar_songs WHERE song_id IN (${m})`, ...part);
          run(`DELETE FROM similar_lists WHERE song_id IN (${m})`, ...part);
          if (previews) run(`DELETE FROM previews WHERE song_id IN (${m})`, ...part);
          run(`DELETE FROM songs WHERE id IN (${m})`, ...part);
          for (const id of part) touched.delete(id);
        }
        // Only the artists of the removed songs: an artist that was found by a search and has no song yet stays.
        let artists = 0;
        for (const part of chunks([...credited])) {
          const orphans = all<{ id: string }>(
            `SELECT id FROM artists WHERE id IN (${marks(part.length)}) AND id NOT IN (SELECT artist_id FROM song_artists)`, ...part)
            .map((row) => row.id);
          if (orphans.length > 0) {
            run(`DELETE FROM similar_artists WHERE artist_id IN (${marks(orphans.length)})`, ...orphans);
            run(`DELETE FROM artists WHERE id IN (${marks(orphans.length)})`, ...orphans);
          }
          artists += orphans.length;
        }
        return { songs: ids.length, artists };
      });
    },
    /** Drops outside search answers fetched before `before`. */
    purgeSearches(before: number) { run('DELETE FROM search_cache WHERE fetched_at < ?', before); },
    /** Gives the free pages back to the file system. */
    shrink() {
      db.exec('PRAGMA incremental_vacuum');
      try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* not in WAL mode */ }
    },

    // --- search
    searchSongs(words: readonly string[], limit: number) {
      if (words.length === 0) return [];
      const where = words.map(() => `search LIKE ? ESCAPE '\\'`).join(' AND ');
      return all<SongRow>(
        `SELECT * FROM songs WHERE meta_missing = 0 AND ${where} ORDER BY COALESCE(listens, 0) DESC, id LIMIT ?`,
        ...words.map((word) => `%${escapeLike(word)}%`), limit);
    },
    /** Songs whose title is exactly this (plain text), most listened first. */
    songsTitled: (title: string, limit: number) => (title === '' ? [] : all<SongRow>(
      `SELECT * FROM songs WHERE meta_missing = 0 AND search LIKE ? ESCAPE '\\' ORDER BY COALESCE(listens, 0) DESC, id LIMIT ?`, `${escapeLike(title)} %`, limit)),
    /** The most listened songs with a title in Latin letters, to be compared by their sound (search-sound.ts). */
    latinTitles: (limit: number) => all<Pick<SongRow, 'id' | 'title' | 'listens'>>(
      `SELECT id, title, listens FROM songs WHERE meta_missing = 0 AND title GLOB '*[A-Za-z]*' ORDER BY COALESCE(listens, 0) DESC, id LIMIT ?`, limit),
    /** Artists whose name is exactly this (plain text). */
    artistsNamed: (name: string) => (name === '' ? [] : all<ArtistRow & { listens: number }>(
      `SELECT a.*, (SELECT COALESCE(SUM(s.listens), 0) FROM song_artists sa JOIN songs s ON s.id = sa.song_id WHERE sa.artist_id = a.id) AS listens
       FROM artists a WHERE a.search LIKE ? ESCAPE '\\' ORDER BY listens DESC, a.id LIMIT 5`, `${escapeLike(name)} %`)),
    /** Artists whose name (plain text) stands at the beginning or the end of this text. */
    artistsAtEnds: (text: string) => all<{ name: string }>(
      `SELECT name FROM (SELECT name, substr(search, 1, instr(search, ' ') - 1) AS own FROM artists)
       WHERE own <> '' AND (substr(?1, 1, length(own)) = own OR substr(?1, -length(own)) = own) ORDER BY length(own) DESC, name LIMIT 20`, text),
    searchArtists(words: readonly string[], limit: number) {
      if (words.length === 0) return [];
      const where = words.map(() => `a.search LIKE ? ESCAPE '\\'`).join(' AND ');
      return all<ArtistRow & { listens: number }>(
        `SELECT a.*, (SELECT COALESCE(SUM(s.listens), 0) FROM song_artists sa JOIN songs s ON s.id = sa.song_id
                       WHERE sa.artist_id = a.id) AS listens
         FROM artists a WHERE ${where} ORDER BY listens DESC, a.name, a.id LIMIT ?`,
        ...words.map((word) => `%${escapeLike(word)}%`), limit);
    },
  };
}

export type Db = ReturnType<typeof openDb>;

/** The big genres this store knew when its artists got their genres. A small table of its own, so that the schema stays as it is. */
function knownGenres(db: Db): { read(): Set<string>; write(): void } {
  db.sqlite.exec('CREATE TABLE IF NOT EXISTS store_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT');
  return {
    read() {
      const row = db.sqlite.prepare("SELECT value FROM store_notes WHERE key = 'genres'").get() as { value: string } | undefined;
      return new Set(row ? JSON.parse(row.value) as string[] : FIRST_GENRES);
    },
    write() {
      db.sqlite.prepare("INSERT OR REPLACE INTO store_notes (key, value) VALUES ('genres', ?)").run(JSON.stringify(GENRES.map(({ id }) => id)));
    },
  };
}
/** The genres of the stores from before that table. */
const FIRST_GENRES = ['kpop', 'pop', 'rock', 'alternative', 'hiphop', 'rnb', 'electronic', 'jazz', 'country', 'metal', 'reggae', 'ballad'];

/** Artists stored before a genre was added get it from the tags that are stored with their songs. Others are left alone. */
function addNewGenres(db: Db, isNew: (genre: GenreId) => boolean) {
  const tags = GENRES.filter(({ id }) => isNew(id)).flatMap((genre) => [...genre.tags]);
  const rows = db.sqlite.prepare(
    `SELECT sa.artist_id AS id, s.tags,
       (SELECT COUNT(*) FROM song_artists other WHERE other.song_id = s.id) AS artists
     FROM songs s JOIN song_artists sa ON sa.song_id = s.id
     WHERE s.tags IS NOT NULL
       AND EXISTS (SELECT 1 FROM json_each(s.tags, '$.artist') t WHERE json_extract(t.value, '$.tag') IN (${marks(tags.length)}))
     ORDER BY s.id`).all(...tags) as { id: string; tags: string; artists: number }[];
  const update = db.sqlite.prepare('UPDATE artists SET genres = ? WHERE id = ?');
  const done = new Set<string>();
  for (const row of rows) {
    if (done.has(row.id)) continue;
    // With several artists a tag has to say whose it is.
    const own = (JSON.parse(row.tags) as StoredTags).artist.filter((t) => t.artist_mbid === row.id || (t.artist_mbid === undefined && row.artists === 1));
    const genres = genresFromTags(own);
    if (!genres.some(isNew)) continue;
    update.run(JSON.stringify(genres), row.id);
    done.add(row.id);
  }
}

/**
 * Puts the songs that ship with the server into the store (design doc 4.2). A store that is already in use gets the ones it lacks,
 * so that a new version brings its new songs there too: nothing that it has learned is replaced or removed. Returns how many came.
 */
export function importBootstrap(db: Db, data: Bootstrap): number {
  const isFirst = db.songCount() === 0;
  const at = Date.parse(data.collectedAt) || Date.now();
  const notes = knownGenres(db);
  return db.transaction(() => {
    const known = isFirst ? new Set(GENRES.map(({ id }) => id as string)) : notes.read();
    const isNew = (genre: GenreId) => !known.has(genre);
    if (GENRES.some(({ id }) => isNew(id))) addNewGenres(db, isNew);
    notes.write();

    // Read past getSongs: looking is no use, and must not make a song look recently used.
    const has = db.sqlite.prepare('SELECT 1 FROM songs WHERE id = ? AND meta_at IS NOT NULL');
    const artistOf = db.sqlite.prepare('SELECT name, genres FROM artists WHERE id = ?');
    let added = 0;
    for (const song of data.songs) {
      if (has.get(song.id)) continue;
      added++;
      // Part of the sample was collected before ④ was asked for the release: such a song is stored as old, so that the
      // first pool that needs it asks again and gets its album, cover (server/covers.ts) and year.
      const noRelease = !song.album && !song.coverRelease && !song.releaseGroup;
      db.saveSongInfo({
        id: song.id, title: song.title, artist: song.artist, releaseDate: song.releaseDate, album: song.album ?? null,
        coverRelease: song.coverRelease ?? null, coverId: song.coverId ?? null, releaseGroup: song.releaseGroup ?? null,
        lengthMs: song.lengthMs ?? null,
        region: song.region, tags: song.tags, performers: song.performers ?? null,
        artists: song.artists.map((artist) => {
          const stored = isFirst ? undefined : artistOf.get(artist.id) as { name: string; genres: string | null } | undefined;
          return {
            id: artist.id, name: stored?.name || artist.name,
            // What a service told the store about an artist is newer than what ships.
            genres: stored?.genres && stored.genres !== '[]' ? null
              : genresFromTags(song.tags.artist.filter((t) => t.artist_mbid === undefined || t.artist_mbid === artist.id)),
          };
        }),
      }, noRelease ? at - TTL.song - 1 : at);
    }
    for (const [id, rows] of Object.entries(data.lists)) {
      if (!db.getListState(id)) db.saveList(id, rows.map(([other, score]) => ({ id: other, score })), at);
    }
    return added;
  });
}
