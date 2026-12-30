// @vitest-environment node
import './server-setup.ts';
import { describe, expect, it } from 'vitest';
import { createSearch } from '../server/search.ts';
import { addSong, aid, setup, sid } from './server-world.ts';

describe('search', () => {
  it('local: all words in title or artist, exact title first, then the more listened', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { title: 'Creep', listens: 100 });
    addSong(t.world, 2, 2, { title: 'Creep Show', listens: 9000 });
    addSong(t.world, 3, 3, { title: 'The Creeper', listens: 500 });
    addSong(t.world, 4, 4, { title: 'Other', listens: 1 });
    await t.clock.until(t.catalog.loadSongs([1, 2, 3, 4].map(sid), 'user'));
    const search = createSearch(t.catalog);
    const result = await search.search('creep', 'local');
    expect(result.songs.map((s) => s.id)).toEqual([sid(1), sid(2), sid(3)]);
    expect(result.artists).toEqual([]);
  });

  it('songs: stored songs plus the 10 from the service, by listens, one per title and artist, 8 at most', async () => {
    const t = setup({ auto: true });
    for (let n = 1; n <= 12; n++) addSong(t.world, n, 1, { title: n <= 3 ? 'Dup' : `Dup ${n}`, listens: n * 10 });
    const search = createSearch(t.catalog);
    const result = await search.search('dup', 'songs');
    expect(result.songs.length).toBeLessThanOrEqual(8);
    expect(new Set(result.songs.map((s) => s.title)).size).toBe(result.songs.length);
    expect(result.songs[0]!.id).toBe(sid(3)); // the exact title 'Dup' is listed first, its most listened recording
    // the songs are stored now, so the next local search finds them without the service
    t.world.down = true;
    expect((await search.search('dup', 'local')).songs.length).toBeGreaterThan(0);
  });

  it('songs: falls back to what is stored when the service fails', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'Stored song' });
    await t.clock.until(t.catalog.loadSongs([sid(1)], 'user'));
    t.world.down = true;
    const result = await createSearch(t.catalog).search('stored', 'songs');
    expect(result.songs.map((s) => s.id)).toEqual([sid(1)]);
  });

  it('artists: stored artists (also by Korean name) and the ones the service finds with a score of 70 or more, 3 at most', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1);
    t.world.artistNames.set(aid(1), 'IU');
    addSong(t.world, 2, 1);
    t.world.artistNames.set(aid(7), 'IU Two');
    const search = createSearch(t.catalog);
    const found = await search.search('iu', 'artists');
    expect(found.artists.map((a) => a.name)).toEqual(expect.arrayContaining(['IU', 'IU Two']));
    expect(found.artists.length).toBeLessThanOrEqual(3);
    t.world.down = true;
    const korean = await search.search('아이유', 'local');
    expect(korean.artists.map((a) => a.name)).toContain('IU');
  });

  it('artists: loose matches of the service whose name holds no word of the query are left out', async () => {
    const t = setup({ auto: true });
    t.world.looseArtists = [
      { id: aid(8), name: 'Bob Dylan', score: 80 },
      { id: aid(9), name: 'DJ Hype', score: 75 },
      { id: aid(10), name: '잔나비', score: 72, aliases: ['JANNABI'] },
      { id: aid(11), name: 'Bob Marley', score: 100, aliases: ['Boy Bob'] },
      { id: aid(12), name: 'Kali Uchis', score: 90 },
    ];
    const search = createSearch(t.catalog);
    const names = (await search.search('hype boy', 'artists')).artists.map((a) => a.name);
    expect(names).not.toContain('Bob Dylan');
    expect(names).not.toContain('Bob Marley');
    expect(names).toContain('DJ Hype');
    expect((await search.search('jannabi', 'artists')).artists.map((a) => a.name)).toContain('잔나비');
    expect((await search.search('iu', 'artists')).artists.map((a) => a.name)).not.toContain('Kali Uchis');
  });

  it('artists: two entries with the same name show up once', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1);
    t.world.artistNames.set(aid(1), 'Twin');
    t.world.artistNames.set(aid(7), 'Twin');
    const found = await createSearch(t.catalog).search('twin', 'artists');
    expect(found.artists.map((a) => a.name)).toEqual(['Twin']);
    expect(found.artists[0]!.id).toBe(aid(1)); // the one with songs stays
  });

  it('artists list for sign-up: an artist of mainly this genre before a better known one that is a little of it', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { artistTags: [{ tag: 'jazz', count: 9 }, { tag: 'pop', count: 5 }, { tag: 'blues', count: 2 }], listens: 5000 });
    addSong(t.world, 2, 2, { artistTags: [{ tag: 'blues', count: 9 }], listens: 1000 });
    addSong(t.world, 3, 3, { artistTags: [{ tag: 'blues', count: 9 }], listens: 100 });
    await t.clock.until(t.catalog.loadSongs([1, 2, 3].map(sid), 'user'));
    await t.clock.until(t.catalog.loadListens([1, 2, 3].map(sid), 'user'));
    const search = createSearch(t.catalog);
    expect(search.artists({ blues: 1 }, 3).artists.map((a) => a.id)).toEqual([2, 1, 3].map(aid)); // still before one that few know
    expect(search.artists({ jazz: 1 }, 3).artists[0]!.id).toBe(aid(1));
    expect(search.artists({}, 3).artists.map((a) => a.id)).toEqual([1, 2, 3].map(aid));
  });

  it('artists list for sign-up: the chosen genres first, then by listens', async () => {
    const t = setup();
    addSong(t.world, 1, 1, { artistTags: [{ tag: 'jazz', count: 5 }], listens: 10 });
    addSong(t.world, 2, 2, { artistTags: [{ tag: 'k-pop', count: 5 }], listens: 500 });
    addSong(t.world, 3, 3, { artistTags: [{ tag: 'jazz', count: 5 }], listens: 900 });
    addSong(t.world, 4, 4, { artistTags: [{ tag: 'american', count: 5 }], listens: 100 });
    await t.clock.until(t.catalog.loadSongs([1, 2, 3, 4].map(sid), 'user'));
    await t.clock.until(t.catalog.loadListens([1, 2, 3, 4].map(sid), 'user'));
    const search = createSearch(t.catalog);
    expect(search.artists({ jazz: 2 }, 3).artists.map((a) => a.id)).toEqual([aid(3), aid(1), aid(2)]);
    expect(search.artists({ jazz: 1, kpop: 2 }, 4).artists.map((a) => a.id)).toEqual([aid(2), aid(3), aid(1), aid(4)]);
    expect(search.artists({}, 2).artists.map((a) => a.id)).toEqual([aid(3), aid(2)]);
    expect(search.artists({ jazz: 2 }, 1).artists[0]!.genres).toEqual(['jazz']);
  });

  it('songs: the song itself before covers, remixes and live versions, unless the query asks for them', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'Dynamite (BTS cover)', listens: 90_000 });
    t.world.artistNames.set(aid(2), 'BTS');
    addSong(t.world, 2, 2, { title: 'Dynamite', listens: 100 });
    addSong(t.world, 3, 2, { title: 'Dynamite - Live', listens: 8000 });
    addSong(t.world, 4, 3, { title: 'Love On Dynamite (BTS vs. Galantis)', listens: 70_000 });
    addSong(t.world, 5, 2, { title: 'Dynamite (instrumental)', listens: 9000 });
    const search = createSearch(t.catalog);
    const result = await search.search('Dynamite BTS', 'songs');
    expect(result.songs[0]!.id).toBe(sid(2));
    // the live and instrumental recordings of the same song are one entry with it
    expect(result.songs.map((s) => s.id).slice(1).sort()).toEqual([sid(1), sid(4)].sort());
    const live = await search.search('Dynamite BTS live', 'songs');
    expect(live.songs[0]!.id).toBe(sid(3));
  });

  it('songs: "<title> <artist>" puts that artist first, also when another artist has more listens', async () => {
    const t = setup({ auto: true });
    t.world.artistNames.set(aid(1), 'John Lennon');
    addSong(t.world, 1, 1, { title: 'Imagine', listens: 100 });
    addSong(t.world, 2, 2, { title: 'Imagine', listens: 90_000 });
    addSong(t.world, 3, 3, { title: 'Imagine John Lennon', listens: 500_000 });
    t.world.artistNames.set(aid(4), 'John Lennon and the Plastic Ono Band');
    addSong(t.world, 4, 4, { title: 'Imagine - John Lennon', listens: 800_000 });
    const result = await createSearch(t.catalog).search('Imagine John Lennon', 'songs');
    expect(result.songs[0]!.id).toBe(sid(1));
  });

  it('songs: a song named exactly what was typed beats songs by an artist of that name', async () => {
    const t = setup({ auto: true });
    t.world.artistNames.set(aid(1), 'Radiohead');
    t.world.artistNames.set(aid(2), 'Karma Police');
    addSong(t.world, 1, 1, { title: 'Karma Police', listens: 10 });
    addSong(t.world, 2, 2, { title: 'Flower House', listens: 90_000 });
    addSong(t.world, 3, 2, { title: 'Cuba', listens: 80_000 });
    const result = await createSearch(t.catalog).search('karma police', 'songs');
    expect(result.songs[0]!.id).toBe(sid(1));
    expect(result.songs.map((s) => s.id)).toContain(sid(2));
  });

  it('songs: an exact title beats a longer one with more listens', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'Hype Boy', listens: 10 });
    addSong(t.world, 2, 2, { title: 'Hype Boy Part 2', listens: 9000 });
    const result = await createSearch(t.catalog).search('hype boy', 'songs');
    expect(result.songs.map((s) => s.id)).toEqual([sid(1), sid(2)]);
  });

  it('songs: a known Korean artist name is asked for in Latin letters, stored songs are searched with both', async () => {
    const t = setup({ auto: true });
    t.world.artistNames.set(aid(1), 'IU');
    addSong(t.world, 1, 1, { title: '좋은날', listens: 100 });
    addSong(t.world, 2, 1, { title: 'Good Day', listens: 90 });
    t.world.artistNames.set(aid(3), 'NewJeans');
    addSong(t.world, 3, 3, { title: 'Ditto', listens: 50 });
    addSong(t.world, 4, 4, { title: '좋은날 (다른 노래)', listens: 5000 });
    const search = createSearch(t.catalog);
    expect((await search.search('아이유 좋은날', 'songs')).songs[0]!.id).toBe(sid(1));
    expect(t.callsTo('recording-search').at(-1)!.body).toEqual([{ query: 'IU 좋은날' }]);
    expect((await search.search('아이유 Good Day', 'songs')).songs[0]!.id).toBe(sid(2));
    expect((await search.search('뉴진스 Ditto', 'songs')).songs.map((s) => s.id)).toEqual([sid(3)]);
    expect(t.callsTo('recording-search').at(-1)!.body).toEqual([{ query: 'NewJeans Ditto' }]);
    // stored songs are found by the Korean name too, without the service
    t.world.down = true;
    expect((await search.search('아이유 좋은날', 'local')).songs[0]!.id).toBe(sid(1));
    // a name that is not known stays as it is
    t.world.down = false;
    await search.search('모르는가수 노래', 'songs');
    expect(t.callsTo('recording-search').at(-1)!.body).toEqual([{ query: '모르는가수 노래' }]);
  });

  it('a two-word Korean name is replaced as a whole', async () => {
    const { withEnglishArtists } = await import('../server/search.ts');
    expect(withEnglishArtists('여자 아이들 Tomboy')).toBe('(G)I‐DLE Tomboy');
    expect(withEnglishArtists('에스파 Supernova')).toBe('aespa Supernova');
    expect(withEnglishArtists('Supernova')).toBeNull();
  });

  it('refuses queries that mean nothing, and short ones for the outside services, without asking them', async () => {
    const t = setup({ auto: true });
    addSong(t.world, 1, 1, { title: 'A', listens: 1 });
    t.world.artistNames.set(aid(1), 'A');
    const search = createSearch(t.catalog);
    const empty = { songs: [], artists: [] };
    for (const mode of ['local', 'songs', 'artists'] as const) {
      for (const q of ['!!!', '🎵', '🎵🎵', '...', 'ㅁ', 'ㅋ', '♥ ♥']) expect(await search.search(q, mode), `${q} ${mode}`).toEqual(empty);
    }
    for (const mode of ['songs', 'artists'] as const) {
      for (const q of ['a', 'Z', '7', ' a ', '!a!']) expect(await search.search(q, mode), `${q} ${mode}`).toEqual(empty);
    }
    expect(t.calls).toHaveLength(0);
    // local can look at one letter
    expect((await search.search('a', 'local')).songs.length).toBeGreaterThanOrEqual(0);
    // two letters, or one Hangul syllable, Han or kana character, are asked for
    await search.search('ab', 'songs');
    await search.search('꽃', 'songs');
    await search.search('愛', 'artists');
    await search.search('あ', 'songs');
    expect(t.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('never offers [unknown], [no artist] or Various Artists as an artist, in a search or in the sign-up list', async () => {
    const t = setup({ auto: true });
    t.world.artistNames.set(aid(1), '[unknown]');
    addSong(t.world, 1, 1, { title: 'Song One', listens: 9000 });
    t.world.artistNames.set(aid(2), 'Various Artists');
    addSong(t.world, 2, 2, { title: 'Song Two', listens: 8000 });
    t.world.artistNames.set(aid(3), '[no artist]');
    addSong(t.world, 3, 3, { title: 'Song Three', listens: 7000 });
    t.world.artistNames.set(aid(4), 'Unknown Mortal Orchestra');
    addSong(t.world, 4, 4, { title: 'Song Four', listens: 6000 });
    await t.clock.until(t.catalog.loadSongs([1, 2, 3, 4].map(sid), 'user'));
    const search = createSearch(t.catalog);
    expect(search.artists({}, 10).artists.map((a) => a.name)).toEqual(['Unknown Mortal Orchestra']);
    for (const q of ['unknown', 'various', 'no artist', 'artists']) {
      for (const mode of ['local', 'artists'] as const) {
        const names = (await search.search(q, mode)).artists.map((a) => a.name);
        expect(names, `${q} ${mode}`).not.toContain('[unknown]');
        expect(names).not.toContain('Various Artists');
        expect(names).not.toContain('[no artist]');
      }
    }
    // their songs may still be found, and show
    expect((await search.search('song one', 'local')).songs).toEqual([{ id: sid(1), title: 'Song One', artist: '[unknown]' }]);
  });

  it('artists: the Korean name of an artist finds that artist first', async () => {
    const t = setup({ auto: true });
    t.world.artistNames.set(aid(1), 'IU');
    addSong(t.world, 1, 1, { listens: 10 });
    t.world.artistNames.set(aid(2), 'IU Two');
    addSong(t.world, 2, 2, { listens: 9000 });
    await t.clock.until(t.catalog.loadSongs([sid(1), sid(2)], 'user'));
    const found = await createSearch(t.catalog).search('아이유', 'artists');
    expect(found.artists[0]!.name).toBe('IU');
  });
});

describe('search: sign-up artists of several genres', () => {
  async function world(extra = false) {
    const t = setup();
    for (let n = 1; n <= 6; n++) addSong(t.world, n, n, { artistTags: [{ tag: 'k-pop', count: 5 }], listens: 1000 - n * 100 });
    for (let n = 7; n <= 9; n++) addSong(t.world, n, n, { artistTags: [{ tag: 'rock', count: 5 }], listens: 400 - (n - 6) * 100 });
    if (extra) addSong(t.world, 10, 10, { artistTags: [{ tag: 'k-pop', count: 5 }, { tag: 'rock', count: 5 }], listens: 50 });
    const ids = Array.from({ length: extra ? 10 : 9 }, (_, i) => sid(i + 1));
    await t.clock.until(t.catalog.loadSongs(ids, 'user'));
    await t.clock.until(t.catalog.loadListens(ids, 'user'));
    return createSearch(t.catalog);
  }

  it('artists list for sign-up: the chosen genres take turns, a strength-2 genre twice a round', async () => {
    const search = await world();
    const of = (genres: Parameters<typeof search.artists>[0], limit: number) => search.artists(genres, limit).artists.map((a) => a.id);
    expect(of({ kpop: 2, rock: 1 }, 6)).toEqual([aid(1), aid(2), aid(7), aid(3), aid(4), aid(8)]);
    expect(of({ kpop: 1, rock: 1 }, 4)).toEqual([aid(1), aid(7), aid(2), aid(8)]);
  });

  it('an artist of two chosen genres comes first and is taken once', async () => {
    const search = await world(true);
    const ids = search.artists({ kpop: 2, rock: 1 }, 6).artists.map((a) => a.id);
    expect(ids).toEqual([aid(10), aid(1), aid(7), aid(2), aid(3), aid(8)]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
