// @vitest-environment node
// The artists offered at sign-up when small genres are chosen (server/artist-list.ts).
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SMALL_LISTED } from '../server/artist-list.ts';
import type { Bootstrap } from '../server/db.ts';
import { createPoolService } from '../server/pool.ts';
import { createApi } from '../server/routes.ts';
import { createSearch } from '../server/search.ts';
import { smallGenresOf } from '../src/core/index.ts';
import type { SmallGenreId, Taste } from '../src/core/index.ts';
import { addSong, aid, setup, sid } from './server-world.ts';

const tag = (name: string, count = 5) => ({ tag: name, count });
type Tags = [string, number][];
/** One song per artist: artist number, tags of the artist, tags of the song, listens. */
async function world(rows: [number, Tags, Tags, number][]) {
  const t = setup();
  rows.forEach(([artist, own, song, listens], i) => addSong(t.world, i + 1, artist, {
    artistTags: own.map(([name, count]) => tag(name, count)), tags: song.map(([name, count]) => tag(name, count)), listens,
  }));
  const ids = rows.map((_, i) => sid(i + 1));
  await t.clock.until(t.catalog.loadSongs(ids, 'user'));
  await t.clock.until(t.catalog.loadListens(ids, 'user'));
  const search = createSearch(t.catalog);
  return { t, list: (genres: Taste['genres'], small?: SmallGenreId[], limit = 20) => search.artists(genres, limit, small).artists.map((a) => parseInt(a.id.slice(-12), 16)), search };
}

describe('the artists for small genres', () => {
  it('puts those that fit first, then the order without a small genre', async () => {
    const { list, search } = await world([
      [1, [['house', 5]], [['house', 5]], 9_000_000],
      [2, [['electronic', 5], ['downtempo', 5]], [['downtempo', 5]], 1000],
      [3, [['electronic', 9], ['downtempo', 1]], [['electronic', 9]], 8_000_000],
      [4, [['electronic', 5], ['downtempo', 4]], [['electronic', 5]], 2000],
      [5, [['jazz', 5]], [['jazz', 5]], 5_000_000],
    ]);
    expect(list({ electronic: 1 })).toEqual([1, 3, 4, 2, 5]);
    expect(list({ electronic: 1 }, ['downtempo'])).toEqual([2, 4, 1, 3, 5]);
    expect(search.artists({ electronic: 1 }, 20, ['downtempo']).fitting).toBe(2);
    expect(search.artists({ electronic: 1 }, 1, ['downtempo'])).toMatchObject({ artists: [{ id: aid(2) }], fitting: 1 });
  });

  it('puts those that fit less after those that fit clearly, and before the usual order', async () => {
    const { list } = await world([
      [1, [['electronic', 9]], [['electronic', 9]], 9_000_000],
      [2, [['electronic', 9], ['downtempo', 2]], [['electronic', 9]], 8_000_000],
      [3, [['electronic', 5], ['downtempo', 5]], [['downtempo', 5]], 1000],
    ]);
    expect(list({ electronic: 1 }, ['downtempo'])).toEqual([3, 2, 1]);
  });

  it('among artists that clearly fit, the better known go first', async () => {
    const { list } = await world([
      [1, [['downtempo', 5]], [['downtempo', 5]], 1000],
      [2, [['electronic', 5], ['downtempo', 5]], [['electronic', 5], ['downtempo', 2]], 3_000_000],
    ]);
    expect(list({ electronic: 1 }, ['downtempo'])).toEqual([2, 1]);
  });

  it('does not take the tag of one vote on one song, nor a song on which the artist is only a guest, nor its remixes', async () => {
    const { t, list, search } = await world([
      [1, [['electronic', 5]], [['downtempo', 1]], 9_000_000],
      [2, [['downtempo', 5]], [['downtempo', 5]], 1000],
      [3, [['electronic', 5]], [['electronic', 5]], 500],
    ]);
    addSong(t.world, 50, 2, { artists: [{ id: aid(2), name: 'Artist 2' }, { id: aid(3), name: 'Artist 3' }], tags: [tag('downtempo')], artistTags: [], listens: 5 });
    addSong(t.world, 51, 3, { title: 'Song (Remix)', tags: [tag('downtempo')], artistTags: [], listens: 5 });
    await t.clock.until(t.catalog.loadSongs([50, 51].map(sid), 'user'));
    expect(list({ electronic: 1 }, ['downtempo'])[0]).toBe(2);
    expect(search.artists({ electronic: 1 }, 20, ['downtempo']).fitting).toBe(1);
  });

  it('shares the places among several small genres, and with a chosen big genre that has none', async () => {
    const rows: [number, Tags, Tags, number][] = [];
    for (let i = 0; i < 4; i++) {
      rows.push([10 + i, [['bebop', 5]], [['bebop', 5]], 9000 - i], [20 + i, [['cool jazz', 5]], [['cool jazz', 5]], 90 - i], [30 + i, [['metal', 5]], [['metal', 5]], 9 - i]);
    }
    const { list } = await world(rows);
    expect(list({ jazz: 1, metal: 1 }, ['cool jazz', 'bebop'], 7)).toEqual([20, 10, 30, 21, 11, 31, 22]);
    // Liked more: two places a round, as without small genres.
    expect(list({ jazz: 1, metal: 2 }, ['bebop'], 6)).toEqual([10, 30, 31, 11, 32, 33]);
    // An artist of both stands in the list once.
    const all = list({ jazz: 2, metal: 1 }, ['cool jazz', 'bebop'], 120);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(12);
  });

  it('leaves room for the usual order, also when very many fit', async () => {
    const { search } = await world([
      ...Array.from({ length: SMALL_LISTED + 10 }, (_, i): [number, Tags, Tags, number] => [i + 1, [['bebop', 5]], [['bebop', 5]], 10]),
      [500, [['jazz', 5]], [['jazz', 5]], 9_000_000],
    ]);
    const found = search.artists({ jazz: 2 }, 120, ['bebop']);
    expect(found.fitting).toBe(SMALL_LISTED);
    expect(found.artists[SMALL_LISTED]!.id).toBe(aid(500));
    expect(found.artists).toHaveLength(SMALL_LISTED + 11);
  });

  it('sees songs that were stored later', async () => {
    const { t, list } = await world([[1, [['electronic', 5]], [['electronic', 5]], 10]]);
    expect(list({ electronic: 1 }, ['downtempo'])).toEqual([1]);
    addSong(t.world, 9, 9, { artistTags: [tag('electronic'), tag('downtempo')], tags: [tag('downtempo')], listens: 1 });
    await t.clock.until(t.catalog.loadSongs([sid(9)], 'user'));
    await t.clock.advance(60_000);
    expect(list({ electronic: 1 }, ['downtempo'])).toEqual([9, 1]);
  });

  it('is the same list as before without a small genre', async () => {
    const { search } = await world([
      [1, [['downtempo', 5]], [['downtempo', 5]], 10], [2, [['electronic', 5]], [['electronic', 5]], 900], [3, [['jazz', 5]], [['jazz', 5]], 500],
    ]);
    for (const genres of [{}, { electronic: 1 }, { jazz: 2 }, { electronic: 1, jazz: 2 }] as Taste['genres'][]) {
      const now = search.artists(genres, 120);
      expect(search.artists(genres, 120, [])).toEqual(now);
      expect(Object.keys(now)).toEqual(['artists']);
    }
    expect(search.artists({ electronic: 1 }, 2).artists.map((a) => a.id)).toEqual([aid(2), aid(3)]);
  });
});

describe('with the shipped songs', () => {
  const bootstrap = JSON.parse(readFileSync(new URL('../server/data/bootstrap.json', import.meta.url), 'utf8')) as Bootstrap;
  const t = setup({ bootstrap });
  const search = createSearch(t.catalog);
  const tagsOf = new Map<string, Set<string>>();
  for (const song of bootstrap.songs) for (const { id } of song.artists) {
    const own = tagsOf.get(id) ?? tagsOf.set(id, new Set()).get(id)!;
    for (const { tag: name } of [...song.tags.recording, ...song.tags.artist]) own.add(name);
  }
  it('every small genre begins with several artists that carry its tag', () => {
    for (const genre of ['electronic', 'blues', 'jazz', 'rnb', 'jpop', 'country', 'metal'] as const) {
      for (const small of smallGenresOf(genre)) {
        const { artists, fitting } = search.artists({ [genre]: 1 }, 120, [small]);
        expect(fitting, small).toBeGreaterThanOrEqual(5);
        for (const artist of artists.slice(0, fitting)) expect(tagsOf.get(artist.id)!.has(small), `${small}: ${artist.name}`).toBe(true);
        expect(new Set(artists.map((a) => a.id)).size).toBe(120);
      }
    }
  });
});

describe('GET /api/artists with small genres', () => {
  const t = setup();
  let server: http.Server;
  const get = async (query: string) => {
    const { port } = server.address() as AddressInfo;
    return new Promise<{ status: number; json: any }>((resolve, reject) => http.get({ port, host: '127.0.0.1', path: `/api/artists?${query}` }, (res) => {
      let text = '';
      res.on('data', (part) => { text += part; }).on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
    }).on('error', reject));
  };
  beforeAll(async () => {
    addSong(t.world, 1, 1, { artistTags: [tag('r&b')], tags: [tag('r&b')], listens: 9000 });
    addSong(t.world, 2, 2, { artistTags: [tag('r&b'), tag('contemporary r&b')], tags: [tag('contemporary r&b')], listens: 5 });
    await t.clock.until(t.catalog.loadSongs([1, 2].map(sid), 'user'));
    await t.clock.until(t.catalog.loadListens([1, 2].map(sid), 'user'));
    const api = createApi({ catalog: t.catalog, search: createSearch(t.catalog), pool: createPoolService(t.catalog) });
    server = http.createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  });
  afterAll(() => new Promise<void>((resolve) => { server.close(() => resolve()); }));

  it('reads them, and refuses unknown ones like unknown genres', async () => {
    const ids = async (query: string) => (await get(query)).json.artists.map((a: { id: string }) => a.id);
    expect(await ids('genres=rnb:1')).toEqual([aid(1), aid(2)]);
    expect(await ids(`genres=rnb:1&small=${encodeURIComponent('contemporary r&b,soul')}`)).toEqual([aid(2), aid(1)]);
    const plain = await get('genres=rnb:1');
    expect(plain.json).toEqual({ artists: expect.any(Array) });
    // Empty, or below a genre that is not chosen: as if it was not there.
    expect(await get('genres=rnb:1&small=')).toEqual(plain);
    expect(await get('genres=rnb:1&small=bebop')).toEqual(plain);
    for (const small of ['x', 'soul,', 'soul:1', 'Soul', 'rnb', '__proto__', '%00']) {
      const reply = await get(`genres=rnb:1&small=${small}`);
      expect([reply.status, reply.json.error?.code], small).toEqual([400, 'bad_genre']);
    }
  });
});
