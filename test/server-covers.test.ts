// @vitest-environment node
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toSongInfo } from '../server/catalog.ts';
import { COVER_MISSING_TTL, coverHostAllowed, coverKnown, coverUrls, createCoverService, MAX_COVER_BYTES, sniffImage } from '../server/covers.ts';
import { importBootstrap, openDb } from '../server/db.ts';
import { TTL } from '../server/config.ts';
import type { Db } from '../server/db.ts';
import { createApi } from '../server/routes.ts';
import { createSources } from '../server/sources.ts';

const WITH = '11111111-1111-4111-8111-111111111111';
const GROUP_ONLY = '22222222-2222-4222-8222-222222222222';
const NONE = '33333333-3333-4333-8333-333333333333';
const UNKNOWN = '44444444-4444-4444-8444-444444444444';
const RELEASE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const GROUP = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const ARTIST = 'cccccccc-3333-4333-8333-cccccccccccc';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]);

const info = (id: string, extra: Record<string, unknown>) => ({
  id, title: 'Song', artist: 'Artist', releaseDate: '2020', region: 'OTHER' as const, tags: { recording: [], artist: [] },
  artists: [{ id: ARTIST, name: 'Artist', genres: null }], ...extra,
});

interface Call { url: string; init: RequestInit | undefined }
type Reply = (url: URL) => Response;

let dirs: string[] = [];
afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); dirs = []; });

function world(reply: Reply, now = () => 1_000_000) {
  const db = openDb();
  db.saveSongInfo(info(WITH, { coverRelease: RELEASE, coverId: 123456789012, releaseGroup: GROUP, lengthMs: 201_000 }), 1);
  db.saveSongInfo(info(GROUP_ONLY, { releaseGroup: GROUP }), 1);
  db.saveSongInfo(info(NONE, {}), 1);
  const dir = mkdtempSync(join(tmpdir(), 'covers-'));
  dirs.push(dir);
  const calls: Call[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return reply(new URL(String(input)));
  }) as typeof fetch;
  const service = createCoverService({ db, dir: join(dir, 'covers'), fetch: fakeFetch, now, gapMs: 0 });
  return { db, dir: join(dir, 'covers'), calls, service };
}

const image = (body: Buffer, type = 'image/jpeg') => new Response(new Uint8Array(body), { status: 200, headers: { 'Content-Type': type } });
const redirect = (to: string) => new Response(null, { status: 307, headers: { Location: to } });

describe('covers: helpers', () => {
  it('only allows the Cover Art Archive and archive.org over https', () => {
    expect(coverHostAllowed(new URL('https://coverartarchive.org/release/x/1-250.jpg'))).toBe(true);
    expect(coverHostAllowed(new URL('https://ia800505.us.archive.org/x.jpg'))).toBe(true);
    expect(coverHostAllowed(new URL('https://archive.org/download/x.jpg'))).toBe(true);
    expect(coverHostAllowed(new URL('http://coverartarchive.org/x'))).toBe(false);
    expect(coverHostAllowed(new URL('https://evilarchive.org/x'))).toBe(false);
    expect(coverHostAllowed(new URL('https://archive.org.evil.example/x'))).toBe(false);
    expect(coverHostAllowed(new URL('https://u@archive.org/x'))).toBe(false);
  });

  it('builds the release address first, then the release group front', () => {
    const row = { cover_release: RELEASE, cover_id: 7, release_group: GROUP, cover_missing_at: null };
    expect(coverUrls(row, 500)).toEqual([
      `https://coverartarchive.org/release/${RELEASE}/7-500.jpg`, `https://coverartarchive.org/release-group/${GROUP}/front-500`,
    ]);
    expect(coverUrls({ ...row, cover_release: null, cover_id: null }, 250)).toEqual([`https://coverartarchive.org/release-group/${GROUP}/front-250`]);
  });

  it('knows a cover unless the archive said "none" within 7 days', () => {
    const row = { cover_release: RELEASE, cover_id: 7, release_group: null, cover_missing_at: null };
    expect(coverKnown(row, 10)).toBe(true);
    expect(coverKnown({ ...row, cover_release: null }, 10)).toBe(false);
    expect(coverKnown({ ...row, cover_missing_at: 5 }, 10)).toBe(false);
    expect(coverKnown({ ...row, cover_missing_at: 5 }, 5 + COVER_MISSING_TTL)).toBe(true);
    expect(coverKnown(undefined, 10)).toBe(false);
  });

  it('tells pictures by their first bytes', () => {
    expect(sniffImage(JPEG)).toBe('image/jpeg');
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(Buffer.from('<html>'))).toBeNull();
  });

  it('reads the picture and the length from the metadata answer', async () => {
    const answer = {
      [WITH]: {
        recording: { name: 'Supernova', length: 178_000 },
        artist: { name: 'aespa', artists: [{ artist_mbid: ARTIST, name: 'aespa' }] },
        release: { name: 'Armageddon', year: 2024, caa_id: 38_000_000_001, caa_release_mbid: RELEASE, release_group_mbid: GROUP, mbid: RELEASE },
        tag: {},
      },
    };
    const sources = createSources({ request: async () => answer, close: () => {} });
    const meta = (await sources.recordingMetadata([WITH], { priority: 'user' })).get(WITH)!;
    expect(meta.release).toMatchObject({ caa_id: 38_000_000_001, caa_release_mbid: RELEASE, release_group_mbid: GROUP });
    const song = toSongInfo(WITH, meta);
    expect(song).toMatchObject({ coverRelease: RELEASE, coverId: 38_000_000_001, releaseGroup: GROUP, lengthMs: 178_000 });
    const db: Db = openDb();
    db.saveSongInfo(song, 1);
    expect(db.getSong(WITH)).toMatchObject({ cover_release: RELEASE, cover_id: 38_000_000_001, release_group: GROUP, length_ms: 178_000 });
  });
});

describe('covers: the shipped songs', () => {
  it('stores a shipped song without release information as old, so that it is asked again', () => {
    const db = openDb();
    const base = { title: 'T', artist: 'A', artists: [{ id: ARTIST, name: 'A' }], region: 'OTHER' as const, releaseDate: null, tags: { recording: [], artist: [] } };
    importBootstrap(db, {
      version: 1, collectedAt: '2026-12-25T00:00:00Z', lists: {}, genreSeeds: {},
      songs: [{ ...base, id: WITH, coverRelease: RELEASE, coverId: 5, lengthMs: 1000 }, { ...base, id: NONE }],
    });
    const at = Date.parse('2026-12-25T00:00:00Z');
    expect(db.getSong(WITH)).toMatchObject({ meta_at: at, cover_release: RELEASE, cover_id: 5, length_ms: 1000 });
    expect(at - db.getSong(NONE)!.meta_at!).toBeGreaterThan(TTL.song);
  });
});

describe('covers: the service', () => {
  it('fetches the picture once, follows the redirect to archive.org and keeps it on disk', async () => {
    const w = world((url) => (url.hostname === 'coverartarchive.org'
      ? redirect(`https://ia800505.us.archive.org/1/items/mbid-${RELEASE}/x_thumb500.jpg`) : image(JPEG)));
    const first = await w.service.get(WITH, 500);
    expect(first?.type).toBe('image/jpeg');
    expect(Buffer.compare(first!.body, JPEG)).toBe(0);
    expect(w.calls.map((c) => new URL(c.url).hostname)).toEqual(['coverartarchive.org', 'ia800505.us.archive.org']);
    expect(w.calls[0]!.url).toBe(`https://coverartarchive.org/release/${RELEASE}/123456789012-500.jpg`);
    // Nothing about the user travels: only a user agent and what we accept.
    const headers = w.calls[0]!.init!.headers as Record<string, string>;
    expect(Object.keys(headers).sort()).toEqual(['Accept', 'User-Agent']);
    expect(w.calls[0]!.init!.redirect).toBe('manual');
    expect(readFileSync(join(w.dir, `${WITH}-500.jpg`)).equals(JPEG)).toBe(true);

    const again = await w.service.get(WITH, 500);
    expect(again?.body.equals(JPEG)).toBe(true);
    expect(w.calls).toHaveLength(2);
  });

  it('shares one request between two askers', async () => {
    const w = world(() => image(PNG, 'image/png'));
    const [a, b] = await Promise.all([w.service.get(WITH, 250), w.service.get(WITH, 250)]);
    expect(a?.type).toBe('image/png');
    expect(b?.type).toBe('image/png');
    expect(w.calls).toHaveLength(1);
  });

  it('falls back to the release group front, and remembers "none" for 7 days', async () => {
    let now = 1_000_000;
    const w = world((url) => (url.pathname.startsWith('/release-group/') ? new Response('nope', { status: 404 }) : image(JPEG)), () => now);
    expect(await w.service.get(GROUP_ONLY, 250)).toBeNull();
    expect(w.calls.map((c) => c.url)).toEqual([`https://coverartarchive.org/release-group/${GROUP}/front-250`]);
    expect(w.db.getSong(GROUP_ONLY)!.cover_missing_at).toBe(now);
    expect(await w.service.get(GROUP_ONLY, 250)).toBeNull();
    expect(w.calls).toHaveLength(1);
    now += COVER_MISSING_TTL + 1;
    await w.service.get(GROUP_ONLY, 250);
    expect(w.calls).toHaveLength(2);
  });

  it('asks nothing for a song without a cover or an unknown song', async () => {
    const w = world(() => image(JPEG));
    expect(await w.service.get(NONE, 250)).toBeNull();
    expect(await w.service.get(UNKNOWN, 250)).toBeNull();
    expect(await w.service.get('../etc/passwd', 250)).toBeNull();
    expect(w.calls).toHaveLength(0);
  });

  it('rejects an answer that is not a picture, and keeps nothing', async () => {
    const w = world(() => new Response('<html>blocked</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    await expect(w.service.get(WITH, 250)).rejects.toThrow(/not a picture/);
    const liar = world(() => new Response('<html>', { status: 200, headers: { 'Content-Type': 'image/jpeg' } }));
    await expect(liar.service.get(WITH, 250)).rejects.toThrow(/not a picture/);
    expect(existsSync(join(w.dir, `${WITH}-250.jpg`))).toBe(false);
    expect(w.db.getSong(WITH)!.cover_missing_at).toBeNull();
  });

  it('rejects a redirect to another host and a picture that is too large', async () => {
    const away = world(() => redirect('https://tracker.example/pixel.jpg'));
    await expect(away.service.get(WITH, 250)).rejects.toThrow(/not allowed/);
    expect(away.calls).toHaveLength(1);
    const big = world(() => image(Buffer.concat([JPEG, Buffer.alloc(MAX_COVER_BYTES)])));
    await expect(big.service.get(WITH, 250)).rejects.toThrow(/too large/);
  });
});

describe('covers: GET /api/cover/<id>', () => {
  let server: http.Server;
  let port = 0;
  const w = world((url) => (url.pathname.includes('/release/') ? image(JPEG) : new Response('', { status: 404 })));
  const tw = world(() => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
  let other: http.Server;
  let otherPort = 0;
  const api = (service: typeof w.service) => createApi({ catalog: {} as never, search: {} as never, pool: {} as never, covers: service });

  beforeAll(async () => {
    server = http.createServer((req, res) => void api(w.service)(req, res));
    other = http.createServer((req, res) => void api(tw.service)(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
    otherPort = (other.address() as AddressInfo).port;
  });
  afterAll(() => { server.close(); other.close(); });

  const get = (path: string, at = port) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: at, path }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject);
  });

  it('answers with the picture and lets the browser keep it for 7 days', async () => {
    const res = await get(`/api/cover/${WITH}?size=500`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('max-age=604800');
    expect(res.body.equals(JPEG)).toBe(true);
    expect((await get(`/api/cover/${WITH}`)).status).toBe(200);
  });

  it('404 without a cover, 400 for a bad id or size', async () => {
    expect((await get(`/api/cover/${NONE}`)).status).toBe(404);
    expect((await get(`/api/cover/${UNKNOWN}`)).status).toBe(404);
    const bad = await get('/api/cover/not-an-id');
    expect(bad.status).toBe(400);
    expect(JSON.parse(bad.body.toString()).error.code).toBe('bad_id');
    expect((await get(`/api/cover/${WITH}?size=1200`)).status).toBe(400);
    expect((await get(`/api/cover/${WITH}?size=abc`)).status).toBe(400);
  });

  it('503 when the archive sends something that is not a picture', async () => {
    const res = await get(`/api/cover/${WITH}`, otherPort);
    expect(res.status).toBe(503);
    expect(res.headers['content-type']).toMatch(/json/);
  });
});
