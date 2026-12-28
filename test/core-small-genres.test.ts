import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PoolResponse } from '../src/api/types';
import { cleanSmall, createRecommender, DEFAULT_SETTINGS, fewOfSmall, GENRES, genreText, listenRecap, playedRecap, SMALL_GENRES, smallGenreOf, smallGenresOf } from '../src/core';
import type { Song, Taste } from '../src/core';
import { tasteVector } from '../src/core/taste';

interface Scenario { request: { taste: Taste; history: string[] }; response: PoolResponse }
const dir = new URL('./fixtures/api/pools/', import.meta.url);
const pools: Scenario[] = readdirSync(dir).filter((f) => /^scenario-\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));

describe('the list', () => {
  it('has 61 names, each once, all below one of the 12 big genres; every big one but K-pop has at least three', () => {
    expect(SMALL_GENRES).toHaveLength(61);
    expect(new Set(SMALL_GENRES.map((g) => g.id)).size).toBe(61);
    expect(new Set(SMALL_GENRES.map((g) => g.label)).size).toBe(61);
    const big = GENRES.map((g) => g.id);
    for (const g of SMALL_GENRES) for (const parent of g.parents) expect(big).toContain(parent);
    for (const id of big) {
      if (id === 'kpop') expect(smallGenresOf(id)).toEqual([]);
      else expect(smallGenresOf(id).length).toBeGreaterThanOrEqual(3);
      expect(smallGenresOf(id).length).toBeLessThanOrEqual(8);
    }
  });

  it('gives a genre that fits two parents to both, its main one first', () => {
    expect(smallGenresOf('pop')[0]).toBe('pop rock');
    expect(smallGenresOf('rock')).toEqual(['classic rock', 'hard rock', 'blues rock', 'arena rock', 'art rock', 'progressive rock', 'pop rock', 'soft rock']);
    expect(smallGenresOf('alternative').at(-1)).toBe('indie pop');
  });
});

describe('the small genre of a song', () => {
  it('is its most used tag below its big genre', () => {
    const tags = [{ name: 'pop', count: 9 }, { name: 'synth-pop', count: 2 }, { name: 'dance-pop', count: 5 }, { name: 'hard rock', count: 7 }];
    expect(smallGenreOf(tags, 'pop')).toBe('dance-pop');
    expect(smallGenreOf(tags, 'rock')).toBe('hard rock');
    expect(genreText(tags, 'pop')).toBe('팝 · 댄스 팝');
  });
  it('is nothing when no tag names one: only the big genre is shown', () => {
    expect(smallGenreOf([{ name: 'jazz', count: 3 }], 'jazz')).toBeNull();
    expect(genreText([{ name: 'jazz', count: 3 }], 'jazz')).toBe('재즈');
    expect(genreText([{ name: 'k-pop', count: 3 }], 'kpop')).toBe('K-pop');
    expect(genreText([], undefined)).toBeNull();
  });
  it('is kept only below a chosen big genre', () => {
    expect(cleanSmall(['house', 'pop rock', 'nonsense', 'house', 3], (big) => big === 'rock')).toEqual(['pop rock']);
    expect(cleanSmall('house', () => true)).toEqual([]);
  });
});

describe('the recommendation', () => {
  it('is exactly the same for people who choose none', () => {
    for (const { request: { taste, history }, response: p } of pools) {
      const r = createRecommender({ nodes: p.songs, edges: p.edges, listenCounts: p.listenCounts, relations: p.relations });
      expect(r.recommend({ ...taste, small: [] }, history, DEFAULT_SETTINGS)).toEqual(r.recommend(taste, history, DEFAULT_SETTINGS));
    }
    expect([...tasteVector({ jazz: 2 }).values()]).toEqual(Array.from({ length: 10 }, () => 2 / Math.sqrt(10)));
  });

  it('moves towards a chosen small genre, and one below no chosen genre does nothing', () => {
    let before = 0;
    let after = 0;
    for (const { request: { taste, history }, response: p } of pools.slice(0, 2)) {
      const genres = { ...taste.genres, pop: 1 as const, jazz: 1 as const };
      const r = createRecommender({ nodes: p.songs, edges: p.edges, listenCounts: p.listenCounts });
      for (const id of ['hard bop', 'cool jazz', 'dance-pop', 'electropop'] as const) {
        const having = (small?: (typeof id)[]) => r.recommend({ ...taste, genres, ...(small ? { small } : {}) }, history, DEFAULT_SETTINGS)
          .tasteSongs.filter((s) => r.songs.get(s.id)!.tags.some((t) => t.name === id)).length;
        before += having();
        after += having([id]);
      }
      expect(r.recommend({ ...taste, small: ['roots reggae'] }, history, DEFAULT_SETTINGS)).toEqual(r.recommend(taste, history, DEFAULT_SETTINGS));
    }
    expect(after).toBeGreaterThan(before);
  });
});

describe('a chosen small genre', () => {
  const tag = (name: string, count: number) => ({ name, count });
  const song = (id: string, artist: string, ...tags: { name: string; count: number }[]): Song =>
    ({ id, title: id, artist, region: 'OTHER', releaseDate: null, tagOnly: false, tags, artists: [{ id: artist, name: artist }] });
  const taste = { genres: { jazz: 1 as const }, artists: {}, eras: [], small: ['cool jazz' as const] };

  it('gives no artist more than two of the five, a band with its leader counting as one; without one nothing is limited', () => {
    const nodes = [
      ...Array.from({ length: 6 }, (_, i) => song(`a${i}`, i % 2 ? 'Miles Davis' : 'Miles Davis Quintet', tag('jazz', 9), tag('cool jazz', 9))),
      ...Array.from({ length: 4 }, (_, i) => song(`b${i}`, `Other ${i}`, tag('jazz', 9), tag('cool jazz', 3), tag('swing', 2))),
    ];
    const r = createRecommender({ nodes, edges: [] });
    const davis = (small: boolean) => r.recommend(small ? taste : { ...taste, small: [] }, [], DEFAULT_SETTINGS).recommendations
      .filter(({ id }) => r.songs.get(id)!.artist.startsWith('Miles')).length;
    expect(davis(true)).toBe(2);
    // With nobody else left the places are filled all the same.
    expect(createRecommender({ nodes: nodes.slice(0, 6), edges: [] }).recommend(taste, [], DEFAULT_SETTINGS).recommendations).toHaveLength(5);
  });

  it('puts a song that many call so before one with a stray tag', () => {
    const r = createRecommender({ nodes: [song('stray', 'A', tag('jazz', 9), tag('cool jazz', 1)), song('clear', 'B', tag('jazz', 9), tag('cool jazz', 8)), song('none', 'C', tag('jazz', 9))], edges: [] });
    const { tasteSongs } = r.recommend(taste, [], DEFAULT_SETTINGS);
    expect(tasteSongs[0]!.id).toBe('clear');
    expect(tasteSongs[0]!.share).toBeGreaterThan(2 * tasteSongs[1]!.share);
  });

  it('is said to have few songs only when others of its big genre stand in for it', () => {
    const cool = Array.from({ length: 12 }, (_, i) => song(`c${i}`, `C${i}`, tag('jazz', 4), tag('cool jazz', 4)));
    const stray = song('s', 'S', tag('jazz', 9), tag('cool jazz', 1));
    const pop = song('p', 'P', tag('pop', 9));
    expect(fewOfSmall([...cool.slice(0, 3), stray], [cool[0]!, stray], taste)).toEqual([{ small: 'cool jazz', big: 'jazz' }]);
    expect(fewOfSmall([...cool, stray], [cool[0]!, stray], taste)).toEqual([]); // enough songs
    expect(fewOfSmall(cool.slice(0, 3), cool.slice(0, 3), taste)).toEqual([]); // all five are clear ones
    expect(fewOfSmall([...cool.slice(0, 3), pop], [cool[0]!, pop], taste)).toEqual([]); // the listens brought pop, not a lack of songs
    expect(fewOfSmall([stray], [stray], { ...taste, small: ['ska'] })).toEqual([]); // not below a chosen big genre
  });
});

describe('the recap', () => {
  it('names the small genres heard most below a big one', () => {
    const song = (id: string, ...names: string[]): Song => ({ id, title: id, artist: 'A', region: 'OTHER', releaseDate: null, tagOnly: false, tags: names.map((name) => ({ name, count: 1 })), artists: [{ id: 'a', name: 'A' }] });
    const songs = new Map([song('a', 'jazz', 'bebop'), song('b', 'jazz', 'cool jazz'), song('c', 'jazz', 'cool jazz'), song('d', 'reggae')].map((s) => [s.id, s]));
    const { genres } = listenRecap(['a', 'b', 'c', 'd'], songs);
    expect(genres.map((g) => [g.label, g.sub])).toEqual([['재즈', '쿨 재즈, 비밥'], ['레게', null]]);
  });
  it('does so for the songs of a music platform too, by the number of their listens', () => {
    const played = (title: string, count: number, ...names: string[]) => ({ title, artist: 'A', artists: [{ id: 'a', name: 'A' }], album: null, count, last: 0, releaseDate: null, vector: new Map(names.map((name) => [name, 1])) });
    const { recap } = playedRecap([played('x', 5, 'jazz', 'bebop'), played('y', 2, 'jazz', 'cool jazz'), played('z', 1, 'reggae')]);
    expect(recap.genres.map((g) => [g.label, g.sub])).toEqual([['재즈', '비밥, 쿨 재즈'], ['레게', null]]);
  });
});
