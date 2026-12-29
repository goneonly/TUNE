// @vitest-environment node
/** The server on the internet: names, counting of requests, headers, and what stays as it was at home. */
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALONE_MS, createCompany, createLimiter, EVERYBODY, readSite, SMALL_CACHE, visitorOf, VISITOR_LIMITS } from '../server/deploy.ts';
import { cacheLimits, MAX_WAITING } from '../server/config.ts';
import { createPoolService } from '../server/pool.ts';
import type { PoolService } from '../server/pool.ts';
import { createApi, createStatic, hostAllowed, kindOf } from '../server/routes.ts';
import { createSearch } from '../server/search.ts';
import { createUpstream } from '../server/upstream.ts';
import { checkHint } from '../src/api/place.ts';
import { createClock, createFakeFetch, jsonReply } from './server-helpers.ts';
import { addSong, setup } from './server-world.ts';

describe('where the server runs', () => {
  it('stays on this computer unless a name or Railway says otherwise', () => {
    for (const env of [{}, { PUBLIC_HOST: '' }, { PUBLIC_HOST: ' , ' }, { PORT: '80', DATA_DIR: '/x' }, { RAILWAY_VOLUME_MOUNT_PATH: '/data' }]) {
      expect(readSite(env, false)).toMatchObject({ open: false, listen: '127.0.0.1', previews: true });
    }
    expect(readSite({ RAILWAY_VOLUME_MOUNT_PATH: '/data' }, false).dataDir).toBeUndefined();
    expect(readSite({ PUBLIC_HOST: 'a.example', RAILWAY_PROJECT_ID: 'x' }, true)).toMatchObject({ open: false, listen: '127.0.0.1' });
  });

  it('opens for its names only, uses the volume, and can go without previews', () => {
    const site = readSite({ PUBLIC_HOST: 'Tune.example, www.tune.example,http://bad', RAILWAY_PUBLIC_DOMAIN: 'x.up.railway.app', RAILWAY_VOLUME_MOUNT_PATH: '/data' }, false);
    expect(site).toMatchObject({ open: true, listen: '0.0.0.0', dataDir: '/data', previews: true });
    expect([...site.hosts]).toEqual(['tune.example', 'www.tune.example', 'x.up.railway.app']);
    for (const host of ['tune.example', 'TUNE.example:443', 'x.up.railway.app']) expect(hostAllowed(host, site)).toBe(true);
    for (const host of ['localhost', '127.0.0.1:80', 'evil.example', 'x.tune.example', '', undefined]) expect(hostAllowed(host, site)).toBe(false);
    expect(readSite({ PUBLIC_HOST: 'a.example', PREVIEWS: 'off', DATA_DIR: '/mine' }, false)).toMatchObject({ previews: false, dataDir: '/mine' });
  });

  it('on Railway without a domain it runs, but no name opens it', () => {
    const site = readSite({ RAILWAY_PROJECT_ID: 'x' }, false);
    expect(site.open).toBe(true);
    expect(hostAllowed('localhost', site)).toBe(false);
  });

  it('fits a volume of half a gigabyte', () => {
    const { dbBytes, coverBytes } = cacheLimits(SMALL_CACHE);
    expect(dbBytes + coverBytes).toBeLessThan(400 * 1024 * 1024);
  });
});

describe('counting requests', () => {
  const from = (ip: string | undefined, remote = '10.0.0.1') => visitorOf({ headers: ip === undefined ? {} : { 'x-real-ip': ip }, socket: { remoteAddress: remote } } as never);

  it('knows a visitor by the address the proxy gives; one IPv6 home is one visitor', () => {
    expect(from('203.0.113.7')).toBe('203.0.113.7');
    expect(from(undefined)).toBe('10.0.0.1');
    expect(from('2001:db8:1:2:aaaa::1')).toBe(from('2001:0db8:0001:0002::9'));
    expect(from('2001:db8:1:3::1')).not.toBe(from('2001:db8:1:2::1'));
    expect(from('::1')).toBe('0:0:0:0');
    expect(from('x'.repeat(5000)).length).toBeLessThanOrEqual(64);
  });

  it('lets a burst through, then says how long to wait, and fills up again', () => {
    let t = 0;
    const limiter = createLimiter(() => t);
    const { burst, perMinute } = VISITOR_LIMITS.pool;
    for (let i = 0; i < burst; i++) expect(limiter.take('a', 'pool')).toBe(0);
    const wait = limiter.take('a', 'pool');
    expect(wait).toBeGreaterThan(0);
    expect(limiter.take('b', 'pool')).toBe(0);
    expect(limiter.take('a', 'cover')).toBe(0);
    t += wait * 1000;
    expect(limiter.take('a', 'pool')).toBe(0);
    t += (60_000 * burst) / perMinute;
    for (let i = 0; i < burst; i++) expect(limiter.take('a', 'pool')).toBe(0);
  });

  it('holds for everybody together, also with made-up addresses', () => {
    const limiter = createLimiter(() => 0);
    let passed = 0;
    for (let i = 0; i < VISITOR_LIMITS.ask.burst * EVERYBODY * 2; i++) if (limiter.take(`made-up ${i}`, 'ask') === 0) passed++;
    expect(passed).toBe(VISITOR_LIMITS.ask.burst * EVERYBODY);
  });

  it('counts every address as what it costs', () => {
    expect(['local', null].map((mode) => kindOf('/api/search', mode))).toEqual(['look', 'look']);
    expect(['songs', 'artists'].map((mode) => kindOf('/api/search', mode))).toEqual(['ask', 'ask']);
    expect(['/api/likely', '/api/pool', '/api/cover/x', '/api/connect/listenbrainz/recap', '/api/connect/listenbrainz/import', '/api/artists/x/songs', '/api/warm'].map((path) => kindOf(path, null)))
      .toEqual(['likely', 'pool', 'cover', 'recap', 'connect', 'ask', 'ask']);
  });
});

describe('the line to an outside service', () => {
  it('turns requests away at once when it is full; a request that is already waiting can be joined', async () => {
    const clock = createClock();
    const net = createFakeFetch(clock, () => jsonReply({ ok: true }));
    const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep, maxWaiting: { user: 2, likely: 1, background: 1, ahead: 1 } });
    const ask = (n: number, priority: 'user' | 'background' = 'user') => upstream.request(`https://a.example/${n}`, { priority }).then(() => 'ok', (error) => error.kind as string);
    const first = ask(0);
    await clock.settle();
    const all = Promise.all([first, ask(1), ask(2), ask(3), ask(2), ask(4, 'background'), ask(5, 'background')]);
    await clock.until(all);
    expect(await all).toEqual(['ok', 'ok', 'ok', 'busy', 'ok', 'ok', 'busy']);
    expect(MAX_WAITING.user).toBeGreaterThan(20);
  });
});

describe('an open server', () => {
  const folder = mkdtempSync(join(tmpdir(), 'deploy-'));
  const t = setup({ genreSeeds: {}, auto: true });
  const site = readSite({ PUBLIC_HOST: 'tune.example', PREVIEWS: 'off' }, false);
  let server: http.Server;
  let pool: PoolService;
  const expected: string[] = [];
  let now = 0;
  const call = (path: string, headers: Record<string, string> = {}, method = 'GET', body?: string) =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method, headers: { Host: 'tune.example', ...headers } }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; }).on('end', () => resolve({ status: res.statusCode!, headers: res.headers, text }));
      });
      req.on('error', reject).end(body);
    });

  beforeAll(async () => {
    addSong(t.world, 1, 1, { title: 'Supernova', listens: 100 });
    mkdirSync(join(folder, 'assets'));
    writeFileSync(join(folder, 'index.html'), '<!doctype html><html lang="ko">app</html>');
    writeFileSync(join(folder, 'assets', 'index-abc.js'), 'x');
    pool = { ...createPoolService(t.catalog), expect: async (id) => { expected.push(id); }, expectNothing: () => { expected.push('nothing'); } };
    const api = createApi({
      catalog: t.catalog, search: createSearch(t.catalog), pool, site, limiter: createLimiter(() => 0), company: createCompany(() => now),
      cache: { report: () => ({}) } as never, connect: { importListens: async () => ({ listens: [] }) } as never,
    });
    const files = createStatic(folder, site);
    server = http.createServer((req, res) => (req.url?.startsWith('/api/') ? void api(req, res) : files(req, res)));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(folder, { recursive: true, force: true });
  });

  it('answers its own name with safe headers, other names not, and the health check under any name', async () => {
    const page = await call('/');
    expect(page.status).toBe(200);
    expect(page.headers['content-security-policy']).toContain("default-src 'self'");
    expect(page.headers['strict-transport-security']).toBeDefined();
    expect((await call('/', { Host: 'evil.example' })).status).toBe(403);
    expect((await call('/api/search?q=a', { Host: 'localhost' })).status).toBe(403);
    expect(await call('/api/health', { Host: 'healthcheck.railway.app' })).toMatchObject({ status: 200, text: '{"ok":true}' });
  });

  it('tells the page that there are no previews, and lets only the built files be kept', async () => {
    const page = await call('/');
    expect(page.text).toContain('<html data-previews="off" lang="ko">');
    expect(page.headers['cache-control']).toBe('no-cache');
    expect((await call('/assets/index-abc.js')).headers['cache-control']).toContain('immutable');
  });

  it('lets everybody connect ListenBrainz, and nobody read the state of the cache', async () => {
    const json = { 'Content-Type': 'application/json' };
    expect((await call('/api/connect/listenbrainz/import', json, 'POST', '{"user":"tester"}')).status).toBe(200);
    expect((await call('/api/cache-stats')).status).toBe(403);
  });

  it('prepares a song for a visitor only while nobody else asks for anything', async () => {
    const song = '00000000-0000-4000-8000-000000000001';
    const from = (address: string) => ({ 'Content-Type': 'application/json', 'X-Real-IP': address });
    const likely = (address: string) => call('/api/likely', from(address), 'POST', JSON.stringify({ song }));
    const search = (address: string) => call('/api/search?q=supernova&mode=songs', from(address));
    now += ALONE_MS;
    await search('203.0.113.1');
    expected.length = 0;
    expect((await likely('203.0.113.1')).status).toBe(202);
    expect(expected).toEqual([song]);
    await search('203.0.113.2'); // somebody else: what is prepared for the first ends, and nothing new is begun
    expect(expected).toEqual([song, 'nothing']);
    expect((await likely('203.0.113.1')).status).toBe(202);
    expect((await likely('203.0.113.2')).status).toBe(202);
    expect(expected).toEqual([song, 'nothing']);
  });

  it('refuses one visitor who asks too much, not the others', async () => {
    const { burst } = VISITOR_LIMITS.look;
    const many = await Promise.all(Array.from({ length: burst + 5 }, () => call('/api/search?q=a', { 'X-Real-IP': '203.0.113.7' })));
    const refused = many.filter((reply) => reply.status === 429);
    expect(refused).toHaveLength(5);
    expect(JSON.parse(refused[0]!.text).error.code).toBe('too_many');
    expect(Number(refused[0]!.headers['retry-after'])).toBeGreaterThan(0);
    expect((await call('/api/search?q=a', { 'X-Real-IP': '203.0.113.8' })).status).toBe(200);
  });
});

it('tells visitors to look at their connection, not at a server they do not have', () => {
  expect(checkHint('localhost')).toContain('서버가 실행 중인지');
  expect(checkHint('tune.example')).toContain('인터넷 연결');
});
