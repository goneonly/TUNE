// @vitest-environment node
/**
 * An artist is searched by name: the best known songs first. The filters of ⑦ leave out every recording that is also on a compilation (the hits
 * are on "best of" albums) and those without an official release, and it gives 100 recordings at once, in another order each time.
 */
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { createCatalog } from '../server/catalog.ts';
import { ARTIST_PAGE, TTL } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { createSearch, HITS_WAIT_MS } from '../server/search.ts';
import { ONE_LETTER } from '../server/search-intent.ts';
import { createUpstream } from '../server/upstream.ts';
import { createClock, createFakeFetch, jsonReply, statusReply } from './server-helpers.ts';
import { addSong, aid, createWorld, handlerOf, sid } from './server-world.ts';

/** Which question about the recordings of an artist this is: 'best' (on compilations), 'filtered' (topSongs), 'all', or the first digits of the ids. */
const kindOf = (url: string) => {
  const query = new URL(url).searchParams.get('query')!;
  return query.includes('NOT secondarytype') ? 'filtered' : query.includes('secondarytype:compilation') ? 'best'
    : [...query.matchAll(/([0-9a-f])\*/g)].map((x) => x[1]).join('') || 'all';
};
/** Ids that begin with every digit, as real ones do. */
const rid = (n: number) => (n % 16).toString(16) + sid(n).slice(1);

/** A world whose recordings of an artist come 100 at most, as those of MusicBrainz do: with their number, and in another order each time. */
function paged() {
  const world = createWorld();
  const clock = createClock();
  const answer = handlerOf(world);
  /** Questions that answer 503. */
  const broken = new Set<string>();
  /** The recordings that are on a compilation. */
  const best = new Set<string>();
  let turn = 0;
  const net = createFakeFetch(clock, async (call) => {
    if (!call.url.includes('/recording?')) return answer(call);
    const kind = kindOf(call.url);
    if (broken.has(kind)) return statusReply(503);
    const reply = answer(call);
    if (reply === 'hang' || !reply.ok) return reply;
    const recordings = (await reply.json() as { recordings: { id: string }[] }).recordings
      .filter(({ id }) => kind === 'all' || (kind === 'best' ? best.has(id) : kind === 'filtered' ? !best.has(id) : kind.includes(id[0]!)));
    const from = (turn++ * 37) % Math.max(1, recordings.length);
    return jsonReply({ count: recordings.length, recordings: [...recordings.slice(from), ...recordings.slice(0, from)].slice(0, ARTIST_PAGE) });
  });
  const upstream = createUpstream({ fetch: net.fetch, now: clock.now, sleep: clock.sleep });
  const db = openDb();
  const catalog = createCatalog({ db, upstream, now: clock.now });
  const asked = () => net.calls.filter((c) => c.url.includes('/recording?')).map((c) => kindOf(c.url));
  /** An artist with `count` recordings, little known but for those named: position -> [title, listens, on no compilation]. */
  function artist(id: string, name: string, count: number, famous: Record<number, [string, number, boolean?]>, from = 1) {
    world.artistNames.set(id, name);
    const ids = Array.from({ length: count }, (_, i) => {
      const [title, listens] = famous[i] ?? [`Deep Cut ${i}`, 100 + (i % 50)];
      const song = Object.assign(addSong(world, from + i, 1, { title, listens }), { id: rid(from + i), artist: name, artists: [{ id, name }] });
      world.songs.delete(sid(from + i));
      world.songs.set(song.id, song);
      if (famous[i] && !famous[i][2]) best.add(song.id);
      return song.id;
    });
    world.artistSongs.set(id, ids);
  }
  return { world, clock, db, catalog, search: createSearch(catalog), artist, asked, broken, calls: net.calls };
}
type Paged = ReturnType<typeof paged>;

/** What the window does with a query: the services are asked for the songs and for the artists. */
const ask = (t: Paged, q: string) => t.clock.until(Promise.all([t.search.search(q, 'songs'), t.search.search(q, 'artists')]));
const titles = async (t: Paged, q: string, n: number) => (await t.clock.until(t.search.search(q, 'local'))).songs.slice(0, n).map((s) => s.title);

/** As it is: the hits are on a "best of" album, Breakdown is not, and Fly has no official release. */
const EPIK: Record<number, [string, number, boolean?]> = {
  3: ['Breakdown', 32_919, true], 20: ['Fan', 97_176], 150: ['Fly', 52_100, true], 230: ['Love Love Love', 53_609], 240: ['One', 34_400],
};
const EPIK_FIRST = ['Fan', 'Love Love Love', 'Fly', 'One', 'Breakdown'];
/** 250 recordings: four parts. */
const EPIK_ASKED = ['best', 'all', '0123', '4567', '89ab', 'cdef'];

describe('the best known songs of a searched artist', () => {
  it('come first, by the Korean name and in Latin letters', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    await ask(t, '에픽하이');
    await t.clock.advance(20_000);
    for (const q of ['에픽하이', '에픽 하이', 'epik high', 'Epik High']) expect(await titles(t, q, 5)).toEqual(EPIK_FIRST);
    expect(t.asked()).toEqual(EPIK_ASKED);
  });

  it('come first in the first answer of the services already, when the artist is stored', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    await t.clock.until(t.catalog.topSongs(aid(1), 10, 'user')); // a store from before: the filtered songs, marked as fresh
    expect(await titles(t, '에픽하이', 1)).toEqual(['Breakdown']);
    const [songs] = await ask(t, '에픽하이');
    expect(songs.songs.slice(0, 4).map((s) => s.title)).toEqual(['Fan', 'Love Love Love', 'One', 'Breakdown']);
  });

  it('also those of an artist known by one letter, and of one that only the service knew', async () => {
    const t = paged();
    t.artist(ONE_LETTER.get('비')!.id, 'RAIN', 130, { 120: ['깡', 9000] });
    t.artist(aid(2), '박효신', 130, { 110: ['야생화', 8000, true] }, 1000);
    for (const [q, title] of [['비', '깡'], ['박효신', '야생화']] as const) {
      await ask(t, q);
      await t.clock.advance(20_000);
      expect(await titles(t, q, 1)).toEqual([title]);
    }
  });

  it('are shown when the artist is pressed, from the second time on', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    await t.clock.until(t.search.artistSongs(aid(1)));
    await t.clock.advance(20_000);
    expect((await t.clock.until(t.search.artistSongs(aid(1)))).slice(0, 5).map((s) => s.title)).toEqual(EPIK_FIRST);
  });
});

describe('songs that a few fans play all the time', () => {
  /** BTS as it is: 2.0 has more listens than Dynamite, and a third of its listeners. */
  const songs = [['2.0', 3_290_554, 2727], ['Dynamite', 2_063_235, 7660], ['Butter', 1_678_546, 5611]] as const;
  function bts() {
    const t = paged();
    t.artist(aid(1), 'BTS', 3, Object.fromEntries(songs.map(([title, listens], i) => [i, [title, listens, true]])));
    for (const song of t.world.songs.values()) song.listeners = songs.find(([title]) => title === song.title)?.[2];
    return t;
  }

  it('stand behind those that more people know, in the search and among the songs of the artist', async () => {
    const t = bts();
    await ask(t, 'bts');
    await t.clock.advance(20_000);
    expect(await titles(t, 'bts', 3)).toEqual(['Dynamite', 'Butter', '2.0']);
    expect((await t.clock.until(t.search.artistSongs(aid(1)))).map((s) => s.title)).toEqual(['Dynamite', 'Butter', '2.0']);
  });

  it('are ordered by listens while the listeners are not known; a store from before learns them with the next search', async () => {
    const t = bts();
    await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'));
    t.db.sqlite.exec('UPDATE songs SET listeners = NULL');
    expect(await titles(t, 'bts', 3)).toEqual(['2.0', 'Dynamite', 'Butter']);
    const [found] = await ask(t, 'bts');
    expect(found.songs.map((s) => s.title)).toEqual(['Dynamite', 'Butter', '2.0']);
  });

  it('also with a song in between that was only just found and has no numbers yet', async () => {
    const t = bts();
    await ask(t, 'bts');
    await t.clock.advance(20_000);
    t.db.addNamedSongs([{ id: sid(900), title: 'Just Found', artist: 'BTS', artists: [{ id: aid(1), name: 'BTS' }] }]);
    expect(await titles(t, 'bts', 4)).toEqual(['Dynamite', 'Butter', '2.0', 'Just Found']);
  });

  it('keep their place in what the recommendations start from', async () => {
    const t = bts();
    const ids = await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'));
    expect(ids.map((id) => t.db.getSongs([id]).get(id)!.title)).toEqual(['2.0', 'Dynamite', 'Butter']);
  });
});

describe('the time for them', () => {
  it('what is stored is answered without any request', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    await t.clock.until(t.catalog.topSongs(aid(1), 10, 'user'));
    const before = t.calls.length;
    const at = t.clock.now();
    await t.search.search('에픽하이', 'local'); // no clock is moved here
    expect([t.calls.length, t.clock.now()]).toEqual([before, at]);
  });

  it('the songs wait for one request at most, not longer than HITS_WAIT_MS, and the artists for none', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    await t.clock.until(t.catalog.topSongs(aid(1), 10, 'user'));
    await t.clock.advance(5000);
    t.world.stall.push('/recording?');
    // The clock of the services stands still: the request for the best known songs never gets its turn.
    const at = performance.now();
    let artists = 0;
    const [songs] = await Promise.all([
      t.search.search('에픽하이', 'songs'), t.search.search('에픽하이', 'artists').then(() => { artists = performance.now() - at; }),
    ]);
    expect(artists).toBeLessThan(500);
    expect(songs.songs[0]!.title).toBe('Breakdown');
    expect(performance.now() - at).toBeLessThan(HITS_WAIT_MS + 500);
  });
});

describe('the requests for them', () => {
  it('are made once, until the songs are old', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    for (let i = 0; i < 3; i++) await ask(t, '에픽하이');
    await t.clock.advance(20_000);
    await ask(t, 'epik high');
    await t.clock.advance(20_000);
    expect(t.asked()).toEqual(EPIK_ASKED);
    await t.clock.advance(TTL.top + 1);
    await ask(t, '에픽하이');
    await t.clock.advance(20_000);
    expect(t.asked()).toEqual([...EPIK_ASKED, ...EPIK_ASKED]);
  });

  it('are two for an artist with 100 recordings or fewer, and never more than 18', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 100, {});
    t.artist(aid(2), 'Beenzino', 3000, {}, 1000);
    await ask(t, '에픽하이');
    await t.clock.advance(60_000);
    expect(t.asked()).toEqual(['best', 'all']);
    await ask(t, '빈지노');
    await t.clock.advance(60_000);
    expect(t.asked().slice(2)).toEqual(['best', 'all', ...'0123456789abcdef']);
  });

  it('go on where they failed, and what came before the failure is used', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    t.broken.add('4567');
    await ask(t, '에픽하이');
    await t.clock.advance(120_000);
    expect(await titles(t, '에픽하이', 2)).toEqual(['Fan', 'Love Love Love']);
    t.broken.clear();
    const before = t.asked().length;
    await ask(t, '에픽하이');
    await t.clock.advance(20_000);
    expect(t.asked().slice(before)).toEqual(['4567', '89ab', 'cdef']);
    expect(await titles(t, '에픽하이', 5)).toEqual(EPIK_FIRST);
  });

  it('are not made for a part of a name, nor for a title with its artist', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    await t.clock.until(t.catalog.topSongs(aid(1), 10, 'user'));
    for (const q of ['에픽', 'epik hi', '에픽하이 breakdown']) {
      await ask(t, q);
      await t.clock.advance(20_000);
    }
    expect(t.asked()).toEqual(['filtered']);
  });

  it('come again after songs of the artist were removed from the store', async () => {
    const t = paged();
    t.artist(aid(1), 'Epik High', 250, EPIK);
    await ask(t, '에픽하이');
    await t.clock.advance(20_000);
    t.db.flushTouches(t.clock.now());
    t.db.evictSongs(60, t.clock.now() + 1, new Set());
    await ask(t, '에픽하이');
    await t.clock.advance(20_000);
    expect(t.asked()).toEqual([...EPIK_ASKED, ...EPIK_ASKED]);
    expect(await titles(t, '에픽하이', 5)).toEqual(EPIK_FIRST);
  });
});
