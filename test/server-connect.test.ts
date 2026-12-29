// @vitest-environment node
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CONNECT_MESSAGES, ConnectError, createConnectService, parseListens } from '../server/connect.ts';
import type { ConnectService } from '../server/connect.ts';
import type { NamedTrack } from '../src/api/types.ts';
import { createCatalog } from '../server/catalog.ts';
import { openDb } from '../server/db.ts';
import { createPoolService } from '../server/pool.ts';
import { createApi } from '../server/routes.ts';
import { createSearch } from '../server/search.ts';
import { createUpstream, UpstreamError } from '../server/upstream.ts';
import { createClock, createFakeFetch, gapsOf, htmlReply, jsonReply, statusReply } from './server-helpers.ts';
import { addSong, createWorld, handlerOf, setup, sid } from './server-world.ts';

// One ListenBrainz listen as the platform gives it.
const row = (sec: number, title: string, artist: string, mbid?: string, where: 'mapping' | 'info' = 'mapping') => ({
  listened_at: sec,
  track_metadata: {
    track_name: title, artist_name: artist,
    ...(mbid && where === 'mapping' ? { mbid_mapping: { recording_mbid: mbid } } : {}),
    ...(mbid && where === 'info' ? { additional_info: { recording_mbid: mbid } } : {}),
  },
});

function setupConnect() {
  const world = createWorld();
  const clock = createClock();
  const lb = {
    listens: new Map<string, unknown[]>(),
    reply: null as Response | Error | null,
    /** `${artist.toLowerCase()}\u0000${title.toLowerCase()}` -> id */
    acr: new Map<string, string>(),
    acrDown: false,
  };
  const base = handlerOf(world);
  const net = createFakeFetch(clock, (call) => {
    if (world.down) return statusReply(503);
    if (world.stall.some((part) => call.url.includes(part))) return 'hang';
    const m = /\/1\/user\/([^/]+)\/listens/.exec(call.url);
    if (m) {
      if (lb.reply instanceof Error) return lb.reply;
      if (lb.reply) return lb.reply.clone();
      const rows = lb.listens.get(decodeURIComponent(m[1]!));
      return rows ? jsonReply({ payload: { count: rows.length, listens: rows } }) : jsonReply({ code: 404, error: 'Cannot find user' }, 404);
    }
    if (call.url.includes('/acr-lookup/')) {
      if (lb.acrDown) return statusReply(503);
      return jsonReply((call.body as { artist_credit_name: string; recording_name: string }[]).flatMap((r, index) => {
        const id = lb.acr.get(`${r.artist_credit_name.toLowerCase()}\u0000${r.recording_name.toLowerCase()}`);
        return id ? [{ index, recording_mbid: id, recording_name: r.recording_name, artist_credit_name: r.artist_credit_name }] : [];
      }));
    }
    return base(call);
  });
  const logs: string[] = [];
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep, log: (line: string) => logs.push(line) });
  const db = openDb();
  const catalog = createCatalog({ db, upstream, now: clock.now });
  const service = createConnectService({ catalog, upstream });
  return { world, clock, lb, db, catalog, upstream, service, calls: net.calls, logs };
}
type Test = ReturnType<typeof setupConnect>;
const run = (t: Test, user = 'test-listener', signal = new AbortController().signal) =>
  t.clock.until(t.service.importListens('listenbrainz', user, signal));
const failure = async (promise: Promise<unknown>) => {
  try { await promise; } catch (error) { return error as ConnectError; }
  throw new Error('it did not fail');
};

describe('parseListens', () => {
  it('reads the mapping id, then additional_info, and skips broken rows', () => {
    const answer = {
      payload: {
        listens: [
          row(100, 'A', 'X', sid(1)), row(300, 'B', 'Y', sid(2), 'info'), row(200, 'C', 'Z'),
          { track_metadata: { track_name: 'No time', artist_name: 'Q' } }, row(400, '  ', 'Q'), row(500, 'Title', ''),
          { listened_at: 600, track_metadata: 'x' },
        ],
      },
    };
    const listens = parseListens(answer);
    expect(listens.map((l) => [l.at, l.title, l.artist, l.mbid])).toEqual([
      [300_000, 'B', 'Y', sid(2)], [200_000, 'C', 'Z', null], [100_000, 'A', 'X', sid(1)],
    ]);
  });

  it('throws on an answer without payload.listens', () => {
    for (const bad of [null, {}, { payload: {} }, { payload: { listens: 'x' } }, []]) expect(() => parseListens(bad)).toThrow(UpstreamError);
  });
});

describe('importing listens', () => {
  it('matches by the id ListenBrainz gives and returns the listens oldest first', async () => {
    const t = setupConnect();
    for (const n of [1, 2, 3]) addSong(t.world, n, n);
    t.lb.listens.set('test-listener', [
      row(4000, 'Song 3', 'Artist 3', sid(3)), row(3000, 'Song 2', 'Artist 2', sid(2)), row(2500, 'Song 2', 'Artist 2', sid(2)),
      row(1000, 'Song 1', 'Artist 1', sid(1)),
    ]);
    const result = await run(t);
    // The same song twice in a row is one listen (the older one stays).
    expect(result.listens).toEqual([{ id: sid(1), at: 1_000_000 }, { id: sid(2), at: 2_500_000 }, { id: sid(3), at: 4_000_000 }]);
    expect(result).toMatchObject({ found: 3, missed: 0, scanned: 4, degraded: false });
    expect(result.songs.map((s) => [s.id, s.title, s.artist])).toEqual([
      [sid(1), 'Song 1', 'Artist 1'], [sid(2), 'Song 2', 'Artist 2'], [sid(3), 'Song 3', 'Artist 3'],
    ]);
  });

  it('asks for 300 listens in one request with the user name encoded', async () => {
    const t = setupConnect();
    t.lb.listens.set('a b', []);
    await run(t, 'a b');
    const asked = t.calls.filter((c) => c.url.includes('/listens'));
    expect(asked).toHaveLength(1);
    expect(asked[0]!.url).toContain('/user/a%20b/listens');
    expect(asked[0]!.url).toContain('count=300');
  });

  it('falls back to the store by plain title and main artist', async () => {
    const t = setupConnect();
    addSong(t.world, 5, 2);
    await t.clock.until(t.catalog.loadSongs([sid(5)], 'user'));
    t.lb.listens.set('test-listener', [row(1000, 'Song 5 (Remastered)', 'Artist 2 feat. X')]);
    const before = t.calls.length;
    const result = await run(t);
    expect(result.listens.map((l) => l.id)).toEqual([sid(5)]);
    expect(t.calls.slice(before).filter((c) => c.url.includes('/acr-lookup/'))).toHaveLength(0);
  });

  it('looks the rest up by name, 50 at a time, and checks them with ④', async () => {
    const t = setupConnect();
    const rows: unknown[] = [];
    for (let i = 0; i < 60; i++) {
      const n = 100 + i;
      addSong(t.world, n, 3);
      t.lb.acr.set(`artist 3\u0000song ${n}`, sid(n));
      rows.push(row(10_000 - i, `Song ${n}`, 'Artist 3'));
    }
    t.lb.listens.set('test-listener', rows);
    const result = await run(t);
    const acr = t.calls.filter((c) => c.url.includes('/acr-lookup/'));
    expect(acr.map((c) => (c.body as unknown[]).length)).toEqual([50, 10]);
    const asked = t.calls.filter((c) => c.url.includes('/metadata/recording/')).flatMap((c) => (c.body as { recording_mbids: string[] }).recording_mbids);
    expect(new Set(asked).size).toBe(60);
    expect(result).toMatchObject({ found: 60, missed: 0, scanned: 60, degraded: false });
  });

  it('an id the metadata service does not know falls back to the name', async () => {
    const t = setupConnect();
    addSong(t.world, 7, 4, { known: false });
    addSong(t.world, 8, 4);
    t.lb.acr.set('artist 4\u0000song 7', sid(8));
    t.lb.listens.set('test-listener', [row(1000, 'Song 7', 'Artist 4', sid(7))]);
    const result = await run(t);
    expect(result.listens.map((l) => l.id)).toEqual([sid(8)]);
    expect(result.missed).toBe(0);
  });

  it('counts the tracks it could not find within the window', async () => {
    const t = setupConnect();
    addSong(t.world, 1, 1);
    addSong(t.world, 2, 2);
    t.lb.listens.set('test-listener', [
      row(6000, 'Song 1', 'Artist 1', sid(1)), row(5000, 'Missing X', 'Nobody'), row(4000, 'Song 2', 'Artist 2', sid(2)),
      row(3000, 'Missing X', 'Nobody'), row(2000, 'Missing Y', 'Nobody'), row(1000, 'Missing Z', 'Nobody'),
    ]);
    const result = await run(t);
    expect(result).toMatchObject({ found: 2, missed: 3, scanned: 6 });
  });

  it('keeps the latest 100 matched listens and counts misses only inside them', async () => {
    const t = setupConnect();
    for (let i = 0; i < 10; i++) addSong(t.world, 200 + i, 5);
    const rows: unknown[] = [];
    for (let i = 0; i < 150; i++) rows.push(row(2_000_000 - i, `Song ${200 + (i % 10)}`, 'Artist 5', sid(200 + (i % 10))));
    for (let k = 0; k < 10; k++) rows.push(row(1_000_000 - k, `Lost ${k}`, 'Nobody'));
    t.lb.listens.set('test-listener', rows);
    const result = await run(t);
    expect(result.listens).toHaveLength(100);
    expect(result).toMatchObject({ missed: 0, scanned: 160, found: 10 });
    expect(result.listens.every((l, i, all) => i === 0 || l.at > all[i - 1]!.at)).toBe(true);
  });

  it('an empty history answers with nothing and asks nothing else', async () => {
    const t = setupConnect();
    t.lb.listens.set('test-listener', []);
    const result = await run(t);
    expect(result).toEqual({ listens: [], songs: [], found: 0, missed: 0, scanned: 0, degraded: false });
    expect(t.calls).toHaveLength(1);
  });
});

describe('what goes wrong', () => {
  it('an unknown user is user_not_found (404)', async () => {
    const t = setupConnect();
    const error = await failure(run(t, 'test-nobody'));
    expect(error).toBeInstanceOf(ConnectError);
    expect([error.status, error.code, error.message]).toEqual([404, 'user_not_found', CONNECT_MESSAGES.userNotFound]);
  });

  it('401 and 403 are private', async () => {
    for (const status of [401, 403]) {
      const t = setupConnect();
      t.lb.reply = jsonReply({}, status);
      const error = await failure(run(t));
      expect([error.status, error.code]).toEqual([403, 'private']);
    }
  });

  it('a bot block or lasting 429 is rate_limited', async () => {
    for (const reply of [htmlReply(), statusReply(429)]) {
      const t = setupConnect();
      t.lb.reply = reply;
      const error = await failure(run(t));
      expect([error.status, error.code, error.message]).toEqual([503, 'rate_limited', CONNECT_MESSAGES.rateLimited]);
    }
  });

  it('a service that cannot be reached is unavailable, one that keeps saying 5xx is rate_limited', async () => {
    const t = setupConnect();
    t.lb.reply = new Error('connection refused');
    const error = await failure(run(t));
    expect([error.status, error.code, error.message]).toEqual([503, 'unavailable', CONNECT_MESSAGES.unavailable]);
    const down = setupConnect();
    down.world.down = true;
    const busy = await failure(run(down));
    expect([busy.status, busy.code]).toEqual([503, 'rate_limited']);
    const garbage = setupConnect();
    garbage.lb.reply = jsonReply({ nothing: true });
    expect((await failure(run(garbage))).code).toBe('unavailable');
  });

  it('a deadline before the listens arrive is timeout', async () => {
    const t = setupConnect();
    t.lb.listens.set('test-listener', []);
    const service = createConnectService({ catalog: t.catalog, upstream: t.upstream, deadline: () => AbortSignal.abort() });
    const error = await failure(t.clock.until(service.importListens('listenbrainz', 'test-listener', new AbortController().signal)));
    expect([error.status, error.code, error.message]).toEqual([503, 'timeout', CONNECT_MESSAGES.timeout]);
  });

  it('when the name lookup fails the matched listens still come, degraded', async () => {
    const t = setupConnect();
    addSong(t.world, 1, 1);
    addSong(t.world, 2, 2);
    t.lb.acrDown = true;
    t.lb.listens.set('test-listener', [
      row(3000, 'Song 1', 'Artist 1', sid(1)), row(2000, 'Song 2', 'Artist 2', sid(2)), row(1000, 'Name only', 'Somebody'),
    ]);
    const result = await run(t);
    expect(result.listens.map((l) => l.id)).toEqual([sid(2), sid(1)]);
    expect(result).toMatchObject({ found: 2, missed: 1, degraded: true });
  });

  it('one import at a time', async () => {
    const t = setupConnect();
    addSong(t.world, 1, 1);
    t.lb.listens.set('test-listener', [row(1000, 'Song 1', 'Artist 1', sid(1))]);
    t.world.stall = ['/listens'];
    const first = new AbortController();
    const running = t.service.importListens('listenbrainz', 'test-listener', first.signal);
    running.catch(() => {});
    await t.clock.settle();
    const busy = await failure(run(t));
    expect([busy.status, busy.code, busy.message]).toEqual([429, 'busy', CONNECT_MESSAGES.busy]);
    first.abort();
    await running.catch(() => {});
    t.world.stall = [];
    expect((await run(t)).found).toBe(1);
  });

  it('keeps 1.1 s between requests to api.listenbrainz.org', async () => {
    const t = setupConnect();
    addSong(t.world, 1, 1);
    addSong(t.world, 2, 2);
    t.lb.listens.set('test-listener', [row(2000, 'Song 1', 'Artist 1', sid(1)), row(1000, 'Song 2', 'Artist 2', sid(2))]);
    await run(t);
    const gaps = gapsOf(t.calls, 'api.listenbrainz.org');
    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps.every((gap) => gap >= 1100)).toBe(true);
  });

  it('never writes the user name into logs or messages', async () => {
    const t = setupConnect();
    addSong(t.world, 1, 1);
    t.lb.listens.set('test-listener', [row(1000, 'Song 1', 'Artist 1', sid(1))]);
    await run(t);
    const error = await failure(run(t, 'test-nobody'));
    expect(t.logs.join('\n')).not.toContain('test-listener');
    expect(t.logs.join('\n')).not.toContain('test-nobody');
    expect(error.message).not.toContain('test-nobody');
  });
});

describe('the songs of a history file', () => {
  const match = (t: Test, tracks: NamedTrack[], visitor = 'a', signal = new AbortController().signal) => t.clock.until(t.service.matchTracks(tracks, visitor, signal));

  it('answers in the order of the names: from the store, by id and by name', async () => {
    const t = setupConnect();
    for (const n of [1, 2, 3]) addSong(t.world, n, n);
    await t.clock.until(t.catalog.loadSongs([sid(1)], 'user'));
    t.lb.acr.set('artist 3\u0000song 3', sid(3));
    const result = await match(t, [
      { title: 'Nothing', artist: 'Nobody' }, { title: 'Song 3', artist: 'Artist 3' }, { title: 'Song 1 (Remastered)', artist: 'Artist 1' },
      { title: 'Song 2', artist: 'Artist 2', mbid: sid(2) }, { title: 'song 3', artist: 'Artist 3 feat. X' },
    ]);
    expect(result.ids).toEqual([null, sid(3), sid(1), sid(2), sid(3)]);
    expect(result.songs.map((s) => s.id).sort()).toEqual([sid(1), sid(2), sid(3)]);
    expect(result.degraded).toBe(false);
    // One question for the two names that the store does not have; the same song is asked for once.
    const asked = t.calls.filter((c) => c.url.includes('/acr-lookup/'));
    expect(asked.map((c) => (c.body as unknown[]).length)).toEqual([2]);
    expect(t.calls.some((c) => c.url.includes('/user/'))).toBe(false);
  });

  it('asks for all 300 names, 50 at a time', async () => {
    const t = setupConnect();
    const result = await match(t, Array.from({ length: 300 }, (_, i) => ({ title: `Lost ${i}`, artist: 'Nobody' })));
    expect(t.calls.filter((c) => c.url.includes('/acr-lookup/'))).toHaveLength(6);
    expect(result).toEqual({ ids: Array(300).fill(null), songs: [], degraded: false });
  });

  it('says when names could not be looked up, and keeps names out of the log', async () => {
    const t = setupConnect();
    t.lb.acrDown = true;
    const result = await match(t, [{ title: 'Private Song', artist: 'Private Artist' }]);
    expect(result).toEqual({ ids: [null], songs: [], degraded: true });
    expect(t.logs.length).toBeGreaterThan(0);
    expect(t.logs.join('\n')).not.toContain('Private');
  });

  it('several people at once, one visitor not more than three, and a cancelled one makes room', async () => {
    const t = setupConnect();
    t.world.stall = ['/acr-lookup/'];
    const begin = (visitor: string, n: number) => {
      const stop = new AbortController();
      const running = t.service.matchTracks([{ title: `Lost ${n}`, artist: 'Nobody' }], visitor, stop.signal);
      running.catch(() => {});
      return { stop, running };
    };
    const own = [1, 2, 3].map((n) => begin('a', n));
    await t.clock.settle();
    await expect(begin('a', 4).running).rejects.toMatchObject({ status: 429, code: 'busy' });
    const others = [5, 6, 7].map((n) => begin(`b${n}`, n));
    await expect(begin('c', 8).running).rejects.toMatchObject({ status: 429 });
    own[0]!.stop.abort();
    await own[0]!.running.catch(() => {});
    const next = begin('c', 9);
    let failed = false;
    next.running.catch(() => { failed = true; });
    await t.clock.settle();
    expect(failed).toBe(false);
    for (const { stop, running } of [...own, ...others, next]) { stop.abort(); await running.catch(() => {}); }
  });
});

describe('the import address', () => {
  const t = setup({ genreSeeds: {}, auto: true });
  const fake: ConnectService & { users: string[]; tracks: NamedTrack[][] } = {
    users: [], tracks: [],
    async importListens(_platform, user) {
      fake.users.push(user);
      if (user === 'nobody') throw new ConnectError(404, 'user_not_found', CONNECT_MESSAGES.userNotFound);
      return { listens: [{ id: sid(1), at: 1000 }], songs: [{ id: sid(1), title: 'Song 1', artist: 'Artist 1' }], found: 1, missed: 0, scanned: 1, degraded: false };
    },
    async matchTracks(tracks) {
      fake.tracks.push([...tracks]);
      if (tracks[0]!.title === 'Boom') throw new Error('Boom by Somebody');
      return { ids: tracks.map(() => sid(1)), songs: [{ id: sid(1), title: 'Song 1', artist: 'Artist 1' }], degraded: false };
    },
  };
  const api = createApi({ catalog: t.catalog, search: createSearch(t.catalog), pool: createPoolService(t.catalog), connect: fake });
  let server: http.Server;
  let port = 0;
  const asJson = { 'Content-Type': 'application/json' };
  function call(method: string, path: string, body?: string, headers: Record<string, string> = asJson) {
    return new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
        const parts: Buffer[] = [];
        res.on('data', (chunk: Buffer) => parts.push(chunk));
        res.on('end', () => {
          let json: unknown = null;
          try { json = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* none */ }
          resolve({ status: res.statusCode!, json });
        });
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  const post = (body: unknown, path = '/api/connect/listenbrainz/import', headers?: Record<string, string>) =>
    call('POST', path, typeof body === 'string' ? body : JSON.stringify(body), headers);

  beforeAll(async () => {
    server = http.createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('imports for a good user name, trimmed and NFC', async () => {
    const reply = await post({ user: '  test-listener ' });
    expect(reply.status).toBe(200);
    expect(Object.keys(reply.json).sort()).toEqual(['degraded', 'found', 'listens', 'missed', 'scanned', 'songs']);
    expect(fake.users.at(-1)).toBe('test-listener');
    await post({ user: 'e\u0301' });
    expect(fake.users.at(-1)).toBe('\u00e9');
  });

  it('refuses bad names', async () => {
    for (const user of ['', '   ', 'a/b', 'a\\b', 'x'.repeat(65), 'a\u0007', 5, null]) {
      const before = fake.users.length;
      const reply = await post({ user });
      expect([reply.status, reply.json.error.code]).toEqual([400, 'bad_user']);
      expect(fake.users).toHaveLength(before);
    }
    expect((await post({})).json.error.code).toBe('bad_user');
  });

  it('refuses extra fields', async () => {
    const reply = await post({ user: 'x', name: 'y' });
    expect([reply.status, reply.json.error.code]).toEqual([400, 'unknown_field']);
  });

  it('unknown platform is 404 and GET is 405', async () => {
    const other = await post({ user: 'x' }, '/api/connect/spotify/import');
    expect([other.status, other.json.error.code]).toEqual([404, 'unknown_platform']);
    const get = await call('GET', '/api/connect/listenbrainz/import');
    expect(get.status).toBe(405);
  });

  it("passes the service's error on", async () => {
    const reply = await post({ user: 'nobody' });
    expect(reply.status).toBe(404);
    expect(reply.json.error).toEqual({ code: 'user_not_found', message: CONNECT_MESSAGES.userNotFound });
  });

  it('answers only this computer', async () => {
    const sent: { status?: number; body?: string } = {};
    const res = {
      headersSent: false, writableEnded: false, on: () => res,
      writeHead(status: number) { sent.status = status; return res; },
      end(body?: string) { sent.body = body; },
    };
    const before = fake.users.length;
    const req = { headers: { host: '127.0.0.1:5173' }, url: '/api/connect/listenbrainz/import', method: 'POST', socket: { remoteAddress: '192.168.0.5' } };
    await api(req as never, res as never);
    expect(sent.status).toBe(403);
    expect(JSON.parse(sent.body!).error.code).toBe('local_only');
    expect(fake.users).toHaveLength(before);
  });

  it('needs JSON', async () => {
    const reply = await post('user=x', undefined, { 'Content-Type': 'text/plain' });
    expect([reply.status, reply.json.error.code]).toEqual([415, 'bad_content_type']);
  });

  describe('for history files', () => {
    const path = '/api/connect/file/match';
    const good = { title: '좋은 날', artist: 'IU' };

    it('takes names and ids only', async () => {
      const reply = await post({ tracks: [good, { title: ' T ', artist: 'A', mbid: sid(1) }] }, path);
      expect(reply.status).toBe(200);
      expect(reply.json).toEqual({ ids: [sid(1), sid(1)], songs: [{ id: sid(1), title: 'Song 1', artist: 'Artist 1' }], degraded: false });
      expect(fake.tracks.at(-1)).toEqual([good, { title: 'T', artist: 'A', mbid: sid(1) }]);
      for (const [body, code] of [
        [{ tracks: [{ ...good, at: 1 }] }, 'unknown_field'], [{ tracks: [good], user: 'x' }, 'unknown_field'], [{ tracks: [] }, 'bad_tracks'], [{}, 'bad_tracks'],
        [{ tracks: Array(301).fill(good) }, 'bad_tracks'], [{ tracks: [{ title: 'x' }] }, 'bad_track'], [{ tracks: [{ title: ' ', artist: 'x' }] }, 'bad_track'],
        [{ tracks: [{ title: 'x'.repeat(201), artist: 'x' }] }, 'bad_track'], [{ tracks: ['x'] }, 'bad_track'], [{ tracks: [{ ...good, mbid: 'x' }] }, 'bad_id'],
      ] as const) {
        const bad = await post(body, path);
        expect([bad.status, bad.json.error.code]).toEqual([400, code]);
      }
      expect((await call('GET', path)).status).toBe(405);
    });

    it('takes 300 of the longest Korean names, and not much more', async () => {
      const longest = { title: '가'.repeat(200), artist: '나'.repeat(200), mbid: sid(1) };
      expect((await post({ tracks: Array(300).fill(longest) }, path)).status).toBe(200);
      expect((await post({ tracks: [{ title: 'x'.repeat(500_000), artist: 'x' }] }, path).catch(() => ({ status: 413 }))).status).toBe(413);
    });

    it('logs no name when something breaks', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect((await post({ tracks: [{ title: 'Boom', artist: 'Somebody' }] }, path)).status).toBe(503);
      expect(log.mock.calls).toEqual([['match failed:', 'Error']]);
      log.mockRestore();
    });
  });
});
