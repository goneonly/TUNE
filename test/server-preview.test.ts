// @vitest-environment node
import './server-setup.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb } from '../server/db.ts';
import {
  appleUrl, artistMatches, bestMatch, createPreviewService, PREVIEW_COUNTRIES, PREVIEW_TTL, storeUrl, titleScore, tracksOf,
} from '../server/preview.ts';
import type { ItunesTrack } from '../server/preview.ts';
import { createApi } from '../server/routes.ts';
import { createUpstream } from '../server/upstream.ts';
import { createClock, createFakeFetch, gapsOf, jsonReply, statusReply } from './server-helpers.ts';
import type { Handler } from './server-helpers.ts';

// Real answers of the iTunes Search API, recorded once (2026-12-26).
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/itunes/${name}.json`, import.meta.url), 'utf8')) as unknown;
const SUPERNOVA_KR = fixture('supernova-kr'); // empty: the KR store does not find "aespa Supernova"
const SUPERNOVA_US = fixture('supernova-us');
const BOHEMIAN_US = fixture('bohemian-us');

const SUPERNOVA = '11111111-1111-4111-8111-111111111111';
const BOHEMIAN = '22222222-2222-4222-8222-222222222222';
const NOTHING = '33333333-3333-4333-8333-333333333333';
const UNKNOWN = '44444444-4444-4444-8444-444444444444';

const track = (artistName: string, trackName: string, previewUrl = 'https://audio-ssl.itunes.apple.com/a.m4a'): ItunesTrack =>
  ({ artistName, trackName, previewUrl, trackViewUrl: 'https://music.apple.com/x' });

function world(handler: Handler, countries: readonly string[] = ['KR', 'US']) {
  const clock = createClock();
  const net = createFakeFetch(clock, handler);
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep });
  const db = openDb();
  db.addNamedSongs([
    { id: SUPERNOVA, title: 'Supernova', artist: 'aespa', artists: [{ id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'aespa' }] },
    { id: BOHEMIAN, title: 'Bohemian Rhapsody', artist: 'Queen' },
    { id: NOTHING, title: 'Nothing Song', artist: 'Nobody' },
  ]);
  const service = createPreviewService({ db, upstream, now: clock.now, countries });
  return { clock, net, upstream, db, service };
}

const itunes: Handler = (call) => {
  const url = new URL(call.url);
  const term = url.searchParams.get('term');
  const country = url.searchParams.get('country');
  if (term === 'aespa Supernova') return jsonReply(country === 'KR' ? SUPERNOVA_KR : SUPERNOVA_US, 200, { 'Content-Type': 'text/javascript; charset=utf-8' });
  if (term === 'Queen Bohemian Rhapsody') return jsonReply(BOHEMIAN_US, 200, { 'Content-Type': 'text/javascript; charset=utf-8' });
  return jsonReply({ resultCount: 0, results: [] }, 200, { 'Content-Type': 'text/javascript; charset=utf-8' });
};

describe('preview: matching', () => {
  it('reads the tracks of a real answer', () => {
    expect(tracksOf(BOHEMIAN_US)).toHaveLength(10);
    expect(tracksOf({ nope: 1 })).toEqual([]);
    expect(tracksOf({ results: [{ artistName: 1 }, null, { artistName: 'a', trackName: 'b' }] })).toHaveLength(1);
  });

  it('finds the original Supernova among the remixes of the real US answer', () => {
    const best = bestMatch(tracksOf(SUPERNOVA_US), 'Supernova', 'aespa');
    expect(best?.trackName).toBe('Supernova');
    expect(best?.previewUrl).toMatch(/^https:\/\/audio-ssl\.itunes\.apple\.com\//);
  });

  it('skips the live and a cappella versions of Bohemian Rhapsody', () => {
    const tracks = tracksOf(BOHEMIAN_US);
    expect(bestMatch(tracks, 'Bohemian Rhapsody', 'Queen')?.trackName).toBe('Bohemian Rhapsody');
    const variants = tracks.filter((t) => t.trackName !== 'Bohemian Rhapsody');
    expect(variants.length).toBeGreaterThan(0);
    expect(bestMatch(variants, 'Bohemian Rhapsody', 'Queen')).toBeNull();
  });

  it('allows a suffix like (feat. …) or - Remastered, but no variant the title does not have', () => {
    expect(titleScore('Love wins all', 'Love wins all')).toBe(2);
    expect(titleScore('Shape of You (feat. Someone)', 'Shape of You')).toBe(1);
    expect(titleScore('Karma Police - Remastered 2009', 'Karma Police')).toBe(1);
    for (const variant of ['Hype Boy (Live)', 'Hype Boy (Remix)', 'Hype Boy (Karaoke Version)', 'Hype Boy (Instrumental)',
      'Hype Boy (Cover)', 'Hype Boy (Acoustic)', 'Hype Boy - Sped Up']) {
      expect(titleScore(variant, 'Hype Boy'), variant).toBe(0);
    }
    expect(titleScore('Hype Boy (Live)', 'Hype Boy (Live)')).toBe(2);
    expect(titleScore('Hype Girl', 'Hype Boy')).toBe(0);
    // "live" inside a word is not a variant
    expect(titleScore('Olive Tree', 'Olive Tree')).toBe(2);
  });

  it('needs the first artist, under any of its names', () => {
    expect(artistMatches('aespa', 'aespa')).toBe(true);
    expect(artistMatches('에스파', 'aespa')).toBe(true);
    expect(artistMatches('aespa', '에스파')).toBe(true);
    expect(artistMatches('IU & SUGA', 'IU')).toBe(true);
    expect(artistMatches('Ed Sheeran, Khalid', 'Ed Sheeran')).toBe(true);
    expect(artistMatches('Queen Tribute Band', 'Queen')).toBe(false);
    expect(bestMatch([track('Karaoke Stars', 'Supernova')], 'Supernova', 'aespa')).toBeNull();
  });

  it('only takes https addresses on Apple servers', () => {
    expect(appleUrl('https://audio-ssl.itunes.apple.com/x.m4a')).toBe('https://audio-ssl.itunes.apple.com/x.m4a');
    expect(appleUrl('https://is1-ssl.mzstatic.com/x.m4a')).toBe('https://is1-ssl.mzstatic.com/x.m4a');
    expect(appleUrl('http://audio-ssl.itunes.apple.com/x.m4a')).toBeNull();
    expect(appleUrl('https://apple.com.evil.example/x.m4a')).toBeNull();
    expect(appleUrl('https://evilapple.com/x.m4a')).toBeNull();
    expect(appleUrl('https://user@audio-ssl.itunes.apple.com/x')).toBeNull();
    expect(appleUrl('javascript:alert(1)')).toBeNull();
    expect(appleUrl(undefined)).toBeNull();
    expect(bestMatch([track('aespa', 'Supernova', 'https://cdn.example/x.m4a')], 'Supernova', 'aespa')).toBeNull();
  });
});

describe('preview: the page in the store', () => {
  it('opens the iTunes Store, at Apple only', () => {
    expect(storeUrl('https://music.apple.com/us/album/a/1?i=2&uo=4')).toBe('https://music.apple.com/us/album/a/1?i=2&uo=4&app=itunes');
    for (const none of ['https://music.example/1', 'javascript:alert(1)', '', null, undefined]) expect(storeUrl(none)).toBeNull();
  });

  it('a track without a page there is no match: its preview could not be shown with the way to the store', () => {
    const wanted = track('aespa', 'Supernova', 'https://audio-ssl.itunes.apple.com/x.m4a');
    expect(bestMatch([{ ...wanted, trackViewUrl: undefined }], 'Supernova', 'aespa')).toBeNull();
    expect(bestMatch([{ ...wanted, trackViewUrl: 'https://music.apple.com/us/album/a/1?i=2' }], 'Supernova', 'aespa')).not.toBeNull();
  });
});

describe('preview: service', () => {
  it('asks KR first, then US, sends only the title and artist, and keeps the answer', async () => {
    const t = world(itunes);
    const answer = await t.clock.until(t.service.lookup(SUPERNOVA));
    expect(answer?.previewUrl).toMatch(/^https:\/\/audio-ssl\.itunes\.apple\.com\//);
    expect(answer?.trackUrl).toMatch(/^https:\/\/music\.apple\.com\//);
    expect(t.net.calls.map((c) => new URL(c.url).searchParams.get('country'))).toEqual(['KR', 'US']);
    for (const call of t.net.calls) {
      const url = new URL(call.url);
      expect(url.origin + url.pathname).toBe('https://itunes.apple.com/search');
      expect(Object.fromEntries(url.searchParams)).toEqual({ term: 'aespa Supernova', media: 'music', entity: 'song', limit: '10', country: expect.any(String) });
      expect(call.method).toBe('GET');
    }
    // From the store now
    expect(await t.service.lookup(SUPERNOVA)).toEqual(answer);
    expect(t.net.calls).toHaveLength(2);
  });

  it('asks only the US store by default: the KR store has no music in the Search API', async () => {
    expect(PREVIEW_COUNTRIES).toEqual(['US']);
    const t = world(itunes, PREVIEW_COUNTRIES);
    expect((await t.clock.until(t.service.lookup(SUPERNOVA)))?.previewUrl).toBeTruthy();
    expect(t.net.calls.map((c) => new URL(c.url).searchParams.get('country'))).toEqual(['US']);
  });

  it('stops at the first store that has a good match', async () => {
    const t = world((call) => jsonReply(BOHEMIAN_US));
    expect((await t.clock.until(t.service.lookup(BOHEMIAN)))?.previewUrl).toBeTruthy();
    expect(t.net.calls).toHaveLength(1);
  });

  it('keeps "no preview" for 7 days and a preview for 30 days', async () => {
    const t = world(itunes);
    expect(await t.clock.until(t.service.lookup(NOTHING))).toEqual({ previewUrl: null, trackUrl: null });
    expect(t.net.calls).toHaveLength(2);
    await t.clock.until(t.service.lookup(NOTHING));
    expect(t.net.calls).toHaveLength(2);
    await t.clock.advance(PREVIEW_TTL.none + 1);
    await t.clock.until(t.service.lookup(NOTHING));
    expect(t.net.calls).toHaveLength(4);

    await t.clock.until(t.service.lookup(BOHEMIAN));
    const after = t.net.calls.length;
    await t.clock.advance(PREVIEW_TTL.none + 1);
    await t.clock.until(t.service.lookup(BOHEMIAN));
    expect(t.net.calls).toHaveLength(after);
    await t.clock.advance(PREVIEW_TTL.found);
    await t.clock.until(t.service.lookup(BOHEMIAN));
    expect(t.net.calls.length).toBeGreaterThan(after);
  });

  it('answers null for a song it does not know, without asking anyone', async () => {
    const t = world(itunes);
    expect(await t.service.lookup(UNKNOWN)).toBeNull();
    expect(t.net.calls).toHaveLength(0);
  });

  it('keeps nothing when iTunes fails, so the next press asks again', async () => {
    let down = true;
    const t = world((call, i) => (down ? statusReply(400) : itunes(call, i)));
    await expect(t.clock.until(t.service.lookup(BOHEMIAN))).rejects.toThrow();
    down = false;
    expect((await t.clock.until(t.service.lookup(BOHEMIAN)))?.previewUrl).toBeTruthy();
  });

  it('starts calls to itunes.apple.com at least 3.1 s apart', async () => {
    const t = world(itunes);
    await t.clock.until(Promise.all([t.service.lookup(SUPERNOVA), t.service.lookup(NOTHING), t.service.lookup(BOHEMIAN)]));
    const gaps = gapsOf(t.net.calls, 'itunes.apple.com');
    expect(gaps.length).toBeGreaterThanOrEqual(3);
    expect(gaps.every((gap) => gap >= 3100)).toBe(true);
  });

  it('shares one lookup between two presses of the same song', async () => {
    const t = world(itunes);
    const [a, b] = await t.clock.until(Promise.all([t.service.lookup(BOHEMIAN), t.service.lookup(BOHEMIAN)]));
    expect(a).toEqual(b);
    expect(t.net.calls).toHaveLength(1);
  });
});

describe('preview: route', () => {
  let server: http.Server;
  let port = 0;
  const t = world(itunes);
  const get = (path: string, method = 'GET') => new Promise<{ status: number; json: any }>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        let json: unknown = null;
        try { json = JSON.parse(text); } catch { /* empty */ }
        resolve({ status: res.statusCode!, json });
      });
    });
    req.on('error', reject);
    req.end();
  });

  beforeAll(async () => {
    // The service answers from the store here, so the fake clock never has to move.
    await t.clock.until(t.service.lookup(BOHEMIAN));
    const api = createApi({ catalog: {} as never, search: {} as never, pool: {} as never, preview: t.service });
    server = http.createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('answers the preview of a known song', async () => {
    const reply = await get(`/api/preview/${BOHEMIAN}`);
    expect(reply.status).toBe(200);
    expect(Object.keys(reply.json).sort()).toEqual(['previewUrl', 'trackUrl']);
    expect(reply.json.previewUrl).toMatch(/^https:\/\//);
  });

  it('refuses a bad id, an unknown song and other methods', async () => {
    expect((await get('/api/preview/not-an-id')).json.error.code).toBe('bad_id');
    expect((await get('/api/preview/not-an-id')).status).toBe(400);
    expect((await get('/api/preview/ABCDEF12-3333-4333-8333-333333333333')).status).toBe(400);
    expect((await get(`/api/preview/${BOHEMIAN}%27`)).status).toBe(400);
    const unknown = await get(`/api/preview/${UNKNOWN}`);
    expect(unknown.status).toBe(404);
    expect(unknown.json.error.code).toBe('unknown_song');
    expect((await get(`/api/preview/${BOHEMIAN}`, 'POST')).status).toBe(405);
    expect((await get(`/api/preview/${BOHEMIAN}/x`)).status).toBe(404);
    expect((await get('/api/preview/')).status).toBe(404);
  });
});
