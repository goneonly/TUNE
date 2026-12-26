import { describe, expect, it } from 'vitest';
import artistIds from '../src/data/artist-ids.json';
import { DEFAULT_SETTINGS } from '../src/core/types';
import type { Profile } from '../src/ui/profile';
import { appendListen, cleanFeedback, erase, load, OLD_KEY, RENAMED_KEY, save, STORAGE_KEY, V2_KEY } from '../src/ui/storage';

const id = (n: number, block = '8000') => `00000000-0000-4000-${block}-${String(n).padStart(12, '0')}`;
const [a, b, c] = [id(1), id(2), id(3)];
const BTS = id(1, '9000');
const profile: Profile = { name: '지원', birthYear: 1998, genres: { jazz: 2 }, artists: { [BTS]: 1 }, artistNames: { [BTS]: 'BTS' }, eras: ['1990s'], platform: 'youtube' };

function box(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  const source = () => ({
    getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k),
  });
  return { map, source, load: () => load(source) };
}
const stored = (value: unknown) => box({ [STORAGE_KEY]: JSON.stringify(value) }).load();
const none = { removed: [], moves: [] };

describe('listening history', () => {
  it('ignores the song that is already the latest and keeps 100 entries', () => {
    expect(appendListen(['a'], 'a')).toEqual(['a']);
    expect(appendListen(['a', 'b'], 'a')).toEqual(['a', 'b', 'a']);
    const full = Array.from({ length: 100 }, (_, i) => (i % 2 ? 'a' : 'b'));
    expect(appendListen(full, 'c')).toEqual([...full.slice(1), 'c']);
  });
});

describe('stored data', () => {
  it('starts fresh without a message on the first visit', () => {
    expect(box().load()).toEqual({ profile: null, history: [], settings: DEFAULT_SETTINGS, feedback: none, status: 'ok', migrated: false });
  });

  it('reads back what it saved, as version 3', () => {
    const { source, map, load } = box();
    const saved = { profile, history: [a, b], settings: { alpha: 0.3, d: 1, lambda: 0.6 }, feedback: { removed: [c], moves: [{ id: a, from: 2, to: 1, at: 5, other: b }] } };
    expect(save(source, saved)).toBe(true);
    expect(STORAGE_KEY).toBe('tune:v3');
    expect(JSON.parse(map.get(STORAGE_KEY)!)).toEqual({ version: 3, ...saved });
    expect(load()).toEqual({ ...saved, status: 'ok', migrated: false });
  });

  it('keeps what was saved before the app was renamed, and moves it to the new name', () => {
    const saved = { profile, history: [a, b], settings: DEFAULT_SETTINGS, feedback: { removed: [c], moves: [] } };
    const { source, map, load } = box({ [RENAMED_KEY]: JSON.stringify({ version: 3, ...saved }) });
    expect(RENAMED_KEY).toBe('music-rec-graph:v3');
    expect(load()).toEqual({ ...saved, status: 'ok', migrated: true });
    expect(save(source, saved)).toBe(true);
    expect(map.has(RENAMED_KEY)).toBe(false);
    expect(JSON.parse(map.get(STORAGE_KEY)!)).toEqual({ version: 3, ...saved });
  });

  it.each(['{oops', 'null', '[]', '3', '{}', '{"version":1,"history":[]}', '{"version":2,"history":[]}', '{"version":4,"history":[]}'])('reports %s as damaged', (text) => {
    expect(box({ [STORAGE_KEY]: text }).load()).toMatchObject({ profile: null, history: [], status: 'damaged' });
  });

  it('checks only the shape of the ids: any song of the catalog may be in the history', () => {
    const unknown = id(77);
    expect(stored({ version: 3, profile, history: [a, 'zz', 7, a, null, unknown, 'S01', '00000000-0000-4000-8000-00000000000A'], settings: { alpha: 9, d: '1', lambda: 0.5 } }))
      .toEqual({ profile, history: [a, unknown], settings: { ...DEFAULT_SETTINGS, lambda: 0.5 }, feedback: none, status: 'ok', migrated: false });
  });

  it('keeps 100 of a longer history', () => {
    const long = Array.from({ length: 120 }, (_, i) => id(i));
    expect(stored({ version: 3, profile, history: long, settings: {} }).history).toEqual(long.slice(-100));
  });

  it('keeps whichever part is still readable and says what is lost', () => {
    const settings = { ...DEFAULT_SETTINGS, lambda: 0.5 };
    expect(stored({ version: 3, profile, history: ['zz'], settings })).toMatchObject({ profile, history: [], settings, status: 'damaged' });
    expect(stored({ version: 3, profile, history: 'a', settings })).toMatchObject({ profile, history: [], settings, status: 'damaged' });
    expect(stored({ version: 3, profile: { name: '지원' }, history: [a], settings })).toMatchObject({ profile: null, history: [a], settings, status: 'no-profile' });
  });

  it('leaves out chosen artists without an id or a name', () => {
    const bad = { ...profile, artists: { [BTS]: 1, BTS: 1, [id(2, '9000')]: 2 }, artistNames: { [BTS]: 'BTS', BTS: 'BTS' } };
    expect(stored({ version: 3, profile: bad, history: [], settings: {} }).profile).toEqual(profile);
  });

  it('keeps every slider position exactly, including both ends', () => {
    for (const settings of [DEFAULT_SETTINGS, { alpha: 0.1, d: 0, lambda: 0.3 }, { alpha: 0.6, d: 1.5, lambda: 1 }]) {
      expect(stored({ version: 3, profile, history: [], settings }).settings).toEqual(settings);
    }
  });

  it('survives a browser that refuses storage', () => {
    const denied = () => { throw new Error('SecurityError'); };
    expect(load(denied).status).toBe('blocked');
    expect(save(denied, { profile, history: [], settings: DEFAULT_SETTINGS })).toBe(false);
    expect(erase(denied)).toBe(false);
  });
});

describe('moving version 2 to version 3', () => {
  const settings = { alpha: 0.4, d: 1, lambda: 0.5 };
  const sampleSong = id(5);
  const v2 = (profile_: unknown, history: unknown[] = [sampleSong, a]) => ({ [V2_KEY]: JSON.stringify({ version: 2, profile: profile_, history, settings }) });
  const old = { name: '지원', birthYear: 1998, genres: { jazz: 2 }, eras: ['1990s'] };

  it('turns artist names into ids through artist-ids.json and keeps the rest', () => {
    const ids = artistIds as Record<string, string>;
    expect(ids.BTS).toMatch(/^[0-9a-f-]{36}$/);
    const loaded = box(v2({ ...old, artists: { BTS: 2, IU: 1 } })).load();
    expect(loaded).toEqual({
      profile: { ...old, artists: { [ids.BTS!]: 2, [ids.IU!]: 1 }, artistNames: { [ids.BTS!]: 'BTS', [ids.IU!]: 'IU' }, platform: 'youtube' },
      history: [sampleSong, a], settings, feedback: none, status: 'ok', migrated: true,
    });
  });

  it('leaves out names that nobody knows', () => {
    const loaded = box(v2({ ...old, artists: { BTS: 1, 'Nobody At All': 1, constructor: 1 } })).load();
    expect(Object.values(loaded.profile!.artistNames)).toEqual(['BTS']);
  });

  it('a fake map can be given, and the old key goes away with the first save', () => {
    const { source, map } = box(v2({ ...old, artists: { Ghost: 1 } }));
    const loaded = load(source, { Ghost: BTS });
    expect(loaded.profile).toMatchObject({ artists: { [BTS]: 1 }, artistNames: { [BTS]: 'Ghost' } });
    expect(map.has(V2_KEY)).toBe(true);
    save(source, loaded);
    expect([...map.keys()]).toEqual([STORAGE_KEY]);
  });

  it('is reported when it is damaged, and a v2 profile without a name is lost but the history is not', () => {
    expect(box({ [V2_KEY]: 'broken' }).load().status).toBe('damaged');
    expect(box(v2(old, ['zz'])).load().status).toBe('damaged');
    expect(box(v2({ genres: {} })).load()).toMatchObject({ profile: null, history: [sampleSong, a], status: 'no-profile' });
  });

  it('version 3 wins over version 2 and version 1', () => {
    const all = box({
      ...v2({ ...old, artists: {} }, [a]), [OLD_KEY]: JSON.stringify({ version: 1, history: [b], settings }),
      [STORAGE_KEY]: JSON.stringify({ version: 3, profile, history: [c], settings }),
    });
    expect(all.load()).toMatchObject({ profile, history: [c], status: 'ok', migrated: false });
  });
});

describe('data from before there were profiles', () => {
  const settings = { alpha: 0.4, d: 1, lambda: 0.5 };
  const old = (value: unknown) => ({ [OLD_KEY]: JSON.stringify(value) });

  it('brings the listens and settings along, and stays until the first save', () => {
    const { source, map, load } = box(old({ version: 1, history: [a, b], settings }));
    expect(load()).toEqual({ profile: null, history: [a, b], settings, feedback: none, status: 'imported', migrated: true });
    expect(map.has(OLD_KEY)).toBe(true);
    save(source, { profile, history: [a, b], settings });
    expect([...map.keys()]).toEqual([STORAGE_KEY]);
  });

  it('counts for nothing next to newer data', () => {
    const both = box({ ...old({ version: 1, history: [a], settings }), [STORAGE_KEY]: JSON.stringify({ version: 3, profile, history: [c], settings }) });
    expect(both.load()).toMatchObject({ profile, history: [c], status: 'ok' });
  });

  it('is reported when it is damaged', () => {
    expect(box({ [OLD_KEY]: 'broken' }).load().status).toBe('damaged');
    expect(box(old({ version: 1, history: ['zz'], settings })).load().status).toBe('damaged');
  });

  it('does not come back after the profile was deleted', () => {
    const { source, map, load } = box({ ...old({ version: 1, history: [a], settings }), [V2_KEY]: '{}', [STORAGE_KEY]: '{}' });
    erase(source);
    expect(map.size).toBe(0);
    expect(load().status).toBe('ok');
  });
});

describe('adjustments of the recommendations (live catalog docs 14)', () => {
  const move = (over: Record<string, unknown> = {}) => ({ id: a, from: 2, to: 1, at: 1, other: b, ...over });

  it('loads data saved before there were adjustments as none, without calling it damaged', () => {
    expect(stored({ version: 3, profile, history: [a], settings: {} })).toMatchObject({ profile, history: [a], feedback: none, status: 'ok' });
    expect(stored({ version: 3, profile, history: [a], settings: {}, feedback: 'nonsense' })).toMatchObject({ feedback: none, status: 'ok' });
  });

  it('saving without adjustments writes an empty list, and they survive a round trip', () => {
    const { source, map, load } = box();
    save(source, { profile, history: [a], settings: DEFAULT_SETTINGS });
    expect(JSON.parse(map.get(STORAGE_KEY)!).feedback).toEqual(none);
    const feedback = { removed: [b, c], moves: [move(), move({ id: c, other: a, from: 3, to: 4, at: 2 })] };
    save(source, { profile, history: [a], settings: DEFAULT_SETTINGS, feedback });
    expect(load().feedback).toEqual(feedback);
  });

  it('leaves out what is not an adjustment and keeps the latest 200', () => {
    const removed = [a, 'zz', a, 7, b];
    const moves = [move(), move({ from: 1, to: 3 }), move({ other: a }), move({ at: 'now' }), move({ from: 0, to: 1 }), null, move({ extra: 'x' })];
    expect(cleanFeedback({ removed, moves })).toEqual({ removed: [a, b], moves: [move(), move()] });
    // after: the latest listen at the time, or null; anything else is left out.
    expect(cleanFeedback({ moves: [move({ after: c }), move({ after: null }), move({ after: 'zz' })] }).moves)
      .toEqual([move({ after: c }), move({ after: null }), move()]);
    const many = Array.from({ length: 230 }, (_, i) => id(i + 10));
    expect(cleanFeedback({ removed: many }).removed).toEqual(many.slice(-200));
  });

  it('is never read from versions 1 and 2, and is erased with the profile', () => {
    const { source, map, load } = box({ [V2_KEY]: JSON.stringify({ version: 2, profile: { name: '지원', genres: { jazz: 1 } }, history: [a], settings: {}, feedback: { removed: [b] } }) });
    expect(load().feedback).toEqual(none);
    save(source, { profile, history: [a], settings: DEFAULT_SETTINGS, feedback: { removed: [b], moves: [] } });
    erase(source);
    expect(map.size).toBe(0);
  });
});
