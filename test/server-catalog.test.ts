// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { TTL } from '../server/config.ts';
import { addSong, aid, setup, sid } from './server-world.ts';

const DAY = 86_400_000;

describe('catalog: similar', () => {
  it('fetches a missing list once, stores it, and never asks again while it is fresh', async () => {
    const t = setup();
    addSong(t.world, 1, 1); addSong(t.world, 2, 2);
    t.world.similar.set(sid(1), [{ id: sid(2), score: 40 }]);
    expect(await t.clock.until(t.catalog.similar(sid(1), 'user'))).toEqual([{ id: sid(2), score: 40 }]);
    expect(await t.clock.until(t.catalog.similar(sid(1), 'user'))).toEqual([{ id: sid(2), score: 40 }]);
    expect(t.callsTo('similar-recordings')).toHaveLength(1);
    expect(t.catalog.cachedSimilar(sid(1))).toEqual([{ id: sid(2), score: 40 }]);
    expect(t.catalog.cachedSimilar(sid(9))).toBeNull();
    expect(t.db.getSong(sid(2))?.title).toBe('Song 2'); // the song of the list can now be searched
  });

  it('asks again after 30 days (7 days for an empty list), and uses the old list when that fails', async () => {
    const t = setup();
    addSong(t.world, 1, 1); addSong(t.world, 2, 2);
    t.world.similar.set(sid(1), [{ id: sid(2), score: 40 }]);
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    await t.clock.until(t.catalog.similar(sid(3), 'user')); // empty
    await t.clock.advance(8 * DAY);
    await t.clock.until(t.catalog.similar(sid(1), 'user'));
    expect(t.callsTo('similar-recordings')).toHaveLength(2); // sid(1) still fresh
    await t.clock.until(t.catalog.similar(sid(3), 'user'));
    expect(t.callsTo('similar-recordings')).toHaveLength(3);

    await t.clock.advance(TTL.similar + DAY);
    t.world.down = true;
    expect(await t.clock.until(t.catalog.similar(sid(1), 'user'))).toEqual([{ id: sid(2), score: 40 }]);
    await expect(t.clock.until(t.catalog.similar(sid(7), 'user'))).rejects.toMatchObject({ kind: 'busy' });
  });
});

describe('catalog: loadSongs', () => {
  it('asks only for songs it does not have, 100 at a time, and keeps what it learns', async () => {
    const t = setup();
    for (let n = 1; n <= 250; n++) addSong(t.world, n, 1 + (n % 7), { date: '2020-05-05', area: n === 1 ? 'South Korea' : 'Japan' });
    const ids = Array.from({ length: 250 }, (_, i) => sid(i + 1));
    await t.clock.until(t.catalog.loadSongs(ids, 'user'));
    const calls = t.callsTo('metadata/recording');
    expect(calls.map((c) => (c.body as { recording_mbids: string[] }).recording_mbids.length)).toEqual([100, 100, 50]);
    expect(t.db.getSong(sid(1))).toMatchObject({ title: 'Song 1', region: 'KR', release_date: '2020-05-05' });
    expect(t.db.getSong(sid(2))?.region).toBe('OTHER');
    expect(t.db.songArtists([sid(2)]).get(sid(2))).toEqual([{ id: aid(3), name: 'Artist 3' }]);
    expect(JSON.parse(t.db.getArtists([aid(3)]).get(aid(3))!.genres!)).toEqual(['pop']);
    await t.clock.until(t.catalog.loadSongs(ids, 'user'));
    expect(t.callsTo('metadata/recording')).toHaveLength(3);
  });

  it('remembers ids the service does not know for 7 days', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { known: false }); addSong(t.world, 2, 1);
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2), sid(99)], 'user'));
    expect(t.db.getSong(sid(1))?.meta_missing).toBe(1);
    expect(t.db.getSong(sid(99))?.meta_missing).toBe(1);
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2), sid(99)], 'user'));
    expect(t.callsTo('metadata/recording')).toHaveLength(1);
    await t.clock.advance(7 * DAY + 1000);
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2)], 'user'));
    expect(t.callsTo('metadata/recording')).toHaveLength(2);
    expect((t.callsTo('metadata/recording')[1]!.body as { recording_mbids: string[] }).recording_mbids).toEqual([sid(1)]);
  });

  it('is fine with old information when the service fails, and throws when it has nothing', async () => {
    const t = setup();
    addSong(t.world, 1, 1); addSong(t.world, 2, 1);
    await t.clock.until(t.catalog.loadSongs([sid(1)], 'user'));
    await t.clock.advance(TTL.song + DAY);
    t.world.down = true;
    await t.clock.until(t.catalog.loadSongs([sid(1)], 'user'));
    await expect(t.clock.until(t.catalog.loadSongs([sid(1), sid(2)], 'user'))).rejects.toMatchObject({ kind: 'busy' });
  });
});

describe('catalog: loadListens', () => {
  it('asks 1000 at a time, only for songs without a count, and never with an empty list', async () => {
    const t = setup();
    for (let n = 1; n <= 2500; n++) addSong(t.world, n, 1, { listens: n });
    t.db.addNamedSongs(Array.from({ length: 2500 }, (_, i) => ({ id: sid(i + 1), title: `S${i}`, artist: 'A' })));
    const ids = Array.from({ length: 2500 }, (_, i) => sid(i + 1));
    await t.clock.until(t.catalog.loadListens([], 'user'));
    expect(t.callsTo('popularity')).toHaveLength(0);
    await t.clock.until(t.catalog.loadListens(ids, 'user'));
    expect(t.callsTo('popularity').map((c) => (c.body as { recording_mbids: string[] }).recording_mbids.length)).toEqual([1000, 1000, 500]);
    expect(t.db.getSong(sid(5))?.listens).toBe(5);
    await t.clock.until(t.catalog.loadListens(ids, 'user'));
    expect(t.callsTo('popularity')).toHaveLength(3);
    await t.clock.advance(TTL.listens + DAY);
    await t.clock.until(t.catalog.loadListens([sid(1)], 'user'));
    expect(t.callsTo('popularity')).toHaveLength(4);
  });

  it('stores "no count" as known, so that it is not asked again', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { listens: null });
    t.db.addNamedSongs([{ id: sid(1), title: 'x', artist: 'y' }]);
    await t.clock.until(t.catalog.loadListens([sid(1)], 'user'));
    await t.clock.until(t.catalog.loadListens([sid(1)], 'user'));
    expect(t.callsTo('popularity')).toHaveLength(1);
    expect(t.db.getSong(sid(1))).toMatchObject({ listens: null });
  });
});

describe('catalog: topSongs', () => {
  it('lists the most listened songs, one per title, and stores the songs with their artists', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { title: 'Hit', listens: 500 });
    addSong(t.world, 2, 1, { title: 'Hit (Live ver.)', listens: 900 });
    addSong(t.world, 3, 1, { title: 'Hit', listens: 100 });
    addSong(t.world, 4, 1, { title: 'Deep cut', listens: 50 });
    addSong(t.world, 5, 1, { title: 'Other', listens: 700 });
    t.world.artistSongs.set(aid(1), [sid(1), sid(2), sid(3), sid(4), sid(5)]);
    const top = await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'));
    expect(top).toEqual([sid(2), sid(5), sid(4)]);
    expect(t.db.songArtists([sid(5)]).get(sid(5))).toEqual([{ id: aid(1), name: 'Artist 1' }]);
    // stored and fresh: nothing more is fetched
    const before = t.calls.length;
    expect(await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'))).toEqual(top);
    expect(t.calls.length).toBe(before);
  });

  it('retries without the filters when nothing comes back', async () => {
    const t = setup();
    addSong(t.world, 1, 1);
    t.world.artistSongs.set(aid(1), []);
    t.world.artistSongs.set(`loose:${aid(1)}`, [sid(1)]);
    expect(await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'))).toEqual([sid(1)]);
    expect(t.callsTo('/recording?')).toHaveLength(2);
    expect(decodeURIComponent(t.callsTo('/recording?')[0]!.url)).toContain('status:official');
    expect(decodeURIComponent(t.callsTo('/recording?')[1]!.url)).not.toContain('status:official');
  });

  it('answers at once from the store when it has enough songs, and refreshes in the background', async () => {
    const t = setup();
    for (let n = 1; n <= 4; n++) addSong(t.world, n, 1, { listens: n * 10 });
    t.db.addNamedSongs([1, 2, 3, 4].map((n) => ({ id: sid(n), title: `Song ${n}`, artist: 'Artist 1', artists: [{ id: aid(1), name: 'Artist 1' }] })));
    t.db.setListens([1, 2, 3, 4].map((n) => [sid(n), n * 10] as const), t.clock.now());
    t.world.artistSongs.set(aid(1), [sid(1), sid(2), sid(3), sid(4)]);
    expect(await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'))).toEqual([sid(4), sid(3), sid(2)]);
    await t.clock.advance(5000);
    expect(t.callsTo('/recording?')).toHaveLength(1);
    expect(t.db.getArtists([aid(1)]).get(aid(1))?.top_at).not.toBeNull();
  });

  it('uses what it has when the service fails, and throws when it has nothing', async () => {
    const t = setup();
    addSong(t.world, 1, 1);
    t.db.addNamedSongs([{ id: sid(1), title: 'Song 1', artist: 'Artist 1', artists: [{ id: aid(1), name: 'Artist 1' }] }]);
    t.world.down = true;
    expect(await t.clock.until(t.catalog.topSongs(aid(1), 3, 'user'))).toEqual([sid(1)]);
    await expect(t.clock.until(t.catalog.topSongs(aid(2), 3, 'user'))).rejects.toMatchObject({ kind: 'busy' });
  });
});

describe('catalog: similarArtists', () => {
  it('stores the answer for 30 days', async () => {
    const t = setup();
    t.world.similarArtists.set(aid(1), [{ id: aid(3), score: 5 }, { id: aid(2), score: 9 }]);
    expect(await t.clock.until(t.catalog.similarArtists(aid(1), 'user'))).toEqual([aid(2), aid(3)]);
    expect(await t.clock.until(t.catalog.similarArtists(aid(1), 'user'))).toEqual([aid(2), aid(3)]);
    expect(t.callsTo('similar-artists')).toHaveLength(1);
    await t.clock.advance(TTL.similarArtists + DAY);
    t.world.down = true;
    expect(await t.clock.until(t.catalog.similarArtists(aid(1), 'user'))).toEqual([aid(2), aid(3)]);
  });
});
