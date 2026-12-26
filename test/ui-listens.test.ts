import { describe, expect, it } from 'vitest';
import { cleanLink, cleanListens, cleanUser, emptied, linkFrom, listensOf, userProblem, type Link } from '../src/ui/listens';
import type { Profile } from '../src/ui/profile';
import { load, save, STORAGE_KEY } from '../src/ui/storage';

const id = (n: number, block = '8000') => `00000000-0000-4000-${block}-${String(n).padStart(12, '0')}`;
const [a, b, c, d] = [id(1), id(2), id(3), id(4)];
const BTS = id(1, '9000');
const profile: Profile = { name: '지원', birthYear: 1998, genres: { jazz: 2 }, artists: { [BTS]: 1 }, artistNames: { [BTS]: 'BTS' }, eras: ['1990s'], platform: 'youtube' };

const link = (ids: string[], extra: Partial<Link> = {}): Link => ({
  platform: 'listenbrainz', user: 'test-listener', listens: ids.map((x, i) => ({ id: x, at: 1_700_000_000_000 + i * 1000 })),
  importedAt: 1_700_000_100_000, found: ids.length, missed: 0, scanned: ids.length, degraded: false, ...extra,
});
function box(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  const source = () => ({
    getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k),
  });
  return { map, source, load: () => load(source) };
}
const settings = {};

describe('listensOf', () => {
  it('puts imported listens before direct ones, once in a row, the latest 100', () => {
    expect(listensOf([c, d], link([a, b]))).toEqual([a, b, c, d]);
    expect(listensOf([b], link([a, b]))).toEqual([a, b]);
    const many = Array.from({ length: 80 }, (_, i) => id(100 + i));
    const direct = Array.from({ length: 50 }, (_, i) => id(300 + i));
    const all = listensOf(direct, link(many));
    expect(all).toHaveLength(100);
    expect(all.slice(-50)).toEqual(direct);
  });

  it('without a link is the direct history', () => {
    expect(listensOf([a, b], null)).toEqual([a, b]);
    expect(listensOf([a, b], undefined)).toEqual([a, b]);
  });
});

describe('cleanLink', () => {
  it('reads a good link and drops what it cannot use', () => {
    const raw = {
      ...link([]), listens: [
        { id: b, at: 2000 }, { id: 'nope', at: 1 }, { id: a, at: 1000 }, { id: c, at: 0 }, { id: c, at: -5 }, { id: c, at: '3' },
        { id: a, at: 1500 }, { id: d, at: 3000 },
      ],
    };
    const read = cleanLink(raw)!;
    // Sorted by time; a (1000) then a (1500) are the same song in a row, so one of them.
    expect(read.listens.map((l) => l.id)).toEqual([a, b, d]);
    expect(read.user).toBe('test-listener');
    const long = cleanLink({ ...raw, listens: Array.from({ length: 101 }, (_, i) => ({ id: id(i + 1), at: i + 1 })) })!;
    expect(long.listens).toHaveLength(100);
    expect(long.listens[0]!.id).toBe(id(2));
  });

  it('is null for another platform, a bad user or garbage', () => {
    expect(cleanLink({ ...link([a]), platform: 'lastfm' })).toBeNull();
    expect(cleanLink({ ...link([a]), user: '' })).toBeNull();
    expect(cleanLink({ ...link([a]), user: 'a/b' })).toBeNull();
    for (const bad of [[], 'x', null, undefined, 3]) expect(cleanLink(bad)).toBeNull();
  });

  it('keeps the user but no listens after 기록 지우기', () => {
    const read = cleanLink({ ...link([a, b]), importedAt: null })!;
    expect(read.listens).toEqual([]);
    expect(read.user).toBe('test-listener');
    expect(emptied(link([a, b]))).toMatchObject({ listens: [], importedAt: null, found: 0, missed: 0, scanned: 0, degraded: false, user: 'test-listener' });
  });
});

describe('names', () => {
  it('userProblem says what is wrong', () => {
    expect(userProblem('')).toBe('사용자 이름을 입력해 주세요.');
    expect(userProblem('   ')).toBe('사용자 이름을 입력해 주세요.');
    expect(userProblem('x'.repeat(65))).toBe('사용자 이름은 64자까지예요.');
    expect(userProblem('a/b')).toBe('사용자 이름에 쓸 수 없는 글자가 있어요.');
    expect(userProblem('a\\b')).toBe('사용자 이름에 쓸 수 없는 글자가 있어요.');
    expect(userProblem('a\u0007')).toBe('사용자 이름에 쓸 수 없는 글자가 있어요.');
    expect(userProblem('test-listener')).toBeNull();
  });

  it('cleanUser trims and normalizes', () => {
    expect(cleanUser('  test-listener ')).toBe('test-listener');
    expect(cleanUser('a/b')).toBeNull();
    expect(cleanUser('')).toBeNull();
  });
});

describe('linkFrom', () => {
  it('replaces the listens with the answer', () => {
    const next = linkFrom('test-listener', { listens: [{ id: a, at: 5 }], songs: [], found: 1, missed: 2, scanned: 9, degraded: true }, 777);
    expect(next).toEqual({ platform: 'listenbrainz', user: 'test-listener', listens: [{ id: a, at: 5 }], importedAt: 777, found: 1, missed: 2, scanned: 9, degraded: true });
  });
  it('cleanListens ignores anything that is not a list', () => {
    expect(cleanListens('x')).toEqual([]);
  });
});

describe('stored link', () => {
  it('tune:v3 without a link loads as before', () => {
    const read = box({ [STORAGE_KEY]: JSON.stringify({ version: 3, profile, history: [a], settings }) }).load();
    expect('link' in read).toBe(false);
    expect(read.status).toBe('ok');
    expect(read.history).toEqual([a]);
  });

  it('a damaged link does not damage the rest', () => {
    const read = box({ [STORAGE_KEY]: JSON.stringify({ version: 3, profile, history: [a], settings, link: 'oops' }) }).load();
    expect(read.status).toBe('ok');
    expect('link' in read).toBe(false);
    expect(read.profile?.name).toBe('지원');
    expect(read.history).toEqual([a]);
  });

  it('save writes the link only when there is one', () => {
    const { source, map, load: read } = box();
    save(source, { profile, history: [a], settings: {} as never, link: null });
    expect('link' in JSON.parse(map.get(STORAGE_KEY)!)).toBe(false);
    const mine = link([b, c]);
    save(source, { profile, history: [a], settings: {} as never, link: mine });
    expect(JSON.parse(map.get(STORAGE_KEY)!).link).toEqual(mine);
    expect(read().link).toEqual(mine);
  });

  it('an older version (v2) never has a link', () => {
    const read = box({ 'music-rec-graph:v2': JSON.stringify({ version: 2, profile, history: [a], settings, link: link([b]) }) }).load();
    expect('link' in read).toBe(false);
  });
});
