// @vitest-environment jsdom
// The same state shows the same five (design doc 25): the pool of a state is kept for a reload and for the way back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolRequest, PoolResponse } from '../src/api/types';
import { PRESS_QUIET_MS as QUIET, TEXTS } from '../src/ui/app';
import type { SmallGenreId } from '../src/core';
import { dropKept, fits, isFresh, keyOf, POOL_KEEP_MS, POOL_KEY, POOL_WEAK_MS, readKept, writeKept, type Kept } from '../src/ui/pool-store';
import { save as saveState, STORAGE_KEY } from '../src/ui/storage';
import { $, all, artistId, byText, card, fakeApi, flush, offline, poolFor, press, PROFILE, S, save, song, songId, start, startSignedUp, stored, wait, type FakeApi } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

/** Like the real server: it learns all the time, so every answer begins with another new song, and removed songs are left out. */
const learning = (more: Partial<PoolResponse> = {}): FakeApi => {
  const api = fakeApi();
  let n = 0;
  api.handlers.pool = (request) => {
    const pool = poolFor(request);
    const out = request.removed ?? [];
    const songs = [song(songId(200 + n), `새로 안 노래 ${n++}`), ...pool.songs].filter((s) => !out.includes(s.id));
    const has = new Set(songs.map((s) => s.id));
    return {
      ...pool, songs, edges: pool.edges.filter((e) => has.has(e.source) && has.has(e.target)), ...more,
      ...(out.length ? { removed: out.map((id) => ({ id, title: '뺀 노래', artist: '가수' })) } : {}),
    };
  };
  return api;
};
const five = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id);
const remove = (id: string) => $(`.rec-tool[data-tool="remove"][data-id="${id}"]`).click();
const menuClear = () => { $('.avatar').click(); byText('기록 지우기').click(); byText('기록 지우기').click(); };
const asks = (api: FakeApi) => api.of('pool').length;
const kept = (history: string[] = []) => readKept(() => localStorage, keyOf(PROFILE, history));

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the same state shows the same five', () => {
  it('two listens, two songs out, one brought back, then a reload: the finding of the blind test', async () => {
    const api = learning();
    await startSignedUp([], true, api);
    for (const id of [S.s07, S.s08]) { press(card(id)); await wait(QUIET); }
    remove(five()[0]!);
    remove(five()[0]!);
    const before = [five(), asks(api)];
    const back = all('.removed-back')[0]!.dataset.id!;
    all('.removed-back')[0]!.click();
    expect(five()).toContain(back);
    const now = five();
    expect(now).not.toEqual(before[0]);
    for (let i = 0; i < 3; i++) {
      await start(true, api);
      expect(five()).toEqual(now);
    }
    expect(asks(api)).toBe(before[1]);
    // Cleared and brought back.
    menuClear();
    await wait(1000);
    expect(five()).not.toEqual(now);
    byText(TEXTS.undo).click();
    await wait(1000);
    expect(five()).toEqual(now);
    await start(true, api);
    expect(five()).toEqual(now);
    // Only the cleared state was new after the reload.
    expect(asks(api)).toBe((before[1] as number) + 1);
  });

  it('a listen taken back, and the same listen again', async () => {
    const api = learning();
    await startSignedUp([S.s05], true, api);
    const first = five();
    press(card(S.s07));
    await wait(QUIET);
    const second = five();
    byText(TEXTS.undo).click();
    expect(five()).toEqual(first);
    press(card(S.s07));
    await wait(QUIET);
    expect(five()).toEqual(second);
    expect(asks(api)).toBe(2);
    await start(true, api);
    expect([five(), asks(api)]).toEqual([second, 2]);
  });

  it('a reload during the request asks for the present state', async () => {
    const api = learning();
    await startSignedUp([S.s05], true, api);
    press(card(S.s07));
    expect(localStorage.getItem(POOL_KEY)).toBeNull();
    await start(true, api);
    expect((api.of('pool').at(-1)!.args[0] as PoolRequest).history).toEqual([S.s05, S.s07]);
    expect(asks(api)).toBe(2);
  });

  it('a song that was out when the pool was asked for comes with a new one', async () => {
    const api = learning();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: PROFILE, history: [], settings: {}, feedback: { removed: [S.s02], moves: [] } }));
    await start(true, api);
    await start(true, api);
    expect(asks(api)).toBe(1);
    all('.removed-back')[0]!.click();
    await flush();
    expect(asks(api)).toBe(2);
    const now = five();
    expect(card(S.s02)).not.toBeNull();
    await start(true, api);
    expect([five(), asks(api)]).toEqual([now, 2]);
  });

  it('a pool from a server in trouble serves reloads for ten minutes, then the server is asked; any other for a day', async () => {
    for (const [more, ms] of [[{ degraded: true }, POOL_WEAK_MS], [{}, POOL_KEEP_MS]] as const) {
      localStorage.clear();
      const api = learning(more);
      await startSignedUp([S.s05], true, api);
      const first = five();
      await wait(ms - 1000);
      // Never under the eyes: only a reload asks.
      expect([five(), asks(api)]).toEqual([first, 1]);
      await start(true, api);
      expect([five(), asks(api)]).toEqual([first, 1]);
      await wait(1000);
      await start(true, api);
      expect(asks(api)).toBe(2);
      // When the server is away the old one is better than nothing.
      const second = five();
      await wait(ms);
      api.handlers.pool = () => { throw offline; };
      await start(true, api);
      expect(five()).toEqual(second);
      expect($('.startup').hidden).toBe(true);
    }
  });

  it('another tab got its answer first: this one shows the same', async () => {
    const api = learning();
    api.hold.add('pool');
    save({ history: [S.s05] });
    await start(true, api);
    const theirs = { ...poolFor({ taste: PROFILE, history: [S.s05] }) };
    theirs.songs = [song(songId(300), '다른 탭의 노래'), ...theirs.songs];
    writeKept(() => localStorage, { key: keyOf(PROFILE, [S.s05]), at: Date.now(), asked: [], pool: theirs, genres: new Map() });
    api.open('pool')[0]!.resolve();
    await flush();
    expect(five()[0]).toBe(songId(300));
  });

  it('is gone with the listens and with the profile, and names nothing of them', async () => {
    const api = learning();
    await startSignedUp([S.s07], true, api);
    expect(localStorage.getItem(POOL_KEY)).toContain(S.s07);
    api.hold.add('pool');
    menuClear();
    expect(localStorage.getItem(POOL_KEY)).toBeNull();
    api.open('pool')[0]!.resolve();
    await flush();
    expect(kept()).not.toBeNull();
    expect(localStorage.getItem(POOL_KEY)).not.toContain(PROFILE.name);
    $('.avatar').click();
    byText('프로필 삭제').click();
    all('dialog[open] button').find((b) => b.textContent === '삭제')!.click();
    expect(localStorage.getItem(POOL_KEY)).toBeNull();
  });

  it('something stored that cannot be used is asked for again; a browser that refuses to store does no harm', async () => {
    const api = learning();
    await startSignedUp([S.s05], true, api);
    const text = localStorage.getItem(POOL_KEY)!;
    for (const broken of [text.slice(0, -40), text.replace('"title"', '"name"'), '[]', '']) {
      localStorage.setItem(POOL_KEY, broken);
      const before = asks(api);
      await start(true, api);
      expect(asks(api)).toBe(before + 1);
      expect(five()).toHaveLength(5);
    }
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === POOL_KEY) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, key, value);
    });
    press(card(S.s07));
    await wait(QUIET);
    expect(stored().history).toEqual([S.s05, S.s07]);
    expect($('.notice span').textContent).toBe(TEXTS.recorded('곡 s07'));
    expect(localStorage.getItem(POOL_KEY)).toBeNull();
  });
});

describe('pool-store.ts', () => {
  const base = poolFor({ taste: PROFILE, history: [] });
  const entry = (more: Partial<Kept> = {}): Kept => ({ key: 'k', at: 1000, asked: [], pool: base, genres: new Map(), ...more });

  it('reads back what was written, much smaller, with the answers for the genres', () => {
    const extra = song(songId(400), '재즈 노래');
    const genre = { id: 'jazz' as const, songs: [extra], edges: [{ source: S.s00, target: extra.id, score: 4 }], relations: [], listenCounts: { [extra.id]: 1 }, without: [] };
    const full = entry({ pool: { ...base, degraded: true, relations: [] }, genres: new Map([['jazz', { ...base, genre }], ['rock', null]]) });
    writeKept(() => localStorage, full);
    expect(readKept(() => localStorage, 'k')).toEqual(full);
    expect(readKept(() => localStorage, 'other')).toBeNull();
    dropKept(() => localStorage, 'k');
    expect(readKept(() => localStorage, 'k')).not.toBeNull();
    dropKept(() => localStorage, 'other');
    expect(localStorage.getItem(POOL_KEY)).toBeNull();
  });

  it('the state is the taste and the listens, in whatever order the taste is written', () => {
    const taste = { genres: { jazz: 2, rock: 1 }, artists: { [artistId(1)]: 1, [artistId(2)]: 2 }, eras: ['1990s', '2000s'] } as const;
    const turned = { genres: { rock: 1, jazz: 2 }, artists: { [artistId(2)]: 2, [artistId(1)]: 1 }, eras: ['2000s', '1990s'] } as const;
    expect(keyOf({ ...taste, eras: [...taste.eras] }, [S.s01])).toBe(keyOf({ ...turned, eras: [...turned.eras] }, [S.s01]));
    expect(keyOf({ ...taste, eras: [...taste.eras] }, [S.s01, S.s02])).not.toBe(keyOf({ ...taste, eras: [...taste.eras] }, [S.s02, S.s01]));
  });

  it('the small genres belong to the state; without them the key is what it always was', () => {
    const taste = { genres: { jazz: 2 }, artists: {}, eras: [] } as const;
    const key = (small?: SmallGenreId[]) => keyOf({ ...taste, eras: [], ...(small ? { small } : {}) }, [S.s01]);
    expect(key()).toBe(JSON.stringify([[['jazz', 2]], [], [], [S.s01]]));
    expect(key([])).toBe(key());
    expect(key(['cool jazz'])).not.toBe(key());
    expect(key(['cool jazz'])).not.toBe(key(['bebop']));
    expect(key(['cool jazz', 'bebop'])).toBe(key(['bebop', 'cool jazz']));
  });

  it('serves the removed songs it knows', () => {
    expect(fits(entry(), [S.s01])).toBe(true);
    expect(fits(entry(), [songId(99)])).toBe(false);
    expect(fits(entry({ asked: [songId(99)] }), [songId(99)])).toBe(true);
    expect(fits(entry({ asked: [songId(99)] }), [])).toBe(false);
  });

  it('a clock that was set back does not keep it for ever', () => {
    expect(isFresh(entry({ at: 2 * POOL_KEEP_MS }), 1000)).toBe(false);
    expect(isFresh(entry(), 999)).toBe(true);
  });

  it('what the person made comes first when the browser is full', () => {
    const held = new Map([[POOL_KEY, 'x']]);
    const source = () => ({
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => { if (held.has(POOL_KEY)) throw new Error('full'); held.set(key, value); },
      removeItem: (key: string) => { held.delete(key); },
    });
    expect(saveState(source, { profile: PROFILE, history: [S.s01], settings: { alpha: 0.3, d: 1, lambda: 0.6 } })).toBe(true);
    expect([...held.keys()]).toEqual([STORAGE_KEY]);
  });
});
