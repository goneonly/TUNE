import { describe, expect, it } from 'vitest';
import type { TasteSong } from '../src/core/types';
import { choose, cleanName, cleanProfile, nameProblem, nextStrength, readBirthYear, reasonText, tasteOf, type Profile } from '../src/ui/profile';

const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;

describe('names', () => {
  it('trims, and accepts 1 to 20 characters as a reader counts them', () => {
    expect(cleanName('  지 \n 원  ')).toBe('지 원');
    for (const name of ['A', '가'.repeat(20), ` ${'가'.repeat(20)} `, '👨‍👩‍👧'.repeat(20)]) expect(nameProblem(name)).toBeNull();
    expect(nameProblem('가'.repeat(21))).toContain('21자');
    for (const name of ['', '   ', '\u200b', '\u200d']) expect(nameProblem(name)).toBe('이름을 입력해 주세요.');
  });
});

describe('year of birth', () => {
  it('may be empty, but not impossible', () => {
    expect(readBirthYear('', 2026)).toBeNull();
    expect(readBirthYear(' １９９８ ', 2026)).toBe(1998);
    expect(readBirthYear('2026', 2026)).toBe(2026);
    for (const text of ['98', '1899', '2027', '19.8', 'abcd', '1e03']) expect(readBirthYear(text, 2026)).toBeUndefined();
  });
});

describe('choices', () => {
  it('go from like to love to off without changing the original', () => {
    const none = {};
    const like = choose<string>(none, 'jazz', nextStrength(undefined));
    const love = choose(like, 'jazz', nextStrength(like.jazz));
    expect([none, like, love, choose(love, 'jazz', nextStrength(love.jazz))]).toEqual([{}, { jazz: 1 }, { jazz: 2 }, {}]);
  });
});

describe('a stored profile', () => {
  const good: Profile = { name: '지원', birthYear: 1998, genres: { jazz: 2 }, artists: { [id(0)]: 1 }, artistNames: { [id(0)]: 'BTS' }, eras: ['1990s'], platform: 'youtube' };

  it('comes back unchanged when it is fine', () => {
    expect(cleanProfile(good)).toEqual(good);
  });

  it('opens songs on YouTube when it was saved before there was a platform, or with one that cannot be chosen', () => {
    const { platform: _, ...old } = good;
    for (const platform of [undefined, 'spotify', 'nonsense', 7, null]) {
      expect(cleanProfile({ ...old, ...(platform === undefined ? {} : { platform }) })!.platform).toBe('youtube');
    }
  });

  it('loses only what cannot be used', () => {
    const entries = [['Nobody', 1], [id(99), 1], ...Array.from({ length: 15 }, (_, i) => [id(i + 1), 1])];
    const artistNames = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [id(i + 1), `artist ${i}`]));
    const cleaned = cleanProfile({
      name: ' 지원 ', birthYear: 'x', genres: { jazz: 3, rock: 1, polka: 1 }, artists: Object.fromEntries(entries), artistNames: { ...artistNames, Nobody: 'x' },
      eras: ['1990s', 'stone age', '1990s'],
    })!;
    expect(cleaned).toMatchObject({ name: '지원', birthYear: null, genres: { rock: 1 }, eras: ['1990s'] });
    // Not an id, and without a name: both are left out. Twelve at most.
    expect(Object.keys(cleaned.artists)).toHaveLength(12);
    expect(cleaned.artists).not.toHaveProperty('Nobody');
    expect(cleaned.artists).not.toHaveProperty(id(99));
    expect(Object.keys(cleaned.artistNames)).toEqual(Object.keys(cleaned.artists));
  });

  it.each([null, [], { ...good, name: '' }, { ...good, name: 7 }, { ...good, genres: {} }, { ...good, genres: { polka: 1 } }, { ...good, name: '가'.repeat(21) }])('is refused without a usable name or genre: %j', (value) => {
    expect(cleanProfile(value)).toBeNull();
  });

  it('sends only the taste to the server: no name, no year of birth, no artist names', () => {
    expect(Object.keys(tasteOf(good)).sort()).toEqual(['artists', 'eras', 'genres']);
    expect(tasteOf({ ...good, small: ['cool jazz'] })).toEqual({ ...tasteOf(good), small: ['cool jazz'] });
    expect(tasteOf({ ...good, small: [] })).toEqual(tasteOf(good));
    expect(JSON.stringify(tasteOf(good))).not.toContain('지원');
    expect(JSON.stringify(tasteOf(good))).not.toContain('BTS');
    expect(JSON.stringify(tasteOf(good))).not.toContain('youtube');
  });
});

describe('reasons', () => {
  const because = (reasons: TasteSong['reasons']) => reasonText({ id: 'x', score: 1, share: 1, reasons });
  it('name the artist, or else the genres, and add the era', () => {
    expect(because({ genres: ['jazz'], artist: null, era: null })).toBe('재즈를 좋아해서');
    expect(because({ genres: ['kpop'], artist: 'BTS', era: null })).toBe('BTS를 좋아해서');
    expect(because({ genres: ['jazz', 'rock'], artist: null, era: '1990s' })).toBe('재즈, 록을 좋아해서 (90년대 노래)');
  });
});
