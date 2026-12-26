import { describe, expect, it } from 'vitest';
import { listenRecap, RECAP_SIZE } from '../src/core/recap';
import type { Song } from '../src/core/types';

const song = (id: string, title: string, artists: [string, string][], album: string | null, releaseDate: string | null): Song => ({
  id, title, artist: artists.map(([, n]) => n).join(', '), region: 'OTHER', releaseDate, tagOnly: false, tags: [],
  artists: artists.map(([aid, name]) => ({ id: aid, name })), album,
});
const mapOf = (list: Song[]) => new Map(list.map((s) => [s.id, s]));
const songs = mapOf([
  song('a1', 'A1', [['ar-alpha', 'Alpha']], 'First', '2015-03-01'),
  song('a2', 'A2', [['ar-alpha', 'Alpha'], ['ar-beta', 'Beta']], 'First', '2019'),
  song('b1', 'B1', [['ar-beta', 'Beta']], 'Second', '1995-01-01'),
  song('u1', 'U1', [['ar-unk', '[unknown]']], null, null),
]);
const vectors = new Map([
  ['a1', new Map([['jazz', 1]])], ['a2', new Map([['rock', 1]])],
  ['b1', new Map([['jazz', 1], ['rock', 1]])], ['u1', new Map([['english', 1]])],
]);
const history = ['a1', 'a1', 'b1', 'ghost', 'a2', 'a1', 'u1', 'b1'];

describe('listenRecap', () => {
  it('counts the hand example', () => {
    // Known only, the same song in a row once: [a1, b1, a2, a1, u1, b1] -> counted 6. With every id known:
    // [a1, b1, ghost, a2, a1, u1, b1] -> total 7.
    const recap = listenRecap(history, songs, vectors);
    expect([recap.total, recap.counted]).toEqual([7, 6]);

    // songs: b1 2 (last 5), a1 2 (last 3), u1 1 (last 4), a2 1 (last 2) -> b1, a1, u1, a2; the most recent first on a tie.
    expect(recap.songs.map((r) => r.key)).toEqual(['b1', 'a1', 'u1', 'a2']);
    expect(recap.songs.map((r) => r.count)).toEqual([2, 2, 1, 1]);
    recap.songs.forEach((r, i) => expect(r.share).toBeCloseTo([2 / 6, 2 / 6, 1 / 6, 1 / 6][i]!, 12));
    expect(recap.songs[0]).toMatchObject({ label: 'B1', sub: 'Beta' });

    // artists: Alpha (a1, a2, a1) 3, last 3; Beta (b1, a2, b1) 3, last 5; [unknown] left out -> Beta, Alpha.
    expect(recap.artists.map((r) => [r.key, r.label, r.count])).toEqual([['ar-beta', 'Beta', 3], ['ar-alpha', 'Alpha', 3]]);
    recap.artists.forEach((r) => expect(r.share).toBeCloseTo(0.5, 12));

    // albums: first|ar-alpha (a1, a2, a1) 3, second|ar-beta (b1, b1) 2.
    expect(recap.albums.map((r) => [r.key, r.label, r.sub, r.count])).toEqual([
      ['first|ar-alpha', 'First', 'Alpha', 3], ['second|ar-beta', 'Second', 'Beta', 2]]);
    expect(recap.albums[0]!.share).toBeCloseTo(3 / 6, 12);
    expect(recap.albums[1]!.share).toBeCloseTo(2 / 6, 12);

    // eras: 2010s (a1, a2, a1) 3, 1990s (b1, b1) 2, u1 has no date.
    expect(recap.eras.map((r) => [r.key, r.label, r.count])).toEqual([['2010s', '2010년대', 3], ['1990s', '90년대', 2]]);
    expect(recap.eras[0]!.share).toBeCloseTo(0.6, 12);
    expect(recap.eras[1]!.share).toBeCloseTo(0.4, 12);

    // genres: a1 jazz 1 x2, b1 jazz .5 + rock .5 x2, a2 rock 1, u1 none -> jazz 3, rock 2.
    expect(recap.genres.map((r) => [r.key, r.label])).toEqual([['jazz', '재즈'], ['rock', '록']]);
    expect(recap.genres[0]!.count).toBeCloseTo(3, 12);
    expect(recap.genres[1]!.count).toBeCloseTo(2, 12);
    expect(recap.genres[0]!.share).toBeCloseTo(0.6, 12);
    expect(recap.genres[1]!.share).toBeCloseTo(0.4, 12);
  });

  it('is empty without listens, and counts nothing it knows nothing about', () => {
    const empty = { artists: [], songs: [], genres: [], eras: [], albums: [] };
    expect(listenRecap([], songs, vectors)).toEqual({ total: 0, counted: 0, ...empty });
    expect(listenRecap(['ghost', 'x'], songs, vectors)).toEqual({ total: 2, counted: 0, ...empty });
  });

  it('keeps the top 10, the most recent first on a tie', () => {
    const many = mapOf(Array.from({ length: 12 }, (_, i) => song(`s${String(i).padStart(2, '0')}`, `T${i}`, [[`ar-${i}`, `N${i}`]], null, null)));
    const ids = [...many.keys()];
    const recap = listenRecap(ids, many, new Map());
    expect(recap.songs).toHaveLength(RECAP_SIZE);
    expect(recap.songs[0]!.key).toBe('s11');
    expect(recap.songs.at(-1)!.key).toBe('s02');
    expect(recap.artists).toHaveLength(RECAP_SIZE);
  });

  it('tells artists with the same name apart by id', () => {
    const same = mapOf([
      song('x1', 'X1', [['ar-x1', 'Same']], null, null),
      song('x2', 'X2', [['ar-x2', 'Same']], null, null),
    ]);
    const recap = listenRecap(['x1', 'x2'], same, new Map());
    expect(recap.artists.map((r) => [r.key, r.label])).toEqual([['ar-x2', 'Same'], ['ar-x1', 'Same']]);
  });

  it('is the same every time', () => {
    expect(listenRecap(history, songs, vectors)).toEqual(listenRecap(history, songs, vectors));
  });
});
