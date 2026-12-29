// @vitest-environment node
// Blues and J-pop, which came later than the collected sample, and the small genres that got more songs: on the shipped songs, with no service.
import './server-setup.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Bootstrap } from '../server/db.ts';
import { createPoolService } from '../server/pool.ts';
import { smallSeedsOf } from '../server/small-seeds.ts';
import { chooseTags } from '../scripts/select.mjs';
import { createRecommender, DEFAULT_SETTINGS, GENRES, genresOf, inGenre, SMALL_GENRES, topCategories, vectorizeTags } from '../src/core/index.ts';
import type { GenreId, Song, Taste } from '../src/core/index.ts';
import { SMALL_CLEAR, smallShare } from '../src/core/small-genres.ts';
import { setup } from './server-world.ts';

const bootstrap = JSON.parse(readFileSync(new URL('../server/data/bootstrap.json', import.meta.url), 'utf8')) as Bootstrap;
const NEW = ['blues', 'jpop'] as const;
const tags = chooseTags(new Map(bootstrap.songs.map((s) => [s.id, { tag: s.tags, artist: { artists: [{ artist_mbid: s.artists[0]!.id }] } }])) as never);

/** The pool and the five of a new user while every service is down. */
async function signUp(taste: Taste) {
  const t = setup({ bootstrap });
  t.world.down = true;
  Object.assign(t.catalog.smallSeeds, smallSeedsOf(bootstrap));
  const pool = await t.clock.until(createPoolService(t.catalog).build({ taste, history: [] }, new AbortController().signal));
  const songs = new Map(pool.songs.map((song) => [song.id, song]));
  const { recommendations, tasteSongs } = createRecommender({ nodes: pool.songs, edges: pool.edges, relations: pool.relations ?? [], listenCounts: pool.listenCounts })
    .recommend(taste, [], DEFAULT_SETTINGS);
  return { pool: pool.songs, five: recommendations.map((r) => songs.get(r.id)!), tasteSongs };
}
const vector = (...names: string[]) => new Map(names.map((name) => [name, 1]));

describe('blues and J-pop', () => {
  it('stand after the others, which keep their places', () => {
    expect(GENRES.map((g) => g.id).slice(-2)).toEqual([...NEW]);
    expect(GENRES).toHaveLength(14);
  });

  it('have starting songs of their own, by different artists', () => {
    const songs = new Map(bootstrap.songs.map((song) => [song.id, song]));
    for (const genre of NEW) {
      const seeds = bootstrap.genreSeeds[genre]!;
      expect(seeds.length).toBeGreaterThanOrEqual(6);
      expect(new Set(seeds.map((id) => songs.get(id)!.artists[0]!.id)).size).toBe(seeds.length);
      for (const id of seeds) expect(bootstrap.lists[id]!.length).toBeGreaterThanOrEqual(20);
    }
  });

  it.each(NEW)('%s alone recommends its own songs, also when every service is down', async (genre) => {
    const { pool, five, tasteSongs } = await signUp({ genres: { [genre]: 1 }, artists: {}, eras: [] });
    const vectors = vectorizeTags(pool);
    expect(five).toHaveLength(5);
    expect(five.filter((song) => inGenre(genre, vectors.get(song.id)!)).length).toBeGreaterThanOrEqual(4);
    expect(new Set(five.map((song) => song.artists[0]!.id)).size).toBeGreaterThanOrEqual(3);
    expect(tasteSongs.every((song) => song.reasons.genres.includes(genre))).toBe(true);
  });

  it('can be a category', () => {
    expect(topCategories(['blues'], { jpop: 2, rock: 1 })).toEqual(['blues', 'jpop', 'rock']);
  });

  it('leave K-pop alone: a Japanese song of a K-pop group stays K-pop', () => {
    expect(genresOf(vector('j-pop', 'k-pop'))).toEqual(['kpop']);
    expect(genresOf(vector('city pop', 'kpop'))).toEqual(['kpop']);
    expect(genresOf(vector('j-pop'))).toEqual(['jpop']);
    expect(genresOf(vector('blues rock'))).toEqual(['rock']);
  });
});

describe('small genres', () => {
  it('have at least a dozen clear songs each among the shipped ones, by several artists', () => {
    for (const { id } of SMALL_GENRES) {
      const clear = bootstrap.songs.filter((song) => smallShare(tags.get(song.id)!, id) >= SMALL_CLEAR);
      expect(clear.length, id).toBeGreaterThanOrEqual(12);
      expect(new Set(clear.map((song) => song.artists[0]!.id)).size, id).toBeGreaterThanOrEqual(5);
    }
  });

  it.each<[string, GenreId]>([['ska', 'reggae'], ['cloud rap', 'hiphop'], ['chicago blues', 'blues'], ['j-rock', 'jpop']])('%s fills most of the five', async (small, big) => {
    const { five } = await signUp({ genres: { [big]: 1 }, artists: {}, eras: [], small: [small] } as Taste);
    expect(five.filter((song: Song) => smallShare(song.tags, small as never) >= SMALL_CLEAR).length).toBeGreaterThanOrEqual(3);
  });
});
