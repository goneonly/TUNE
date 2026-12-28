// @vitest-environment node
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createCacheKeeper, createStats } from '../server/cache.ts';
import { CACHE, SCHEMA_VERSION, TTL, cacheLimits } from '../server/config.ts';
import { createCoverService } from '../server/covers.ts';
import { openDb } from '../server/db.ts';
import type { Db, SongInfo } from '../server/db.ts';
import { createPoolService } from '../server/pool.ts';
import { createPreviewService, PREVIEW_TTL } from '../server/preview.ts';
import { createApi, isLocalAddress } from '../server/routes.ts';
import { createSearch, searchKey } from '../server/search.ts';
import { createUpstream } from '../server/upstream.ts';
import { createClock, createFakeFetch, jsonReply } from './server-helpers.ts';
import { addSong, aid, setup, sid } from './server-world.ts';

const DAY = 86_400_000;
const folders: string[] = [];
afterAll(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
const folder = () => { const f = mkdtempSync(join(tmpdir(), 'cache-')); folders.push(f); return f; };

const info = (n: number, artist = n, extra: Partial<SongInfo> = {}): SongInfo => ({
  id: sid(n), title: `Title ${n} ${'x'.repeat(200)}`, artist: `Artist ${artist}`, releaseDate: '2020-01-01', region: 'OTHER',
  album: `Album ${n}`, tags: { recording: [{ tag: 'pop', count: 3 }], artist: [] },
  artists: [{ id: aid(artist), name: `Artist ${artist}`, genres: ['pop'] }], ...extra,
});

/** n songs with information and a list of 20 rows each, stored at `at`. */
function fill(db: Db, count: number, at: number) {
  db.transaction(() => {
    for (let n = 1; n <= count; n++) {
      db.saveSongInfo(info(n, 1 + (n % 50)), at);
      db.saveList(sid(n), Array.from({ length: 20 }, (_, i) => ({ id: sid(100_000 + n * 20 + i), score: 20 - i })), at);
    }
  });
}

describe('cache: limits', () => {
  it('defaults to 500 MB for the store and 1 GB for covers, and reads CACHE_DB_MB and CACHE_COVERS_MB', () => {
    expect(cacheLimits({})).toEqual({ dbBytes: 500 * 1024 * 1024, coverBytes: 1024 * 1024 * 1024 });
    expect(cacheLimits({ CACHE_DB_MB: '2000', CACHE_COVERS_MB: '0.5' })).toEqual({ dbBytes: 2000 * 1024 * 1024, coverBytes: 512 * 1024 });
    // nonsense falls back to the default
    for (const value of ['', 'abc', '-5', '0']) expect(cacheLimits({ CACHE_DB_MB: value }).dbBytes).toBe(500 * 1024 * 1024);
  });
});

describe('cache: the store', () => {
  it('is version 6 or later, frees pages incrementally and has the search table and the time of use', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(6);
    const path = join(folder(), 'catalog.db');
    const raw = new DatabaseSync(path);
    raw.exec('CREATE TABLE songs (id TEXT PRIMARY KEY); PRAGMA user_version = 4'); // a store of the last version
    raw.close();
    const db = openDb(path);
    db.close();
    const check = new DatabaseSync(path);
    expect((check.prepare('PRAGMA auto_vacuum').get() as { auto_vacuum: number }).auto_vacuum).toBe(2);
    const columns = (check.prepare('PRAGMA table_info(songs)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toContain('used_at');
    expect((check.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'search_cache'").get() as { n: number }).n).toBe(1);
    check.close();
  });

  it('writes down when a song was read, in one go', () => {
    const db = openDb();
    db.saveSongInfo(info(1), 10); db.saveSongInfo(info(2), 10);
    db.getSongs([sid(1)]);
    expect(db.getSong(sid(2))).toBeDefined();
    db.flushTouches(5000);
    // read again here, so the row shows the time written by the flush above
    expect(db.getSongs([sid(1), sid(2)]).get(sid(1))!.used_at).toBe(5000);
    expect(db.getSong(sid(2))!.used_at).toBe(5000);
    db.getList(sid(1));
    db.flushTouches(6000);
    expect(db.getSong(sid(1))!.used_at).toBe(6000);
  });

  it('removes the least recently used songs over the cap, never the kept or recently used ones', () => {
    const db = openDb();
    const stats = createStats();
    const t0 = 10 * DAY;
    fill(db, 1500, t0);
    const full = db.usedBytes();
    let now = t0 + 2 * CACHE.recentMs;
    // song 1 is a shipped song, songs 2–10 were used a moment ago, songs 11–20 a little before (older than recentMs)
    db.getSongs(Array.from({ length: 10 }, (_, i) => sid(11 + i)));
    db.flushTouches(t0 + CACHE.recentMs / 2);
    db.getSongs(Array.from({ length: 9 }, (_, i) => sid(2 + i)));
    const lines: string[] = [];
    const cap = Math.round(full / 2);
    const keeper = createCacheKeeper({ db, stats, dbBytes: cap, keep: [sid(1)], now: () => now, log: (line) => lines.push(line) });
    const removed = keeper.check();
    expect(removed).toBeGreaterThan(0);
    expect(db.usedBytes()).toBeLessThanOrEqual(cap * CACHE.keepRatio);
    for (let n = 1; n <= 20; n++) expect(db.getSong(sid(n)), `song ${n}`).toBeDefined();
    // the oldest unused ones went, with their lists and credits
    expect(db.getSong(sid(21))).toBeUndefined();
    expect(db.getListState(sid(21))).toBeUndefined();
    expect(db.getList(sid(21))).toEqual([]);
    expect(db.songArtists([sid(21)]).size).toBe(0);
    expect(lines.join('\n')).toMatch(/노래 \d+곡을 지웠어요/);
    expect(keeper.report().db).toMatchObject({ capBytes: cap, evictedSongs: removed });
    now += 1;
    expect(keeper.check()).toBe(0); // under the cap now
  });

  it('stops when only kept and recently used songs are left, and says so', () => {
    const db = openDb();
    fill(db, 300, 1000);
    const lines: string[] = [];
    const keeper = createCacheKeeper({ db, stats: createStats(), dbBytes: 1, keep: [], now: () => 1000 + CACHE.recentMs / 2, log: (l) => lines.push(l) });
    expect(keeper.check()).toBe(0);
    expect(db.songCount()).toBe(300);
    expect(lines.join('\n')).toContain('상한 아래로 줄이지 못했어요');
  });

  it('marks the songs of an artist as not fresh when one of them goes, and drops the artists left without songs', () => {
    const db = openDb();
    db.saveSongInfo(info(1, 1), 1000); db.saveSongInfo(info(2, 1), 1000); db.saveSongInfo(info(3, 2), 1000);
    db.setTopAt(aid(1), 1000); db.setTopAt(aid(2), 1000);
    db.saveSimilarArtists(aid(2), [{ id: aid(1), score: 5 }], 1000);
    db.upsertArtist(aid(9), 'Found by a search'); // no song: stays
    db.getSongs([sid(1)]); db.flushTouches(5000);
    const gone = db.evictSongs(10, 3000, new Set());
    expect(gone).toEqual({ songs: 2, artists: 1 });
    expect(db.getArtists([aid(1)]).get(aid(1))!.top_at).toBeNull(); // its song 2 went: ask again
    expect(db.getArtists([aid(2)]).size).toBe(0);
    expect(db.getSimilarArtists(aid(2))).toEqual({ at: null, ids: [] });
    expect(db.getArtists([aid(9)]).size).toBe(1);
  });

  it('gives the freed space back to the file system', () => {
    const path = join(folder(), 'catalog.db');
    const db = openDb(path);
    fill(db, 3000, 1000);
    db.shrink();
    const before = statSync(path).size;
    const keeper = createCacheKeeper({ db, stats: createStats(), dbBytes: Math.round(db.usedBytes() / 4), now: () => 10 * DAY });
    keeper.check();
    expect(statSync(path).size).toBeLessThan(before / 2);
    db.close();
  });

  it('drops outside search answers a week after they were fetched', () => {
    const db = openDb();
    db.saveSearch('old', 'songs', [], 1000);
    db.saveSearch('new', 'songs', [], 1000 + CACHE.searchKeepMs);
    createCacheKeeper({ db, stats: createStats(), dbBytes: 1e12, now: () => 1001 + CACHE.searchKeepMs }).check();
    expect(db.getSearch('old')).toBeUndefined();
    expect(db.getSearch('new')).toBeDefined();
  });
});

describe('cache: removal never breaks anything', () => {
  it('fetches a removed song and its list again, and the pool still answers', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { album: 'A' }); addSong(t.world, 2, 2, { album: 'B' }); addSong(t.world, 3, 3, { album: 'C' });
    t.world.similar.set(sid(1), [{ id: sid(2), score: 10 }, { id: sid(3), score: 5 }]);
    const pool = createPoolService(t.catalog);
    const first = await t.clock.until(pool.build({ taste: { genres: {}, artists: {}, eras: [] }, history: [sid(1)] }, new AbortController().signal));
    expect(first.songs.map((s) => s.id).sort()).toEqual([sid(1), sid(2), sid(3)]);
    await t.clock.advance(60_000); // the work ahead reads them too
    t.db.flushTouches(t.clock.now()); // the reads are written down with the time of the flush (every CACHE.checkMs)
    await t.clock.advance(2 * CACHE.recentMs);
    const keeper = createCacheKeeper({ db: t.db, stats: t.catalog.stats, dbBytes: 1, now: t.clock.now });
    keeper.check();
    expect(t.db.songCount()).toBe(0);
    const calls = t.calls.length;
    const again = await t.clock.until(pool.build({ taste: { genres: {}, artists: {}, eras: [] }, history: [sid(1)] }, new AbortController().signal));
    expect(again.songs.map((s) => s.id).sort()).toEqual([sid(1), sid(2), sid(3)]);
    expect(again.songs.find((s) => s.id === sid(2))?.album).toBe('B');
    expect(t.calls.length).toBeGreaterThan(calls); // fetched again
  });

  it('asks for the songs of an artist again when some of them were removed', async () => {
    const t = setup();
    for (let n = 1; n <= 4; n++) addSong(t.world, n, 1, { album: 'A' });
    t.world.artistSongs.set(aid(1), [sid(1), sid(2), sid(3), sid(4)]);
    expect(await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'))).toHaveLength(3);
    await t.clock.advance(2 * CACHE.recentMs);
    t.db.evictSongs(2, t.clock.now(), new Set([sid(3), sid(4)]));
    const before = t.callsTo('/recording?').length;
    expect(await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'))).toHaveLength(3);
    expect(t.callsTo('/recording?').length).toBe(before + 1);
  });
});

describe('cache: outside search answers', () => {
  it('asks once per normalized query and mode for a day, then again', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'Supernova' });
    const search = createSearch(t.catalog);
    await search.search('supernova', 'songs');
    await search.search('  SuperNova ', 'songs');
    expect(t.callsTo('recording-search')).toHaveLength(1);
    await search.search('supernova', 'artists'); // another mode is another answer
    expect(t.callsTo('/artist?')).toHaveLength(1);
    expect(t.catalog.stats.read().search).toMatchObject({ hit: 1, miss: 2 });
    // a day later the service is asked again
    const at = t.clock.now();
    while (t.clock.now() < at + TTL.search + 1) await t.clock.sleep(5000);
    await search.search('supernova', 'songs');
    expect(t.callsTo('recording-search')).toHaveLength(2);
  });

  it('serves an older answer when the service fails, and stores no failure', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'Supernova' });
    const search = createSearch(t.catalog);
    const fresh = await search.search('supernova', 'songs');
    expect(fresh.songs.map((s) => s.id)).toEqual([sid(1)]);
    t.db.saveSearch(searchKey('songs', 'supernova'), 'songs', [{ id: sid(1), title: 'Supernova', artist: 'Artist 1' }], 0); // old
    t.db.evictSongs(10, Number.MAX_SAFE_INTEGER, new Set()); // and the song itself is gone
    t.world.down = true;
    expect((await search.search('supernova', 'songs')).songs.map((s) => s.id)).toEqual([sid(1)]);
    expect(t.db.getSearch(searchKey('songs', 'other'))).toBeUndefined();
    await search.search('other', 'songs');
    expect(t.db.getSearch(searchKey('songs', 'other'))).toBeUndefined();
  });

  it('keeps no readable query in the store', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'Supernova' });
    await createSearch(t.catalog).search('supernova', 'songs');
    const rows = t.db.sqlite.prepare('SELECT key, mode FROM search_cache').all() as { key: string; mode: string }[];
    expect(rows).toEqual([{ key: searchKey('songs', 'supernova'), mode: 'songs' }]);
    expect(rows[0]!.key).toMatch(/^[0-9a-f]{64}$/);
    expect(searchKey('songs', 'Super  Nova')).toBe(searchKey('songs', 'super nova'));
  });
});

describe('cache: stale while revalidate', () => {
  it('answers an old list at once, refreshes it once in the background, and keeps it when that fails', async () => {
    const t = setup();
    addSong(t.world, 1, 1); addSong(t.world, 2, 2); addSong(t.world, 3, 3);
    t.world.similar.set(sid(1), [{ id: sid(2), score: 40 }]);
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    await t.clock.advance(TTL.similar + DAY);
    t.world.similar.set(sid(1), [{ id: sid(3), score: 50 }]);
    t.world.stall = ['similar-recordings'];
    // The refresh never answers, yet both callers get the old list without waiting for it.
    let answered = 0;
    void t.catalog.similar(sid(1), 'user').then(() => { answered++; });
    void t.catalog.similar(sid(1), 'user').then(() => { answered++; });
    await t.clock.settle();
    expect(answered).toBe(2);
    expect(t.callsTo('similar-recordings')).toHaveLength(2); // the first fetch and one refresh
    expect(t.catalog.stats.read().lists).toMatchObject({ stale: 2, refresh: 1 });
    t.world.stall = [];
    await t.clock.advance(30_000); // the stalled refresh times out and is tried again (background: 3 tries)
    expect(t.catalog.cachedSimilar(sid(1))).toEqual([{ id: sid(3), score: 50 }]);
    expect(t.db.getListState(sid(1))!.fetchedAt).toBeGreaterThan(TTL.similar);
  });

  it('answers old song information and listens at once, and refreshes them in the background', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { album: 'Old', listens: 5 });
    await t.clock.until(t.catalog.loadSongs([sid(1)], 'user'));
    await t.clock.until(t.catalog.loadListens([sid(1)], 'user'));
    await t.clock.advance(TTL.song + DAY);
    t.world.songs.get(sid(1))!.album = 'New';
    t.world.songs.get(sid(1))!.listens = 9;
    t.world.stall = ['metadata', 'popularity'];
    let done = 0;
    void t.catalog.loadSongs([sid(1)], 'user').then(() => { done++; });
    void t.catalog.loadListens([sid(1)], 'user').then(() => { done++; });
    await t.clock.settle();
    expect(done).toBe(2);
    expect(t.db.getSong(sid(1))!.album).toBe('Old');
    t.world.stall = [];
    await t.clock.advance(30_000);
    expect(t.db.getSong(sid(1))).toMatchObject({ album: 'New', listens: 9 });
  });

  it('still waits for a song it knows nothing about, or knows without any release', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { album: 'Album' });
    t.db.saveSongInfo({ ...info(1), album: null }, t.clock.now() - TTL.song - 1); // like a shipped song without release
    await t.clock.until(t.catalog.loadSongs([sid(1)], 'user'));
    expect(t.db.getSong(sid(1))!.album).toBe('Album');
  });

  it('answers old similar artists and an old preview at once, and refreshes them', async () => {
    const t = setup();
    t.world.similarArtists.set(aid(1), [{ id: aid(2), score: 9 }]);
    await t.clock.until(t.catalog.similarArtists(aid(1), 'user'));
    await t.clock.advance(TTL.similarArtists + DAY);
    t.world.similarArtists.set(aid(1), [{ id: aid(3), score: 9 }]);
    t.world.stall = ['similar-artists'];
    let got: string[] | undefined;
    void t.catalog.similarArtists(aid(1), 'user').then((ids) => { got = ids; });
    await t.clock.settle();
    expect(got).toEqual([aid(2)]);
    t.world.stall = [];
    await t.clock.advance(30_000);
    expect(t.db.getSimilarArtists(aid(1)).ids).toEqual([aid(3)]);

    // previews: an old address answers at once, a new one is asked for in the background
    const clock = createClock();
    let url = 'https://audio-ssl.itunes.apple.com/old.m4a';
    let hold = false;
    const net = createFakeFetch(clock, () => (hold ? 'hang' : jsonReply({ results: [{ artistName: 'Artist 1', trackName: 'Song 1', previewUrl: url, trackViewUrl: 'https://music.apple.com/us/album/a/1?i=2' }] })));
    const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep });
    const db = openDb();
    db.saveSongInfo({ ...info(1), title: 'Song 1', artist: 'Artist 1', artists: [{ id: aid(1), name: 'Artist 1', genres: null }] }, 1);
    const stats = createStats();
    const preview = createPreviewService({ db, upstream, now: clock.now, stats });
    expect((await clock.until(preview.lookup(sid(1))))!.previewUrl).toBe(url);
    await clock.advance(PREVIEW_TTL.found + DAY);
    url = 'https://audio-ssl.itunes.apple.com/new.m4a';
    hold = true;
    let answer: string | null | undefined;
    void preview.lookup(sid(1)).then((a) => { answer = a!.previewUrl; });
    await clock.settle();
    expect(answer).toBe('https://audio-ssl.itunes.apple.com/old.m4a');
    hold = false;
    await clock.advance(60_000);
    expect((await clock.until(preview.lookup(sid(1))))!.previewUrl).toBe(url);
    expect(stats.read().previews).toMatchObject({ hit: 1, stale: 1, miss: 1, refresh: 1 });
  });

  it('sends a user request before a background refresh that waits for the same host', async () => {
    const t = setup();
    for (let n = 1; n <= 3; n++) addSong(t.world, n, n);
    t.world.similar.set(sid(1), [{ id: sid(2), score: 1 }]);
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    await t.clock.advance(TTL.similar + DAY);
    const busy = t.catalog.similar(sid(5), 'user'); // takes the slot of the host
    await t.clock.settle();
    void t.catalog.similar(sid(1), 'user'); // old: a background refresh joins the line
    await t.clock.settle();
    const mine = t.catalog.similar(sid(3), 'user'); // a user request after it
    await t.clock.until(Promise.all([busy, mine]));
    await t.clock.advance(5000);
    const order = t.callsTo('similar-recordings').slice(1).map((c) => (c.body as { recording_mbids: string[] }[])[0]!.recording_mbids[0]);
    expect(order).toEqual([sid(5), sid(3), sid(1)]);
  });
});

describe('cache: one request per thing at a time', () => {
  it('asks for a song once when two callers want it at the same time', async () => {
    const t = setup();
    for (let n = 1; n <= 4; n++) addSong(t.world, n, 1);
    await t.clock.until(Promise.all([
      t.catalog.loadSongs([sid(1), sid(2), sid(3)], 'user'),
      t.catalog.loadSongs([sid(2), sid(3), sid(4)], 'user'),
      t.catalog.loadListens([sid(1)], 'user'),
    ]));
    const asked = t.callsTo('metadata/recording').flatMap((c) => (c.body as { recording_mbids: string[] }).recording_mbids);
    expect(asked.sort()).toEqual([sid(1), sid(2), sid(3), sid(4)]);
    for (let n = 1; n <= 4; n++) expect(t.db.getSong(sid(n))!.meta_at).not.toBeNull();
  });

  it('asks again itself when the caller it waited for gave up', async () => {
    const t = setup();
    addSong(t.world, 1, 1);
    const leave = new AbortController();
    const first = t.catalog.loadSongs([sid(1)], 'user', leave.signal);
    const second = t.catalog.loadSongs([sid(1)], 'user');
    first.catch(() => {});
    leave.abort();
    await t.clock.until(second);
    expect(t.db.getSong(sid(1))!.meta_at).not.toBeNull();
  });

  it('shares one list request between two callers of the same song', async () => {
    const t = setup();
    addSong(t.world, 1, 1); addSong(t.world, 2, 2);
    t.world.similar.set(sid(1), [{ id: sid(2), score: 1 }]);
    await t.clock.until(Promise.all([t.catalog.similar(sid(1), 'user'), t.catalog.similar(sid(1), 'background')]));
    expect(t.callsTo('similar-recordings')).toHaveLength(1);
  });
});

describe('cache: covers', () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
  const release = (n: number) => `aaaaaaaa-1111-4111-8111-${n.toString(16).padStart(12, '0')}`;

  it('keeps the folder under its cap, removing the least recently served pictures first', async () => {
    const db = openDb();
    for (let n = 1; n <= 4; n++) db.saveSongInfo(info(n, n, { coverRelease: release(n), coverId: n }), 1);
    const dir = join(folder(), 'covers');
    let now = 1_000_000_000;
    const calls: string[] = [];
    const stats = createStats();
    const fakeFetch = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response(new Uint8Array(JPEG), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    }) as typeof fetch;
    const covers = createCoverService({ db, dir, fetch: fakeFetch, now: () => now, gapMs: 0, capBytes: 3 * JPEG.length, stats });
    for (const n of [1, 2, 3]) { await covers.get(sid(n), 250); now += 2 * 3_600_000; }
    expect(covers.usage()).toMatchObject({ files: 3, bytes: 30, capBytes: 30, evicted: 0 });
    await covers.get(sid(1), 250); // served again: now the most recently used
    expect(calls).toHaveLength(3);
    now += 2 * 3_600_000;
    await covers.get(sid(4), 250); // over the cap: down to 90% of it, oldest first
    expect(existsSync(join(dir, `${sid(2)}-250.jpg`))).toBe(false);
    expect(existsSync(join(dir, `${sid(3)}-250.jpg`))).toBe(false);
    expect(existsSync(join(dir, `${sid(1)}-250.jpg`))).toBe(true);
    expect(existsSync(join(dir, `${sid(4)}-250.jpg`))).toBe(true);
    expect(covers.usage()).toMatchObject({ files: 2, bytes: 20, evicted: 2 });
    // a removed picture is simply fetched again
    expect((await covers.get(sid(2), 250))?.type).toBe('image/jpeg');
    expect(calls).toHaveLength(5);
    expect(stats.read().covers).toMatchObject({ hit: 1, miss: 5 });
  });

  it('reads what the folder already holds when it starts', async () => {
    const db = openDb();
    db.saveSongInfo(info(1, 1, { coverRelease: release(1), coverId: 1 }), 1);
    const dir = join(folder(), 'covers');
    const fakeFetch = (async () => new Response(new Uint8Array(JPEG), { status: 200, headers: { 'Content-Type': 'image/jpeg' } })) as typeof fetch;
    await createCoverService({ db, dir, fetch: fakeFetch, gapMs: 0 }).get(sid(1), 500);
    expect(createCoverService({ db, dir, fetch: fakeFetch, gapMs: 0 }).usage()).toMatchObject({ files: 1, bytes: JPEG.length });
  });
});

describe('cache: GET /api/cache-stats', () => {
  it('knows which addresses are this computer', () => {
    for (const address of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) expect(isLocalAddress(address)).toBe(true);
    for (const address of ['192.168.0.5', '10.0.0.1', '::ffff:192.168.0.5', '', undefined]) expect(isLocalAddress(address)).toBe(false);
  });

  it('shows sizes, counts and hit rates to this computer only', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'Supernova' });
    const search = createSearch(t.catalog);
    const cache = createCacheKeeper({ db: t.db, stats: t.catalog.stats, dbBytes: 500 * 1024 * 1024, now: t.clock.now });
    const api = createApi({ catalog: t.catalog, search, pool: createPoolService(t.catalog), cache });
    await search.search('supernova', 'songs');
    await search.search('supernova', 'songs');

    const server = http.createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const reply = await new Promise<{ status: number; json: any }>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/api/cache-stats' }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
      }).on('error', reject);
    });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    expect(reply.status).toBe(200);
    expect(reply.json.db).toMatchObject({ capBytes: 500 * 1024 * 1024, songs: 1, searches: 1, bytes: expect.any(Number) });
    expect(reply.json.counts.search).toMatchObject({ hit: 1, miss: 1, hitRate: 0.5 });
    expect(reply.json.covers).toBeNull();
    expect(cache.summary()).toMatch(/^캐시: DB [\d.]+MB\/500\.0MB \(노래 1곡.*적중률 .*search 50%/);

    // the same address from another computer
    const sent: { status?: number; body?: string } = {};
    const res = {
      headersSent: false, writableEnded: false, on: () => res,
      writeHead(status: number) { sent.status = status; return res; },
      end(body?: string) { sent.body = body; },
    };
    const req = { headers: { host: '127.0.0.1:5173' }, url: '/api/cache-stats', method: 'GET', socket: { remoteAddress: '192.168.0.5' } };
    await api(req as never, res as never);
    expect(sent.status).toBe(403);
    expect(JSON.parse(sent.body!).error.code).toBe('local_only');
    expect(sent.body).not.toContain('songs');
  });
});
