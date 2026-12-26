// '내 음악 취향': genre shares in the final pick (src/core/shares.ts).
import { describe, expect, it } from 'vitest';
import { createRecommender, DEFAULT_SETTINGS, genreShares, genresOf, NO_TASTE, vectorizeTags } from '../src/core';
import type { Dataset, Song, Taste } from '../src/core';
import songsJson from './fixtures/songs.json';

const song = (id: string): Song => ({
  id, title: id, artist: 'x', region: 'OTHER', releaseDate: null, tagOnly: false, tags: [], artists: [{ id: 'a', name: 'x' }],
});
const songs = new Map(['j', 'r', 'jr', 'none'].map((id) => [id, song(id)]));
/** Hand-made vectors: 'jazz' and 'rock' each belong to one genre only. */
const vectors = new Map([
  ['j', new Map([['jazz', 1]])],
  ['r', new Map([['rock', 1]])],
  ['jr', new Map([['jazz', 1], ['rock', 1]])],
  ['none', new Map([['english', 1]])],
]);
const d1 = { d: 1 };
const close = (actual: { genre: string; share: number }[], expected: [string, number][]) => {
  expect(actual.map((g) => g.genre)).toEqual(expected.map(([g]) => g));
  actual.forEach((g, i) => expect(g.share).toBeCloseTo(expected[i]![1], 10));
};

describe('genreShares, by hand', () => {
  it('mixes the sign-up taste and the listens with their final weights', () => {
    // Taste 0.4: jazz 2/3 of it = 0.26667, pop 1/3 = 0.13333.
    // Listens j, r, j with d = 1: j = 1/3 + 1 = 4/3, r = 1/2, total 11/6.
    // j: 0.6 * (4/3) / (11/6) = 4.8/11 = 0.43636 -> jazz; r: 0.6 * (1/2) / (11/6) = 1.8/11 = 0.16364 -> rock.
    const shares = genreShares({ genres: { jazz: 2, pop: 1 } }, songs, ['j', 'r', 'j'], d1, 0.4, vectors);
    close(shares, [['jazz', 0.4 * 2 / 3 + 4.8 / 11], ['rock', 1.8 / 11], ['pop', 0.4 / 3]]);
    expect(shares.reduce((s, g) => s + g.share, 0)).toBeCloseTo(1, 12);
  });

  it('splits a song over its genres by genre fit', () => {
    // jazz and rock fit 'jr' equally (both groups have 10 tags): half each.
    close(genreShares({ genres: {} }, songs, ['jr'], d1, 0, vectors), [['rock', 0.5], ['jazz', 0.5]]);
  });

  it('ties follow the order of GENRES', () => {
    const shares = genreShares({ genres: { jazz: 1, rock: 1 } }, songs, [], d1, 1, vectors);
    expect(shares.map((g) => g.genre)).toEqual(['rock', 'jazz']);
  });

  it("leaves '기타' out and renormalises", () => {
    // Taste 0.5 -> jazz; listen 'none' (0.5) has no genre and drops out: jazz is everything.
    close(genreShares({ genres: { jazz: 1 } }, songs, ['none'], d1, 0.5, vectors), [['jazz', 1]]);
    expect(genreShares({ genres: {} }, songs, ['none'], d1, 0, vectors)).toEqual([]);
  });

  it('ignores unknown ids and repeats in a row, as the recommendation does', () => {
    const a = genreShares({ genres: { pop: 1 } }, songs, ['r', 'r', 'ghost', 'j'], d1, 0.2, vectors);
    const b = genreShares({ genres: { pop: 1 } }, songs, ['r', 'j'], d1, 0.2, vectors);
    expect(a).toEqual(b);
  });

  it('is the same every time', () => {
    const run = () => genreShares({ genres: { jazz: 2, pop: 1 } }, songs, ['j', 'jr', 'r'], d1, 0.3, vectors);
    expect(run()).toEqual(run());
  });
});

describe('genreShares on the fixture', () => {
  const dataset = songsJson as unknown as Dataset;
  const rec = createRecommender(dataset);
  const vecs = vectorizeTags(dataset.nodes);
  const genresOfSong = (id: string) => genresOf(vecs.get(id)!);
  const taste = (genres: Taste['genres']): Taste => ({ ...NO_TASTE, genres });
  const sharesFor = (t: Taste, history: string[]) => {
    const { tasteWeight } = rec.recommend(t, history, DEFAULT_SETTINGS);
    return genreShares(t, rec.songs, history, DEFAULT_SETTINGS, tasteWeight);
  };
  const shareOf = (list: { genre: string; share: number }[], genre: string) => list.find((g) => g.genre === genre)?.share ?? 0;

  it('without listens shows only the chosen genres, by strength', () => {
    close(sharesFor(taste({ jazz: 2, rock: 1 }), []), [['jazz', 2 / 3], ['rock', 1 / 3]]);
  });

  it('many listens of one genre move it up', () => {
    const metal = dataset.nodes.map((s) => s.id).filter((id) => genresOfSong(id).join() === 'metal').slice(0, 3);
    expect(metal.length).toBeGreaterThan(0);
    const before = sharesFor(taste({ jazz: 2, rock: 1 }), []);
    const history = Array.from({ length: 12 }, (_, i) => metal[i % metal.length]!);
    const after = sharesFor(taste({ jazz: 2, rock: 1 }), history);
    expect(shareOf(before, 'metal')).toBe(0);
    expect(after[0]!.genre).toBe('metal');
  });

  it('the sign-up taste never falls below its floor of 20%', () => {
    const other = dataset.nodes.map((s) => s.id).filter((id) => {
      const g = genresOfSong(id);
      return g.length > 0 && !g.includes('jazz');
    });
    const history = other.slice(0, 60);
    const shares = sharesFor(taste({ jazz: 1 }), history);
    expect(shareOf(shares, 'jazz')).toBeGreaterThanOrEqual(0.2 - 1e-12);
    expect(shares.reduce((s, g) => s + g.share, 0)).toBeCloseTo(1, 12);
  });
});
