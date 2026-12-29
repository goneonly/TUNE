// @vitest-environment node
import './server-setup.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { genresFromTags, importBootstrap, openDb, searchWords } from '../server/db.ts';
import type { Bootstrap, SongInfo } from '../server/db.ts';
import { SCHEMA_VERSION } from '../server/config.ts';
import type { GenreId } from '../src/core/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const info = (n: number, extra: Partial<SongInfo> = {}): SongInfo => ({
  id: id(n), title: `Title ${n}`, artist: `Artist ${n}`, releaseDate: '2020-01-01', region: 'OTHER',
  tags: { recording: [{ tag: 'pop', count: 3 }], artist: [] },
  artists: [{ id: id(1000 + n), name: `Artist ${n}`, genres: ['pop'] }], ...extra,
});

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

describe('db: tables', () => {
  it('creates the tables and sets the version on a new file, and keeps data when it is opened again', () => {
    const folder = mkdtempSync(join(tmpdir(), 'catalog-'));
    folders.push(folder);
    const path = join(folder, 'sub', 'catalog.db');
    const first = openDb(path);
    first.saveSongInfo(info(1), 1000);
    first.close();
    const raw = new DatabaseSync(path);
    expect((raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION);
    const tables = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name);
    expect(tables).toEqual(expect.arrayContaining(['songs', 'artists', 'song_artists', 'similar_songs', 'similar_lists', 'similar_artists']));
    raw.close();
    const again = openDb(path);
    expect(again.getSong(id(1))?.title).toBe('Title 1');
    again.close();
  });

  it('drops everything and starts again when the version differs', () => {
    const folder = mkdtempSync(join(tmpdir(), 'catalog-'));
    folders.push(folder);
    const path = join(folder, 'catalog.db');
    const first = openDb(path);
    first.saveSongInfo(info(1), 1000);
    first.close();
    const raw = new DatabaseSync(path);
    raw.exec('PRAGMA user_version = 99');
    raw.close();
    const again = openDb(path);
    expect(again.songCount()).toBe(0);
    again.close();
    const check = new DatabaseSync(path);
    expect((check.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION);
    check.close();
  });
});

describe('db: songs', () => {
  it('lets a row that only has names never overwrite a row that has information', () => {
    const db = openDb();
    db.saveSongInfo(info(1), 1000);
    db.addNamedSongs([{ id: id(1), title: 'Other name', artist: 'Someone else' }, { id: id(2), title: 'New', artist: 'Newcomer' }]);
    expect(db.getSong(id(1))).toMatchObject({ title: 'Title 1', meta_at: 1000 });
    expect(db.getSong(id(2))).toMatchObject({ title: 'New', meta_at: null });
  });

  it('stores the album, and keeps it null when it is not known', () => {
    const db = openDb();
    db.saveSongInfo(info(1, { album: 'Armageddon' }), 1000);
    db.saveSongInfo(info(2), 1000);
    expect(db.getSong(id(1))?.album).toBe('Armageddon');
    expect(db.getSong(id(2))?.album).toBeNull();
    db.saveSongInfo(info(1, { album: 'Other' }), 2000);
    expect(db.getSong(id(1))?.album).toBe('Other');
  });

  it('keeps the listens when the information is refreshed, and replaces the credits', () => {
    const db = openDb();
    db.saveSongInfo(info(1), 1000);
    db.setListens([[id(1), 77]], 2000);
    db.saveSongInfo(info(1, { artists: [{ id: id(5), name: 'A', genres: [] }, { id: id(6), name: 'B', genres: [] }] }), 3000);
    expect(db.getSong(id(1))).toMatchObject({ listens: 77, listens_at: 2000, meta_at: 3000 });
    expect(db.songArtists([id(1)]).get(id(1))).toEqual([{ id: id(5), name: 'A' }, { id: id(6), name: 'B' }]);
  });

  it('remembers an id the service does not know, without hiding a song it knew', () => {
    const db = openDb();
    db.markSongsMissing([id(9)], 5000);
    expect(db.getSong(id(9))).toMatchObject({ meta_missing: 1, meta_at: 5000 });
    db.saveSongInfo(info(1), 1000);
    db.markSongsMissing([id(1)], 6000);
    expect(db.getSong(id(1))).toMatchObject({ meta_missing: 0, meta_at: 6000 });
  });

  it('keeps the genres of an artist when a later answer has no tags', () => {
    const db = openDb();
    db.saveSongInfo(info(1), 1000);
    db.saveSongInfo(info(1, { artists: [{ id: id(1001), name: 'Artist 1', genres: [] }] }), 2000);
    expect(JSON.parse(db.getArtists([id(1001)]).get(id(1001))!.genres!)).toEqual(['pop']);
  });
});

describe('db: lists', () => {
  it('replaces a list in one go and stores the names of the songs in it without touching known ones', () => {
    const db = openDb();
    db.saveSongInfo(info(2), 1000);
    db.saveList(id(1), [
      { id: id(2), score: 9, title: 'Renamed', artist: 'Nobody' }, { id: id(3), score: 5, title: 'Third', artist: 'Band' },
    ], 2000);
    expect(db.getList(id(1))).toEqual([{ id: id(2), score: 9 }, { id: id(3), score: 5 }]);
    expect(db.getSong(id(2))?.title).toBe('Title 2');
    expect(db.getSong(id(3))).toMatchObject({ title: 'Third', meta_at: null });
    db.saveList(id(1), [{ id: id(3), score: 4 }], 3000);
    expect(db.getList(id(1))).toEqual([{ id: id(3), score: 4 }]);
    expect(db.getListState(id(1))).toEqual({ fetchedAt: 3000, size: 1 });
    db.saveList(id(4), [], 3000);
    expect(db.getListState(id(4))).toEqual({ fetchedAt: 3000, size: 0 });
    expect(db.getListState(id(5))).toBeUndefined();
  });

  it('rolls a list back when something fails in the middle', () => {
    const db = openDb();
    db.saveList(id(1), [{ id: id(2), score: 9 }], 1000);
    const broken = [{ id: id(3), score: 1 }, { id: id(4), score: 'x' as unknown as number }];
    expect(() => db.saveList(id(1), broken, 2000)).toThrow();
    expect(db.getList(id(1))).toEqual([{ id: id(2), score: 9 }]);
    expect(db.getListState(id(1))?.fetchedAt).toBe(1000);
  });
});

describe('db: search', () => {
  it('finds songs by every word and treats % and _ as plain characters', () => {
    const db = openDb();
    db.saveSongInfo(info(1, { title: 'Supernova', artist: 'aespa' }), 1);
    db.saveSongInfo(info(2, { title: '100% Pure_Love', artist: 'Band' }), 1);
    db.saveSongInfo(info(3, { title: 'Other', artist: 'aespa' }), 1);
    expect(db.searchSongs(searchWords('supernova aespa'), 10).map((row) => row.id)).toEqual([id(1)]);
    expect(db.searchSongs(searchWords('AESPA'), 10).map((row) => row.id).sort()).toEqual([id(1), id(3)]);
    expect(db.searchSongs(searchWords('%'), 10)).toEqual([]);
    expect(db.searchSongs(searchWords('_'), 10)).toEqual([]);
    expect(db.searchSongs(searchWords('100% pure_love'), 10).map((row) => row.id)).toEqual([id(2)]);
    expect(db.searchSongs(['a%'], 10)).toEqual([]); // a pattern character that gets through is still escaped
    expect(db.searchSongs(searchWords('   '), 10)).toEqual([]);
  });

  it('finds artists by their Korean names, and leaves out songs the service does not know', () => {
    const db = openDb();
    db.saveSongInfo(info(1, { artists: [{ id: id(50), name: 'IU', genres: ['kpop'] }] }), 1);
    expect(db.searchArtists(searchWords('아이유'), 5).map((row) => row.id)).toEqual([id(50)]);
    db.markSongsMissing([id(7)], 1);
    expect(db.searchSongs(searchWords(''), 5)).toEqual([]);
    expect(db.getSong(id(7))?.meta_missing).toBe(1);
    db.addNamedSongs([{ id: id(8), title: 'zzz', artist: 'yyy' }]);
    db.markSongsMissing([id(8)], 1);
    expect(db.searchSongs(['zzz'], 5)).toEqual([]);
  });
});

describe('db: bootstrap', () => {
  const data: Bootstrap = {
    version: 1, collectedAt: '2026-12-25T00:00:00Z',
    songs: [{
      id: id(1), title: 'A', artist: 'X', artists: [{ id: id(11), name: 'X' }], region: 'KR', releaseDate: null, album: 'Album A',
      tags: { recording: [], artist: [{ tag: 'k-pop', count: 5, genre_mbid: 'g' }] },
    }],
    lists: { [id(1)]: [[id(2), 10]] }, genreSeeds: { kpop: [id(1)] },
  };

  it('fills an empty store once, with the collection time as the time of the lists', () => {
    const db = openDb();
    expect(importBootstrap(db, data)).toBe(1);
    expect(db.getListState(id(1))).toEqual({ fetchedAt: Date.parse(data.collectedAt), size: 1 });
    expect(db.getSong(id(1))).toMatchObject({ region: 'KR', listens: null, album: 'Album A' });
    expect(JSON.parse(db.getArtists([id(11)]).get(id(11))!.genres!)).toEqual(['kpop']);
    expect(importBootstrap(db, data)).toBe(0);
  });

  it('brings only what is new to a store that is in use, and keeps all that it has learned', () => {
    const db = openDb();
    importBootstrap(db, data);
    db.saveSongInfo(info(1, { title: 'A (new name)', tags: { recording: [{ tag: 'pop', count: 9 }], artist: [] }, artists: [{ id: id(11), name: 'X', genres: ['pop'] }] }), 5);
    db.setListens([[id(1), 77]], 6);
    db.saveList(id(1), [{ id: id(3), score: 4, title: 'C', artist: 'Z' }], 7);
    db.saveSongInfo(info(9), 8);
    db.flushTouches(9);
    const song = (n: number, artist: number, tag: string): Bootstrap['songs'][number] => ({
      id: id(n), title: `S${n}`, artist: `N${artist}`, artists: [{ id: id(artist), name: `N${artist}` }], region: 'OTHER', releaseDate: '1970', album: 'B',
      tags: { recording: [], artist: [{ tag, count: 2 }] },
    });
    const before = db.sqlite.prepare('SELECT * FROM songs WHERE id IN (?, ?) ORDER BY id').all(id(1), id(9));
    // 2 is new, 3 was only known by name, 4 is by an artist whose genres the store already has.
    const next: Bootstrap = {
      ...data, songs: [...data.songs, song(2, 12, 'blues'), song(3, 13, 'j-pop'), song(4, 11, 'blues')],
      lists: { ...data.lists, [id(2)]: [[id(3), 8]] },
    };
    expect(importBootstrap(db, next)).toBe(3);
    expect(db.sqlite.prepare('SELECT * FROM songs WHERE id IN (?, ?) ORDER BY id').all(id(1), id(9))).toEqual(before);
    expect(db.getList(id(1))).toEqual([{ id: id(3), score: 4 }]);
    expect(db.getList(id(2))).toEqual([{ id: id(3), score: 8 }]);
    expect(db.getSong(id(3))).toMatchObject({ title: 'S3', album: 'B' });
    const genres = (n: number) => JSON.parse(db.getArtists([id(n)]).get(id(n))!.genres!) as string[];
    expect([genres(11), genres(12), genres(13)]).toEqual([['pop'], ['blues'], ['jpop']]);
    expect(importBootstrap(db, next)).toBe(0);
  });

  it('gives artists stored before a genre was added that genre, once, and leaves the others alone', () => {
    const db = openDb();
    const by = (n: number, artist: number, tag: string, genres: GenreId[]) => db.saveSongInfo(
      info(n, { artists: [{ id: id(artist), name: 'X', genres }], tags: { recording: [], artist: [{ tag, count: 3 }] } }), 1);
    by(1, 21, 'blues', []);
    by(2, 22, 'j-pop', []);
    // Its genres came from somewhere else than its tags: not touched.
    by(3, 23, 'jazz', ['pop']);
    // The tag is another artist's.
    db.saveSongInfo(info(4, {
      artists: [{ id: id(24), name: 'Y', genres: ['rock'] }, { id: id(25), name: 'Z', genres: [] }],
      tags: { recording: [], artist: [{ tag: 'blues', count: 3, artist_mbid: id(25) }] },
    }), 1);
    importBootstrap(db, { ...data, songs: [], lists: {} });
    const genres = (n: number) => JSON.parse(db.getArtists([id(n)]).get(id(n))!.genres!) as string[];
    expect([21, 22, 23, 24, 25].map(genres)).toEqual([['blues'], ['jpop'], ['pop'], ['rock'], ['blues']]);
    db.upsertArtist(id(21), 'X', ['jazz']);
    importBootstrap(db, { ...data, songs: [], lists: {} });
    expect(genres(21)).toEqual(['jazz']);
  });
});

describe('db: genres of an artist', () => {
  it('uses 1 + ln(count) per tag and gives [] without usable tags', () => {
    expect(genresFromTags([{ tag: 'jazz', count: 5 }, { tag: 'cool jazz', count: 2 }])).toEqual(['jazz']);
    expect(genresFromTags([{ tag: 'american', count: 3 }])).toEqual([]);
    expect(genresFromTags([])).toEqual([]);
  });
});

describe('db: performers and similar artists', () => {
  it('stores who played on a song, and the scores of similar artists', () => {
    const aid = (n: number) => `aaaaaaaa-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
    const db = openDb(':memory:');
    db.saveSongInfo(info(1, { performers: [aid(2)] }), 1000);
    db.saveSongInfo(info(2), 1000);
    expect(db.getSong(id(1))!.performers).toBe(JSON.stringify([aid(2)]));
    expect(db.getSong(id(2))!.performers).toBeNull();
    db.saveSimilarArtists(aid(1), [{ id: aid(2), score: 9 }, { id: aid(3), score: 4 }], 1);
    expect(db.similarArtistRows([aid(1), aid(9)])).toEqual(new Map([[aid(1), [{ id: aid(2), score: 9 }, { id: aid(3), score: 4 }]]]));
    db.close();
  });
});
