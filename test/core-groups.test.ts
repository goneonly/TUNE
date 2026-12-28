import { describe, expect, it } from 'vitest';
import { GENRES, type GenreId } from '../src/core/genres';
import { genreGroups, linkDistance, mainGenres, type GroupPoint } from '../src/core/groups';
import type { Song } from '../src/core/types';

const pt = (id: string, x: number, y: number, genre: GenreId | null): GroupPoint => ({ id, x, y, genre });
const R = 33; // link 50: 50 / 2 + 8
const circle = (x: number, y: number) => ({ x, y, r: R });

describe('linkDistance', () => {
  it('follows the spacing of the songs', () => {
    expect(linkDistance({ width: 904, height: 687 }, 150)).toBeCloseTo(90.0834, 4);
    expect(linkDistance({ width: 390, height: 620 }, 150)).toBeCloseTo(56.2096, 4);
    expect(linkDistance({ width: 100, height: 100 }, 150)).toBe(40);
    expect(linkDistance({ width: 2000, height: 2000 }, 10)).toBe(110);
  });
});

describe('genreGroups', () => {
  const points = [
    pt('k1', 0, 0, 'kpop'), pt('k2', 40, 0, 'kpop'), pt('k3', 80, 0, 'kpop'), pt('k4', 300, 0, 'kpop'), pt('k5', 340, 0, 'kpop'),
    pt('j1', 0, 100, 'jazz'), pt('j2', 30, 100, 'jazz'), pt('j3', 200, 100, 'jazz'),
    pt('r1', 0, 200, 'rock'), pt('r2', 45, 200, 'rock'), pt('r3', 90, 200, 'rock'),
    pt('r4', 500, 200, 'rock'), pt('r5', 545, 200, 'rock'), pt('r6', 590, 200, 'rock'),
    pt('n1', 10, 10, null),
  ];
  const view = { width: 1000, height: 1000 };

  it('groups by single link, needs 3 songs, and splits scattered clusters', () => {
    expect(genreGroups(points, view, 50)).toEqual([
      { genre: 'kpop', ids: ['k1', 'k2', 'k3'], circles: [circle(0, 0), circle(40, 0), circle(80, 0)], top: { x: 0, y: -33 } },
      { genre: 'rock', ids: ['r1', 'r2', 'r3'], circles: [circle(0, 200), circle(45, 200), circle(90, 200)], top: { x: 0, y: 167 } },
      { genre: 'rock', ids: ['r4', 'r5', 'r6'], circles: [circle(500, 200), circle(545, 200), circle(590, 200)], top: { x: 500, y: 167 } },
    ]);
    // k1 and k3 are 80 px apart, but k2 links them (single link). k4-k5 and j1-j2 are only 2 songs.
  });

  it('links songs that are exactly the link apart', () => {
    const line = [pt('p1', 0, 0, 'pop'), pt('p2', 50, 0, 'pop'), pt('p3', 100, 0, 'pop')];
    const groups = genreGroups(line, view, 50);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.ids).toEqual(['p1', 'p2', 'p3']);
  });

  it('does not depend on the input order and does not change the input', () => {
    const before = structuredClone(points);
    const expected = genreGroups(points, view, 50);
    const shuffled = [...points].reverse();
    shuffled.push(shuffled.shift()!);
    expect(genreGroups(shuffled, view, 50)).toEqual(expected);
    expect(points).toEqual(before);
  });

  it('150 songs take a few ms', () => {
    let seed = 12345;
    const next = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const many = Array.from({ length: 150 }, (_, i) => pt(`p${i}`, next() * 904, next() * 687, GENRES[i % 12]!.id));
    const times: number[] = [];
    for (let i = 0; i < 10; i++) {
      const t = performance.now();
      genreGroups(many, { width: 904, height: 687 });
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    expect(times[5]!).toBeLessThan(20 * (process.env.CI ? 5 : 1)); // the computers of GitHub are slower
  });
});

describe('mainGenres', () => {
  it('takes the best genre and leaves songs without one out', () => {
    const song = (id: string): Song => ({ id, title: id, artist: 'x', region: 'OTHER', releaseDate: null, tagOnly: false, tags: [], artists: [{ id: 'a', name: 'x' }] });
    const songs = new Map(['j', 'jr', 'none'].map((id) => [id, song(id)]));
    const vectors = new Map([
      ['j', new Map([['jazz', 1]])], ['jr', new Map([['jazz', 1], ['rock', 1]])], ['none', new Map([['english', 1]])],
    ]);
    expect(mainGenres(songs, vectors)).toEqual(new Map([['j', 'jazz'], ['jr', 'jazz']]));
  });
});
