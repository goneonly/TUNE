// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtistBrief } from '../src/api/types';
import { BESIDE, placeBeside } from '../src/ui/beside';
import { MOVED_QUIET_MS, RELATED_TEXTS } from '../src/ui/signup';
import { $, all, ARTISTS, artistId, BTS, fakeApi, flush, press, start, type, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const of = (ids: string): ArtistBrief[] => [...ids].map((id) => ({ id, name: id, genres: [] }));
const text = (list: readonly ArtistBrief[]) => list.map((a) => a.id).join('');
const put = (order: string, id: string, related: string, columns: number, chosen = id) =>
  text(placeBeside(of(order), id, of(related), (other) => chosen.includes(other), columns));

describe('placeBeside', () => {
  it('puts the nearest beside the artist, which stays where it is; the others make room downwards', () => {
    expect(put('abcdefghijkl', 'c', '1234', 6)).toBe('42c13f' + 'abdeghijkl');
    expect(put('abcdefghijkl', 'i', '1234', 6)).toBe('abcdef' + '42i13l' + 'ghjk');
  });
  it('at the edge of a row, and with few columns, goes on in the row below', () => {
    expect(put('abcdefghijkl', 'a', '1234', 6)).toBe('a1234f' + 'bcdeghijkl');
    expect(put('abcdefghi', 'b', '1234', 3)).toBe('2b1' + 'a34' + 'cdefghi');
    expect(put('abcdef', 'a', '1234', 2).indexOf('a')).toBe(0);
  });
  it('leaves chosen artists of the row, and everything above, alone', () => {
    expect(put('abcdefghijkl', 'c', '1234', 6, 'cd')).toBe('31cd24' + 'abefghijkl');
    // b is related and there already: it is not brought again, four others come.
    expect(put('abcdefghijkl', 'c', 'b1234', 6)).toBe('42c13f' + 'abdeghijkl');
    // a stands above: it is not pulled down, and k comes up from below.
    const up = put('abcdefghijkl', 'h', 'ak1', 6);
    expect(up.slice(0, 6)).toBe('abcdef');
    expect(up.slice(6, 12)).toContain('k');
    expect(new Set(up).size).toBe(up.length);
  });
  it('keeps the artist in the middle when the last row has room on both sides', () => {
    expect(put('a', 'a', '1234', 6)).toBe('42a13');
    expect(put('a', 'a', '1234', 3)).toBe('2a1');
  });
  it('loses and doubles nobody, and never moves the artist or a row above, whatever the shape', () => {
    const letters = 'abcdefghijklmnopqrstuvwx';
    for (let n = 1; n <= 24; n++) for (const columns of [1, 2, 3, 5, 6]) for (let i = 0; i < n; i++) for (const related of ['', '1', '12', '1234567', 'xbk1a2', letters]) {
      const order = letters.slice(0, n);
      const chosen = order[i]! + (order[(i * 7) % n] ?? '');
      const got = put(order, order[i]!, related, columns, chosen);
      const label = `${n} ${columns} ${i} ${related}`;
      expect(new Set(got).size, label).toBe(got.length);
      expect([...order].every((c) => got.includes(c)), label).toBe(true);
      expect(got.length, label).toBeLessThanOrEqual(n + BESIDE);
      const top = i - (i % columns);
      expect(got.slice(0, top), label).toBe(order.slice(0, top));
      if (n % columns === 0 || top + columns <= n) expect(got[i], label).toBe(order[i]);
    }
  });
  it('an unknown artist, or nobody related, changes nothing', () => {
    expect(put('abc', 'z', '12', 6)).toBe('abc');
    expect(put('abc', 'a', '', 6)).toBe('abc');
  });
});

describe('related artists at sign-up', () => {
  const extra = (n: number): ArtistBrief => ({ id: artistId(200 + n), name: `연관 ${n}`, genres: [] });
  const bubble = (key: string) => $(`.slot[data-key="${key}"]`);
  const keys = () => all('.slot').map((el) => el.dataset.key!);
  const next = async () => { $('.signup .primary').click(); await flush(); };
  async function open(answer: (id: string) => Promise<{ artists: ArtistBrief[] }>) {
    const api = fakeApi();
    const asked: string[] = [];
    api.similarArtists = (id) => { asked.push(id); return answer(id); };
    await start(true, api);
    type('#signup-name', '테스트');
    await next();
    press(bubble('jazz'));
    await next();
    return asked;
  }
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('come beside the chosen artist, which stays in its place with the focus', async () => {
    const asked = await open(async () => ({ artists: [1, 2, 3, 4, 5].map(extra) }));
    expect($('.signup .lead').textContent).toContain(RELATED_TEXTS.lead);
    const id = artistId(8);
    const at = keys().indexOf(id);
    bubble(id).focus();
    press(bubble(id));
    await flush();
    expect(keys().indexOf(id)).toBe(at);
    expect(keys()[at + 1]).toBe(extra(1).id);
    expect(keys()[at - 1]).toBe(extra(2).id);
    expect(all('.slot[data-new]')).toHaveLength(BESIDE);
    expect(keys()).toHaveLength(24 + BESIDE);
    expect((document.activeElement as HTMLElement).dataset.key).toBe(id);
    expect($('.signup').textContent).toContain(RELATED_TEXTS.shown('artist 5', BESIDE));
    // Loving it more, and letting it go, ask nothing and move nothing.
    const order = keys();
    press(bubble(id));
    press(bubble(id));
    await flush();
    expect(asked).toEqual([id]);
    expect(keys()).toEqual(order);
  });

  it('a press right after the change does not hit an artist that just came there', async () => {
    await open(async () => ({ artists: [1, 2, 3, 4].map(extra) }));
    press(bubble(artistId(8)));
    await flush();
    press(bubble(extra(1).id));
    expect(bubble(extra(1).id).dataset.level).toBe('0');
    press(bubble(artistId(8)));
    expect(bubble(artistId(8)).dataset.level).toBe('2');
    await wait(MOVED_QUIET_MS + 1);
    press(bubble(extra(1).id));
    expect(bubble(extra(1).id).dataset.level).toBe('1');
  });

  it('a failure, and an artist that was let go meanwhile, change nothing', async () => {
    let answer!: (value: { artists: ArtistBrief[] }) => void;
    const asked = await open((id) => (id === BTS ? Promise.reject(new Error('offline')) : new Promise((resolve) => { answer = resolve; })));
    const order = keys();
    press(bubble(BTS));
    await flush();
    expect(keys()).toEqual(order);
    const id = artistId(8);
    for (let i = 0; i < 3; i++) press(bubble(id));
    answer({ artists: [extra(1)] });
    await flush();
    expect(keys()).toEqual(order);
    expect(asked).toEqual([BTS, id]);
  });

  it('works in the search too, and stays beside the artist when the search is cleared', async () => {
    const api = fakeApi();
    const sung = { id: artistId(300), name: '새 가수', genres: [] };
    api.handlers.search = () => ({ songs: [], artists: [sung] });
    api.similarArtists = async () => ({ artists: [1, 2, 3, 4].map(extra) });
    await start(true, api);
    type('#signup-name', '테스트');
    await next();
    press(bubble('jazz'));
    await next();
    type('.signup-search', '새 가수');
    await wait(500);
    press(bubble(sung.id));
    await flush();
    expect(keys()).toEqual([4, 2].map((n) => extra(n).id).concat(sung.id, [1, 3].map((n) => extra(n).id)));
    type('.signup-search', '');
    expect(keys().slice(0, 5)).toEqual([sung, extra(1), extra(2), extra(3), extra(4)].map((a) => a.id));
    expect(keys()).toHaveLength(24 + 5);
    expect(new Set(keys()).size).toBe(29);
    expect(ARTISTS.length).toBe(30);
  });
});
