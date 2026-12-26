import { describe, expect, it } from 'vitest';
import { chooseTags, collectEdges, growSelection, mainArtist, plainTitle } from '../scripts/select.mjs';
import type { ApiMetadata, ApiTag, SimilarRow } from '../scripts/select.mjs';

const meta = (title: string, artist: string, tag: ApiMetadata['tag'] = {}): ApiMetadata => ({
  recording: { name: title }, artist: { name: artist, artists: [{ artist_mbid: artist, name: artist }] }, tag,
});

/** songs: id -> metadata; lists: id -> its similar songs. */
function fakeApi(songs: Record<string, ApiMetadata>, lists: Record<string, Record<string, number>>) {
  return {
    similar: async (id: string): Promise<SimilarRow[]> => Object.entries(lists[id] ?? {}).map(([to, score]) => ({ id: to, score })),
    metadata: async (ids: string[]) => new Map(ids.map((id) => [id, songs[id] ?? null])),
  };
}

describe('names', () => {
  it('treats versions of a song as one', () => {
    for (const version of ['How You Like That (JP ver.)', 'How You Like That - Remastered 2020', 'how you like that feat. X']) {
      expect(plainTitle(version)).toBe('howyoulikethat');
    }
    expect(plainTitle('밤편지')).toBe('밤편지');
    expect(plainTitle('(Live)')).toBe('live');
  });

  it('drops guests from a credit', () => {
    expect(mainArtist('IU feat. SUGA')).toBe('IU');
    expect(mainArtist('Bob Marley & The Wailers')).toBe('Bob Marley & The Wailers');
  });
});

describe('growing the selection (4.2)', () => {
  it('prefers songs of its own cluster over songs that every cluster lists', async () => {
    const songs = Object.fromEntries(['s', 't', 'hit', 'own'].map((id) => [id, meta(id, `artist ${id}`)]));
    const api = fakeApi(songs, { s: { hit: 100, own: 60 }, t: { hit: 100 } });
    // hit: 1 / (1 + 1) = 0.5, own: 0.6 / 1
    expect(await growSelection({ seeds: ['s', 't'], size: 3, ...api })).toEqual(['s', 't', 'own']);
  });

  it('allows three songs per artist, counting reserved ones, and one version per song', async () => {
    const songs = {
      s: meta('S', 'X'), kept: meta('Kept', 'X'), a: meta('A', 'X'), b: meta('B', 'X'),
      copy: meta('S (Live)', 'X'), other: meta('Other', 'Y'), unknown: null as unknown as ApiMetadata,
    };
    const api = fakeApi(songs, { s: { unknown: 99, copy: 90, a: 80, b: 70, other: 10 } });
    expect(await growSelection({ seeds: ['s'], reserved: ['kept'], size: 10, ...api })).toEqual(['s', 'a', 'other']);
  });

  it('skips banned songs and stops when nothing is left', async () => {
    const songs = Object.fromEntries(['s', 'a', 'b'].map((id) => [id, meta(id, id)]));
    const api = fakeApi(songs, { s: { a: 9, b: 8 } });
    expect(await growSelection({ seeds: ['s'], banned: new Set(['a']), size: 10, ...api })).toEqual(['s', 'b']);
  });
});

describe('choosing tags (4.3)', () => {
  const tag = (name: string, count: number, genre = false): ApiTag => ({ tag: name, count, ...(genre ? { genre_mbid: 'g' } : {}) });

  it('puts song tags first and fills up with artist tags', () => {
    const chosen = chooseTags(new Map([['a', meta('A', 'X', {
      recording: [tag('low', 1, true), tag('high', 3, true)],
      artist: [tag('high', 50, true), ...Array.from({ length: 9 }, (_, i) => tag(`artist${i}`, 9 - i, true))],
    })]])).get('a')!;
    expect(chosen).toHaveLength(8);
    expect(chosen.slice(0, 3)).toEqual([{ name: 'high', count: 3 }, { name: 'low', count: 1 }, { name: 'artist0', count: 9 }]);
  });

  it('keeps real genres whose name merely contains "temp"', () => {
    const chosen = chooseTags(new Map([['a', meta('A', 'X', {
      artist: [tag('contemporary r&b', 3, true), tag('downtempo', 2, true), tag('ph_temp_checken', 9, true)],
    })]]));
    expect(chosen.get('a')).toEqual([{ name: 'contemporary r&b', count: 3 }, { name: 'downtempo', count: 2 }]);
  });

  it('keeps plain tags only when two artists share them, and drops temp and charts', () => {
    const tags = [tag('girl group', 2), tag('ph_temp_checken', 9), tag('offizielle charts', 9)];
    const chosen = chooseTags(new Map([
      ['a', meta('A', 'X', { artist: [...tags, tag('only x', 5)] })],
      ['a2', meta('A2', 'X', { artist: [tag('only x', 5)] })],
      ['b', meta('B', 'Y', { artist: tags })],
    ]));
    expect(chosen.get('a')).toEqual([{ name: 'girl group', count: 2 }]);
    expect(chosen.get('a2')).toEqual([]);
  });
});

describe('collecting lines', () => {
  it('merges both directions, keeps one-sided pairs, drops self and outside songs', async () => {
    const { similar } = fakeApi({}, { a: { b: 5, a: 99, z: 7 }, b: { a: 5 }, c: { b: 3 } });
    expect(await collectEdges(['c', 'b', 'a'], similar)).toEqual([
      { source: 'a', target: 'b', score: 5 }, { source: 'b', target: 'c', score: 3 },
    ]);
  });

  it('refuses two directions that disagree', async () => {
    const { similar } = fakeApi({}, { a: { b: 5 }, b: { a: 6 } });
    await expect(collectEdges(['a', 'b'], similar)).rejects.toThrow('disagree');
  });
});
