// @vitest-environment node
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES } from '../server/config.ts';
import { createPoolService } from '../server/pool.ts';
import { createApi, createStatic, hostAllowed } from '../server/routes.ts';
import { createSearch } from '../server/search.ts';
import { addSong, aid, setup, sid } from './server-world.ts';

interface Reply { status: number; text: string; json: any }
function call(port: number, options: { method?: string; path: string; headers?: Record<string, string>; body?: string | Buffer }): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, method: options.method ?? 'GET', path: options.path, headers: options.headers,
    }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (chunk: Buffer) => parts.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        let json: unknown = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode!, text, json });
      });
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

const GOOD_TASTE = { genres: { jazz: 2 }, artists: {}, eras: ['1990s'] };
const asJson = { 'Content-Type': 'application/json' };

describe('routes', () => {
  const folder = mkdtempSync(join(tmpdir(), 'routes-'));
  const t = setup({ genreSeeds: {}, auto: true });
  let server: http.Server;
  let port = 0;
  const post = (path: string, body: unknown, headers: Record<string, string> = asJson) =>
    call(port, { method: 'POST', path, headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

  beforeAll(async () => {
    addSong(t.world, 1, 1, { title: 'Supernova', listens: 100 });
    addSong(t.world, 2, 2, { listens: 50 });
    t.world.similar.set(sid(1), [{ id: sid(2), score: 10 }]);
    t.world.artistSongs.set(aid(1), [sid(1)]);
    mkdirSync(join(folder, 'dist'));
    writeFileSync(join(folder, 'dist', 'index.html'), '<html>app</html>');
    writeFileSync(join(folder, 'secret.txt'), 'secret');
    // Real time here: the fake clock is for the tests of the queue. The fake services answer at once.
    const api = createApi({ catalog: t.catalog, search: createSearch(t.catalog), pool: createPoolService(t.catalog) });
    const serveStatic = createStatic(join(folder, 'dist'));
    server = http.createServer((req, res) => (req.url?.startsWith('/api/') ? void api(req, res) : serveStatic(req, res)));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(folder, { recursive: true, force: true });
  });

  it('knows which Host headers are local', () => {
    for (const host of ['localhost', 'localhost:5173', '127.0.0.1:80', 'LOCALHOST:1']) expect(hostAllowed(host)).toBe(true);
    for (const host of ['evil.com', 'localhost.evil.com', '127.0.0.1.evil.com:80', '', undefined, '[::1]:5173', 'localhost:abc']) expect(hostAllowed(host)).toBe(false);
  });

  it('refuses a request with another Host, in the API and for files', async () => {
    for (const path of ['/api/search?q=a', '/', '/index.html']) {
      const reply = await call(port, { path, headers: { Host: 'evil.example' } });
      expect(reply.status).toBe(403);
    }
    const reply = await call(port, { path: '/api/search?q=a', headers: { Host: 'evil.example' } });
    expect(reply.json.error.code).toBe('bad_host');
  });

  it('answers errors as { error: { code, message } } with a Korean message', async () => {
    const reply = await call(port, { path: '/api/search?q=' });
    expect(reply.status).toBe(400);
    expect(reply.json).toEqual({ error: { code: 'bad_query', message: expect.stringMatching(/[가-힣]/) } });
    expect((await call(port, { path: '/api/nothing' })).status).toBe(404);
    expect((await call(port, { method: 'POST', path: '/api/search?q=a' })).status).toBe(405);
  });

  it('checks the search address', async () => {
    expect((await call(port, { path: '/api/search?q=' + 'x'.repeat(101) })).status).toBe(400);
    expect((await call(port, { path: '/api/search?q=abc&mode=everything' })).json.error.code).toBe('bad_mode');
    const local = await call(port, { path: '/api/search?q=supernova&mode=local' });
    expect(local.status).toBe(200);
    expect(local.json).toEqual({ songs: [], artists: [] }); // nothing is stored yet
    const songs = await call(port, { path: '/api/search?q=Supernova%20Artist%201&mode=songs' });
    expect(songs.json.songs).toEqual([{ id: sid(1), title: 'Supernova', artist: 'Artist 1' }]);
    expect((await call(port, { path: '/api/search?q=supernova' })).json.songs).toHaveLength(1);
  });

  it('searches text with / and \\ and other symbols, in every mode (the check of the address looks at the path only)', async () => {
    for (const q of ['AC/DC', 'K/DA', 'a\\b', '</script>', 'a..b', '50%', '#1 hit', 'AC%2FDC', '..', 'a//b']) {
      for (const mode of ['local', 'songs', 'artists']) {
        const reply = await call(port, { path: `/api/search?q=${encodeURIComponent(q)}&mode=${mode}` });
        expect(reply.status, `${q} ${mode}`).toBe(200);
        expect(reply.json).toEqual({ songs: expect.any(Array), artists: expect.any(Array) });
      }
    }
    // not encoded at all in the query part
    expect((await call(port, { path: '/api/search?q=AC/DC&mode=local' })).status).toBe(200);
    expect((await call(port, { path: `/api/search?q=AC%2FDC#frag` })).status).toBe(200);
  });

  it('still refuses a traversal in the path of the API', async () => {
    for (const path of ['/api/%2e%2e/search?q=a', '/api/search%2f?q=a', '/api/..%2fsearch?q=a', '/api/..%5csearch?q=a',
      '/api//search?q=a', '/api/search/../search?q=a', `/api/artists%2f${aid(1)}/songs`, `/api/artists/${aid(1)}%2fsongs`, '/api/artists/..%2f..%2fsecret/songs']) {
      expect((await call(port, { path })).status, path).toBe(404);
    }
    expect((await call(port, { path: `/api/artists/${aid(1)}/songs?x=a%2Fb` })).status).toBe(200);
  });

  it('checks the artists addresses', async () => {
    for (const query of ['genres=disco:1', 'genres=jazz:3', 'genres=jazz', 'genres=jazz:1:1', 'limit=0', 'limit=121', 'limit=abc', 'limit=1.5']) {
      expect((await call(port, { path: `/api/artists?${query}` })).status, query).toBe(400);
    }
    const ok = await call(port, { path: '/api/artists?genres=jazz:2,kpop:1&limit=5' });
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({ artists: expect.any(Array) });
    expect((await call(port, { path: '/api/artists/not-an-id/songs' })).json.error.code).toBe('bad_id');
    t.db.upsertArtist(aid(2), 'Artist 2');
    t.world.similarArtists.set(aid(1), [{ id: aid(999), score: 9 }, { id: aid(2), score: 5 }]);
    const near = await call(port, { path: `/api/artists/${aid(1)}/similar` });
    expect(near.status).toBe(200);
    // An artist that only the outside service knows has no name here and is left out.
    expect(near.json.artists.map((a: { id: string }) => a.id)).toContain(aid(2));
    expect(near.json.artists.every((a: { id: string; name: string }) => a.name !== '' && a.id !== aid(1) && a.id !== aid(999))).toBe(true);
    expect((await call(port, { path: '/api/artists/x/similar' })).json.error.code).toBe('bad_id');
    const songs = await call(port, { path: `/api/artists/${aid(1)}/songs` });
    expect(songs.status).toBe(200);
    expect(songs.json).toEqual([{ id: sid(1), title: 'Supernova', artist: 'Artist 1' }]);
  });

  it('accepts warm for up to 12 artist ids, answers 202 without a body', async () => {
    const ok = await post('/api/warm', { artists: [aid(1)] });
    expect(ok.status).toBe(202);
    expect(ok.text).toBe('');
    expect((await post('/api/warm', { artists: ['x'] })).json.error.code).toBe('bad_id');
    expect((await post('/api/warm', { artists: Array.from({ length: 13 }, (_, i) => aid(i + 1)) })).status).toBe(400);
    expect((await post('/api/warm', { artists: [], name: 'Kim' })).json.error.code).toBe('unknown_field');
  });

  it('answers a pool request with the songs around the taste', async () => {
    const reply = await post('/api/pool', { taste: GOOD_TASTE, history: [sid(1)] });
    expect(reply.status).toBe(200);
    expect(Object.keys(reply.json).sort()).toEqual(['degraded', 'edges', 'listenCounts', 'missing', 'pendingArtists', 'relations', 'songs']);
    expect(reply.json.songs.map((s: { id: string }) => s.id)).toContain(sid(1));
    expect(reply.json.songs[0].artists[0]).toEqual({ id: aid(1), name: 'Artist 1' });
  });

  it('refuses a pool request that has a name, a birth year or any other field', async () => {
    const bad = [
      { taste: GOOD_TASTE, history: [], name: 'Kim' },
      { taste: { ...GOOD_TASTE, name: 'Kim' }, history: [] },
      { taste: { ...GOOD_TASTE, birthYear: 1990 }, history: [] },
      { taste: GOOD_TASTE },
      { history: [] },
      [],
      'text',
    ];
    for (const body of bad) {
      const reply = await post('/api/pool', JSON.stringify(body));
      expect(reply.status, JSON.stringify(body)).toBe(400);
    }
  });

  it('checks every id, genre, era, strength and count of a pool request', async () => {
    const cases: [string, unknown][] = [
      ['history id', { taste: GOOD_TASTE, history: ['x'] }],
      ['history id with a capital letter', { taste: GOOD_TASTE, history: [sid(1).toUpperCase().replace(/^0+/, 'A')] }],
      ['history of 101', { taste: GOOD_TASTE, history: Array.from({ length: 101 }, () => sid(1)) }],
      ['history is not a list', { taste: GOOD_TASTE, history: sid(1) }],
      ['unknown genre', { taste: { ...GOOD_TASTE, genres: { disco: 1 } }, history: [] }],
      ['strength 3', { taste: { ...GOOD_TASTE, genres: { jazz: 3 } }, history: [] }],
      ['strength "1"', { taste: { ...GOOD_TASTE, genres: { jazz: '1' } }, history: [] }],
      ['artist id', { taste: { ...GOOD_TASTE, artists: { IU: 1 } }, history: [] }],
      ['artist strength', { taste: { ...GOOD_TASTE, artists: { [aid(1)]: 0 } }, history: [] }],
      ['13 artists', { taste: { ...GOOD_TASTE, artists: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [aid(i + 1), 1])) }, history: [] }],
      ['unknown era', { taste: { ...GOOD_TASTE, eras: ['1960s'] }, history: [] }],
      ['eras not a list', { taste: { ...GOOD_TASTE, eras: '1990s' }, history: [] }],
    ];
    for (const [name, body] of cases) {
      const reply = await post('/api/pool', body);
      expect(reply.status, name).toBe(400);
    }
    const twelve = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [aid(i + 1), 2]));
    expect((await post('/api/pool', { taste: { ...GOOD_TASTE, artists: twelve }, history: [sid(1)] })).status).toBe(200);
  });

  it('takes one song id that will probably be pressed, and nothing else', async () => {
    expect((await post('/api/likely', { song: sid(1) })).status).toBe(202);
    expect((await post('/api/likely', { song: 'x' })).json.error.code).toBe('bad_id');
    expect((await post('/api/likely', {})).status).toBe(400);
    expect((await post('/api/likely', { song: sid(1), history: [] })).json.error.code).toBe('unknown_field');
    expect((await call(port, { path: '/api/likely' })).status).toBe(405);
  });

  it('refuses a body that is not JSON, has the wrong type, or is too big', async () => {
    expect((await post('/api/pool', 'not json')).json.error.code).toBe('bad_json');
    expect((await post('/api/pool', { taste: GOOD_TASTE, history: [] }, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await post('/api/pool', { taste: GOOD_TASTE, history: [] }, {})).status).toBe(415);
    expect((await post('/api/pool', { taste: GOOD_TASTE, history: [sid(1)] }, { 'Content-Type': 'application/json; charset=utf-8' })).status).toBe(200);
    const big = JSON.stringify({ taste: GOOD_TASTE, history: [], pad: 'x'.repeat(MAX_BODY_BYTES) });
    expect((await post('/api/pool', big)).status).toBe(413);
    expect((await post('/api/warm', big)).status).toBe(413);
  });

  it('answers 503 when there is no song at all', async () => {
    const empty = setup({ auto: true });
    empty.world.down = true;
    // a catalog with nothing stored and every service down: same wiring, new server
    const api = createApi({ catalog: empty.catalog, search: createSearch(empty.catalog), pool: { expect: async () => {}, expectNothing: () => {}, build: async () => { const { NoSongsError } = await import('../server/pool.ts'); throw new NoSongsError(); } } });
    const other = http.createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    const reply = await call((other.address() as AddressInfo).port, {
      method: 'POST', path: '/api/pool', headers: asJson, body: JSON.stringify({ taste: GOOD_TASTE, history: [] }),
    });
    other.closeAllConnections();
    await new Promise((resolve) => other.close(resolve));
    expect(reply.status).toBe(503);
    expect(reply.json.error.code).toBe('no_songs');
  });

  it('never leaves the folder of the files', async () => {
    expect((await call(port, { path: '/' })).text).toBe('<html>app</html>');
    expect((await call(port, { path: '/some/page' })).text).toBe('<html>app</html>'); // a screen address
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/a/../../secret.txt', '/%2e%2e%2fsecret.txt', '/secret.txt', '/api/../secret.txt', '/api/%2e%2e/secret.txt', '/..\\secret.txt']) {
      const reply = await call(port, { path });
      expect(reply.text, path).not.toContain('secret');
      expect([400, 404], path).toContain(reply.status === 200 ? 200 : reply.status);
      if (reply.status === 200) expect(reply.text, path).toBe('<html>app</html>');
    }
  });
});
