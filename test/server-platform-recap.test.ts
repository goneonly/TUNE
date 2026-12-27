// @vitest-environment node
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createCatalog } from '../server/catalog.ts';
import { BLOCK_PAUSE_MS, RECAP_IDLE_MS, RECAP_PAGES } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { createRecapService, mergePlayed, parseListensPage, parseStats, periodStart } from '../server/platform-recap.ts';
import { createPoolService } from '../server/pool.ts';
import { createApi } from '../server/routes.ts';
import { createSearch } from '../server/search.ts';
import { createUpstream } from '../server/upstream.ts';
import type { PlatformRecap, RecapPeriod } from '../src/api/types.ts';
import { createClock, createFakeFetch, gapsOf, htmlReply, jsonReply, statusReply } from './server-helpers.ts';
import { addSong, aid, createWorld, handlerOf, setup, sid } from './server-world.ts';

/** 2026-12-26 13:00 UTC */
const NOW = Date.UTC(2026, 11, 26, 13);
const sec = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 1000;

const listen = (at: number, title: string, artist: string, extra: { id?: string; album?: string; artistId?: string } = {}) => ({
  listened_at: at,
  track_metadata: {
    track_name: title, artist_name: artist, ...(extra.album ? { release_name: extra.album } : {}),
    ...(extra.id ? { mbid_mapping: { recording_mbid: extra.id, artists: [{ artist_credit_name: artist, artist_mbid: extra.artistId ?? aid(1), join_phrase: '' }] } } : {}),
  },
});
const stat = (count: number, title: string, artist: string, extra: { id?: string; album?: string; artistId?: string } = {}) => ({
  listen_count: count, track_name: title, artist_name: artist, ...(extra.album ? { release_name: extra.album } : {}),
  ...(extra.id ? { recording_mbid: extra.id } : {}), ...(extra.artistId ? { artists: [{ artist_credit_name: artist, artist_mbid: extra.artistId, join_phrase: '' }] } : {}),
});

function setupRecap() {
  const world = createWorld();
  const clock = createClock(NOW);
  const lb = {
    stats: { rows: [] as unknown[], total: undefined as number | undefined, from: sec(2026, 1, 1), updated: NOW / 1000 - 3600 },
    /** Instead of the statistics. */
    statsReply: null as (() => Response) | null,
    listens: [] as ReturnType<typeof listen>[],
    listensReply: null as ((page: number) => Response | 'hang' | null) | null,
    pages: 0,
  };
  const base = handlerOf(world);
  const net = createFakeFetch(clock, (call) => {
    if (call.url.includes('/1/stats/user/')) {
      if (lb.statsReply) return lb.statsReply();
      return jsonReply({ payload: { recordings: lb.stats.rows, total_recording_count: lb.stats.total ?? lb.stats.rows.length, from_ts: lb.stats.from, last_updated: lb.stats.updated } });
    }
    if (/\/1\/user\/[^/]+\/listens/.test(call.url)) {
      const other = lb.listensReply?.(lb.pages++);
      if (other) return other;
      const params = new URL(call.url).searchParams;
      const before = Number(params.get('max_ts') ?? Infinity);
      const rows = lb.listens.filter((l) => l.listened_at < before).sort((a, b) => b.listened_at - a.listened_at).slice(0, Number(params.get('count')));
      return jsonReply({ payload: { count: rows.length, listens: rows, oldest_listen_ts: Math.min(...lb.listens.map((l) => l.listened_at)) } });
    }
    return base(call);
  });
  const logs: string[] = [];
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep, log: (line) => logs.push(line) });
  const db = openDb();
  const catalog = createCatalog({ db, upstream, now: clock.now });
  const service = createRecapService({ catalog, upstream, sleep: clock.sleep });
  const steps: string[] = [];
  /** Asks like the screen does, until the recap is there. */
  const ask = (period: RecapPeriod = 'year', user = 'listener') => clock.until((async (): Promise<PlatformRecap> => {
    for (;;) {
      const answer = await service.recap(user, period, new AbortController().signal);
      if (answer.done) return answer.recap;
      steps.push(`${answer.step} ${answer.counted}`);
    }
  })());
  const urls = (part: string) => net.calls.filter((c) => c.url.includes(part)).map((c) => c.url);
  return { world, clock, lb, db, catalog, upstream, service, ask, calls: net.calls, urls, logs, steps };
}

describe('the recap of a platform from its statistics', () => {
  it('counts every listen of the period, adds genres and years from the song information, and says what it could not classify', async () => {
    const t = setupRecap();
    addSong(t.world, 1, 1, { title: 'One', tags: [{ tag: 'jazz', count: 5, genre_mbid: 'g' }], artistTags: [], date: '1994-05-01' });
    addSong(t.world, 2, 2, { title: 'Two', tags: [{ tag: 'rock', count: 5, genre_mbid: 'g' }], artistTags: [], date: '2015' });
    t.lb.stats.rows = [
      stat(6, 'One', 'Alpha', { id: sid(1), album: 'First', artistId: aid(1) }), stat(3, 'Two', 'Beta', { id: sid(2), album: 'Second', artistId: aid(2) }),
      stat(1, 'Not in the catalogue', 'Gamma', { album: 'Third' }),
    ];
    const recap = await t.ask();
    expect(t.urls('/stats/')).toEqual(['https://api.listenbrainz.org/1/stats/user/listener/recordings?range=this_year&count=1000']);
    expect(t.urls('/listens')).toEqual([]);
    expect(recap).toMatchObject({ period: 'year', source: 'stats', songs: 3, capped: false, degraded: false, updatedAt: NOW - 3_600_000 });
    expect(recap.recap.counted).toBe(10);
    expect(recap.recap.songs.map((r) => [r.label, r.sub, r.count])).toEqual([['One', 'Alpha', 6], ['Two', 'Beta', 3], ['Not in the catalogue', 'Gamma', 1]]);
    expect(recap.recap.artists.map((r) => [r.label, r.count])).toEqual([['Alpha', 6], ['Beta', 3], ['Gamma', 1]]);
    expect(recap.recap.albums.map((r) => [r.label, r.sub])).toEqual([['First', 'Alpha'], ['Second', 'Beta'], ['Third', 'Gamma']]);
    // 9 of the 10 listens are of songs with information: 6 jazz of 1994, 3 rock of 2015.
    expect(recap.genreShare).toBeCloseTo(0.9);
    expect(recap.eraShare).toBeCloseTo(0.9);
    expect(recap.recap.genres.map((r) => [r.key, Math.round(r.share * 100)])).toEqual([['jazz', 67], ['rock', 33]]);
    expect(recap.recap.eras.map((r) => r.key)).toEqual(['1990s', '2010s']);
  });

  it('says so when there are more songs than the platform gives', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(6, 'One', 'Alpha')];
    t.lb.stats.total = 4000;
    expect(await t.ask()).toMatchObject({ source: 'stats', capped: true, songs: 1 });
  });

  it('asks for the range of the period', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(1, 'One', 'Alpha')];
    t.lb.stats.from = sec(2026, 12, 1);
    await t.ask('month');
    t.lb.stats.from = sec(2002, 10, 1);
    await t.ask('all');
    expect(t.urls('/stats/').map((url) => new URL(url).searchParams.get('range'))).toEqual(['this_month', 'all_time']);
    expect(t.urls('/listens')).toEqual([]);
  });
});

describe('old statistics', () => {
  it('are used when nothing was listened to since, after one look at the latest listen', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(4, 'One', 'Alpha')];
    t.lb.stats.updated = sec(2026, 9, 16);
    t.lb.listens = [listen(sec(2026, 2, 18), 'One', 'Alpha')];
    expect(await t.ask()).toMatchObject({ source: 'stats', updatedAt: sec(2026, 9, 16) * 1000, songs: 1 });
    expect(t.urls('/listens')).toEqual(['https://api.listenbrainz.org/1/user/listener/listens?count=1']);
  });
});

describe('counting the listens instead', () => {
  const cases: [string, (t: ReturnType<typeof setupRecap>) => void][] = [
    ['there are no statistics (204)', (t) => { t.lb.statsReply = () => new Response(null, { status: 204 }); }],
    ['they are old and there are newer listens', (t) => { t.lb.stats.updated = NOW / 1000 - 8 * 86_400; }],
    ['they are about another year', (t) => { t.lb.stats.from = sec(2025, 1, 1); }],
    ['the address is blocked', (t) => { t.lb.statsReply = () => htmlReply(); }],
    ['the answer makes no sense', (t) => { t.lb.statsReply = () => jsonReply({ nothing: 1 }); }],
  ];
  it.each(cases)('when %s', async (_name, change) => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(99, 'Wrong', 'Wrong')];
    change(t);
    t.lb.listens = [
      listen(sec(2026, 12, 20), 'One', 'Alpha'), listen(sec(2026, 12, 19), 'One', 'Alpha'), listen(sec(2026, 3, 1), 'Two', 'Beta'),
      listen(sec(2025, 12, 31), 'Last year', 'Old'),
    ];
    const recap = await t.ask();
    expect(recap).toMatchObject({ source: 'listens', songs: 2, capped: false, updatedAt: null });
    expect(recap.recap.songs.map((r) => [r.label, r.count])).toEqual([['One', 2], ['Two', 1]]);
  });

  it('a block page of the statistics rests only the statistics; they are not asked for again meanwhile', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => htmlReply();
    t.lb.listens = [listen(sec(2026, 12, 20), 'One', 'Alpha', { id: sid(1) })];
    addSong(t.world, 1, 1);
    await t.ask();
    expect(t.urls('/metadata/')).toHaveLength(1);
    await t.ask('month');
    expect(t.urls('/stats/')).toHaveLength(1);
    await t.clock.advance(BLOCK_PAUSE_MS);
    await t.ask('all');
    expect(t.urls('/stats/')).toHaveLength(2);
    // A block page of any other address rests the whole host, as before.
    t.lb.listensReply = () => htmlReply();
    await expect(t.ask('month', 'other')).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(t.clock.until(t.upstream.request('https://api.listenbrainz.org/1/x', { priority: 'user' }))).rejects.toMatchObject({ kind: 'blocked' });
  });

  it('reads page after page with the gap of the host, tells how far it is, and ends at the start of the period', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = Array.from({ length: 2500 }, (_, i) => listen(sec(2026, 12, 25) - i * 60, `Song ${i % 7}`, 'Alpha'));
    t.lb.listens.push(listen(sec(2020, 1, 1), 'Long ago', 'Old'));
    const recap = await t.ask();
    expect(recap.recap.counted).toBe(2500);
    expect(recap.capped).toBe(false);
    expect(t.urls('/listens')).toHaveLength(3);
    expect(t.urls('/listens')[1]).toContain(`max_ts=${sec(2026, 12, 25) - 999 * 60}`);
    expect(Math.min(...gapsOf(t.calls, 'api.listenbrainz.org'))).toBeGreaterThanOrEqual(1100);
    expect(t.steps).toContain('listens 1000');
  });

  it(`stops after ${RECAP_PAGES} pages and says so`, async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = Array.from({ length: 11_000 }, (_, i) => listen(sec(2026, 12, 25) - i * 60, `Song ${i % 7}`, 'Alpha'));
    const recap = await t.ask('all');
    expect(t.urls('/listens')).toHaveLength(RECAP_PAGES);
    expect(recap).toMatchObject({ capped: true, source: 'listens' });
    expect(recap.recap.counted).toBe(10_000);
  });

  it('a page that fails later leaves what came before, marked as not everything', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = Array.from({ length: 1500 }, (_, i) => listen(sec(2026, 12, 25) - i * 60, 'One', 'Alpha'));
    t.lb.listensReply = (page) => (page === 1 ? statusReply(400) : null);
    const recap = await t.ask();
    expect(recap).toMatchObject({ capped: true });
    expect(recap.recap.counted).toBe(1000);
  });

  it('an account without listens in the period gives an empty recap', async () => {
    const t = setupRecap();
    t.lb.statsReply = () => new Response(null, { status: 204 });
    t.lb.listens = [listen(sec(2020, 1, 1), 'Long ago', 'Old')];
    const recap = await t.ask('month');
    expect(recap.recap).toMatchObject({ total: 0, counted: 0, songs: [], genres: [] });
    expect(recap.genreShare).toBe(0);
  });

  it('tells apart an unknown user, a private one and a service that rests', async () => {
    for (const [status, code] of [[404, 'user_not_found'], [401, 'private']] as const) {
      const t = setupRecap();
      t.lb.statsReply = () => statusReply(status);
      t.lb.listensReply = () => statusReply(status);
      await expect(t.ask()).rejects.toMatchObject({ code });
    }
  });
});

describe('one count at a time', () => {
  it('the same question again waits for the same count', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(1, 'One', 'Alpha')];
    const [a, b] = await Promise.all([t.ask(), t.ask()]);
    expect(a.recap).toEqual(b.recap);
    expect(t.urls('/stats/')).toHaveLength(1);
  });

  it('ends when nobody has asked for some seconds; the next question starts again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const t = setupRecap();
      t.lb.statsReply = () => new Response(null, { status: 204 });
      t.lb.listensReply = () => 'hang';
      const ask = () => t.clock.until(t.service.recap('listener', 'year', new AbortController().signal));
      for (let i = 0; i < 3; i++) expect(await ask()).toMatchObject({ done: false });
      expect(t.urls('/stats/')).toHaveLength(1);
      vi.advanceTimersByTime(RECAP_IDLE_MS - 1);
      await ask();
      vi.advanceTimersByTime(RECAP_IDLE_MS);
      await t.clock.settle();
      const before = t.calls.length;
      await t.clock.advance(60_000);
      expect(t.calls.length).toBe(before); // nothing goes on in the background
      await ask();
      expect(t.urls('/stats/')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('nothing about the user is logged or stored', async () => {
    const t = setupRecap();
    t.lb.stats.rows = [stat(1, 'One', 'Alpha', { id: sid(1) })];
    addSong(t.world, 1, 1);
    await t.ask('year', 'secret-listener');
    expect(t.logs.join('\n')).not.toContain('secret');
    const kept = JSON.stringify([...t.db.getSongs([sid(1)]).values(), t.db.counts()]);
    expect(kept).not.toContain('secret');
  });
});

describe('reading and merging', () => {
  it('periods begin at 0:00 UTC', () => {
    expect(periodStart('month', NOW)).toBe(sec(2026, 12, 1));
    expect(periodStart('year', NOW)).toBe(sec(2026, 1, 1));
    expect(periodStart('all', NOW)).toBe(0);
  });

  it('rows without a title, an artist or a count are skipped, wrong shapes are refused', () => {
    expect(parseStats(null)).toBeNull();
    expect(parseStats({ payload: { recordings: [], last_updated: 'x' } })).toBeNull();
    expect(() => parseStats({ payload: {} })).toThrow();
    expect(() => parseListensPage([])).toThrow();
    const stats = parseStats({ payload: { recordings: [stat(2, 'A', 'B feat. C'), stat(0, 'A', 'B'), { listen_count: 3 }], last_updated: 1, from_ts: 0 } })!;
    expect(stats.songs).toHaveLength(1);
    // Without the credited artists of the platform the guests are left out.
    expect(stats.songs[0]!.artists).toEqual([{ id: null, name: 'B' }]);
  });

  it('versions of a song by the same artist are one song', () => {
    const one = { artists: [{ id: null, name: 'Alpha' }], album: null, id: null };
    const merged = mergePlayed([
      { ...one, title: 'Song', artist: 'Alpha', count: 2, last: 5, album: 'Album' }, { ...one, title: 'Song (Remastered)', artist: 'Alpha feat. Beta', count: 3, last: 9, id: sid(1) },
      { ...one, title: 'Song', artist: 'Gamma', count: 1, last: 1 },
    ]);
    expect(merged.map((s) => [s.title, s.count, s.id, s.album])).toEqual([['Song (Remastered)', 5, sid(1), 'Album'], ['Song', 1, null, null]]);
  });
});

describe('the address /api/connect/listenbrainz/recap', () => {
  it('checks the platform, the user, the period and the fields, and never says the user name in a log', async () => {
    const t = setup({ auto: true });
    const asked: unknown[] = [];
    const recaps = { recap: async (...args: unknown[]) => { asked.push(args.slice(0, 2)); return { done: false as const, step: 'listens' as const, counted: 7 }; } };
    const api = createApi({ catalog: t.catalog, search: createSearch(t.catalog), pool: createPoolService(t.catalog), recaps });
    const server = http.createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const post = (path: string, body: unknown, method = 'POST') => new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path, headers: { 'Content-Type': 'application/json' } }, (res) => {
        let text = '';
        res.on('data', (chunk: Buffer) => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(method === 'POST' ? JSON.stringify(body) : undefined);
    });
    const path = '/api/connect/listenbrainz/recap';
    try {
      expect(await post(path, { user: ' listener ', period: 'year' })).toEqual({ status: 200, json: { done: false, step: 'listens', counted: 7 } });
      expect(asked).toEqual([['listener', 'year']]);
      for (const [body, code] of [
        [{ user: 'a/b', period: 'year' }, 'bad_user'], [{ user: 'a', period: 'week' }, 'bad_period'], [{ user: 'a' }, 'bad_period'], [{ user: 'a', period: 'year', name: 'x' }, 'unknown_field'], [[], 'bad_body'],
      ] as const) expect((await post(path, body)).json.error.code).toBe(code);
      expect((await post('/api/connect/spotify/recap', { user: 'a', period: 'year' })).status).toBe(404);
      expect((await post(path, null, 'GET')).status).toBe(405);
      expect(asked).toHaveLength(1);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
