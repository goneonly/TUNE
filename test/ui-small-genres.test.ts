// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import { cleanProfile, tasteOf } from '../src/ui/profile';
import { SMALL_TEXTS } from '../src/ui/signup';
import { load, save as store } from '../src/ui/storage';
import { parseTaste } from '../server/routes';
import { $, all, ARTISTS, byText, card, fakeApi, flush, poolFor, PROFILE, S, start, startSignedUp, stored, type } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const fold = () => $<HTMLDetailsElement>('.small-genres');
const bubble = (key: string) => $(`.bubbles .slot[data-key="${key}"]`);
const chip = (key: string) => $(`.small-chip[data-key="${key}"]`);
const next = () => $('.signup-bottom .primary').click();
const toGenres = async () => {
  await start();
  type('#signup-name', '지원');
  next();
};

describe('the sign-up', () => {
  it('shows nothing before a genre with small ones is chosen, and then a folded offer', async () => {
    await toGenres();
    expect(fold().hidden).toBe(true);
    bubble('kpop').click();
    expect(fold().hidden).toBe(true);
    bubble('jazz').click();
    expect(fold().hidden).toBe(false);
    expect(fold().open).toBe(false);
    expect(fold().querySelector('summary')!.textContent).toBe(SMALL_TEXTS.title);
    expect(all('.small-group').map((g) => g.getAttribute('aria-label'))).toEqual(['재즈의 세부 장르']);
  });

  it('without a choice the profile is what it always was', async () => {
    await toGenres();
    bubble('jazz').click();
    next(); next(); next();
    expect(Object.keys(stored().profile)).not.toContain('small');
  });

  it('keeps the chosen ones, drops them with their big genre, and asks for a pool with the rest', async () => {
    const api = fakeApi();
    await start(true, api);
    type('#signup-name', '지원');
    next();
    bubble('jazz').click();
    bubble('rock').click();
    chip('bebop').click();
    chip('hard rock').click();
    expect(chip('bebop').getAttribute('aria-pressed')).toBe('true');
    expect(fold().querySelector('summary')!.textContent).toBe(SMALL_TEXTS.chosen(2));
    // 좋아요 -> 정말 좋아요 -> off
    bubble('rock').click();
    bubble('rock').click();
    expect(all('.small-group')).toHaveLength(1);
    next(); next(); next();
    expect(stored().profile.small).toEqual(['bebop']);
    expect(api.of('pool').map((c) => (c.args[0] as { taste: unknown }).taste)).toEqual([{ genres: { jazz: 1 }, artists: {}, eras: [], small: ['bebop'] }]);
  });

  it('shows a small genre of two chosen genres once', async () => {
    await toGenres();
    bubble('pop').click();
    bubble('rock').click();
    expect(all('.small-chip[data-key="pop rock"]')).toHaveLength(1);
  });
});

describe('the artists of the sign-up', () => {
  /** The fake Api passes the genres on only: this one also writes down the small ones. */
  const listening = () => {
    const api = fakeApi();
    const asked: unknown[] = [];
    const { artists } = api;
    api.artists = (genres, signal, small) => { asked.push(small); return artists(genres, signal); };
    return { api, asked };
  };
  const back = () => byText('뒤로').click();

  it('are asked for with the small genres, and again when only those changed', async () => {
    const { api, asked } = listening();
    await start(true, api);
    type('#signup-name', '테스트');
    next();
    bubble('jazz').click();
    next(); back();
    chip('bebop').click();
    next(); back(); next(); back();
    expect(asked).toEqual([[], ['bebop']]);
    chip('bebop').click();
    next();
    expect(asked).toEqual([[], ['bebop'], []]);
  });

  it('are shown at once when they fit a small genre, also those with other big genres', async () => {
    const { api } = listening();
    api.handlers.artists = () => ({
      artists: [{ id: ARTISTS[0]!.id, name: '하나', genres: ['pop'] }, { id: ARTISTS[1]!.id, name: '둘', genres: ['jazz'] }, { id: ARTISTS[2]!.id, name: '셋', genres: ['pop'] }], fitting: 2,
    });
    await start(true, api);
    type('#signup-name', '테스트');
    next();
    bubble('jazz').click();
    chip('bebop').click();
    next();
    await flush();
    expect(all('.bubbles[aria-label="가수"] .slot').map((el) => el.dataset.key)).toEqual([ARTISTS[0]!.id, ARTISTS[1]!.id]);
  });
});

describe('the client', () => {
  it('sends the small genres of the chosen ones, and the old address without any', async () => {
    const urls: string[] = [];
    let answer: unknown = { artists: [], fitting: 0 };
    const api = createApiClient((async (url: string) => { urls.push(url); return new Response(JSON.stringify(answer)); }) as unknown as typeof fetch);
    const { signal } = new AbortController();
    expect(await api.artists({ rnb: 2 }, signal, ['contemporary r&b', 'soul', 'bebop'])).toEqual({ artists: [], fitting: 0 });
    answer = { artists: [] };
    expect(await api.artists({ rnb: 2 }, signal, [])).toEqual({ artists: [] });
    await api.artists({ rnb: 2 }, signal);
    expect(urls).toEqual(['/api/artists?genres=rnb%3A2&small=contemporary%20r%26b%2Csoul&limit=120', '/api/artists?genres=rnb%3A2&limit=120', '/api/artists?genres=rnb%3A2&limit=120']);
    answer = { artists: [], fitting: 'x' };
    await expect(api.artists({ rnb: 2 }, signal, ['soul'])).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('storage', () => {
  it('reads profiles without the field, with it, and with nonsense in it', () => {
    expect(cleanProfile(PROFILE)).toEqual(PROFILE);
    expect(cleanProfile({ ...PROFILE, small: ['cool jazz'] })).toEqual({ ...PROFILE, small: ['cool jazz'] });
    expect(cleanProfile({ ...PROFILE, small: ['hard rock', 'x', 1] })).toEqual(PROFILE);
    expect(cleanProfile({ ...PROFILE, small: { a: 1 } })).toEqual(PROFILE);
  });
  it('stays version 3 and survives a round trip; the server gets a taste that it accepts', () => {
    const profile = { ...PROFILE, small: ['cool jazz' as const] };
    store(() => localStorage, { profile, history: [], settings: { alpha: 0.25, d: 0.86, lambda: 0.7 } });
    expect(stored().version).toBe(3);
    expect(load(() => localStorage).profile).toEqual(profile);
    expect(parseTaste(JSON.parse(JSON.stringify(tasteOf(profile))))).toEqual({ ...tasteOf(PROFILE), small: ['cool jazz'] });
  });
});

describe('in the app', () => {
  it('the tooltip, the details and my taste show the genres', async () => {
    const api = fakeApi();
    api.handlers.pool = (request) => {
      const pool = poolFor(request, api.catalog);
      return { ...pool, songs: pool.songs.map((s) => (s.id === S.s03 ? { ...s, tags: [{ name: 'jazz', count: 3 }, { name: 'bebop', count: 2 }] } : s)) };
    };
    localStorage.setItem('tune:v3', JSON.stringify({ version: 3, profile: { ...PROFILE, small: ['cool jazz'] }, history: [], settings: {} }));
    await start(true, api);
    card(S.s03).focus();
    card(S.s03).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect($('.tooltip .genre').textContent).toBe('재즈 · 비밥');
    $<HTMLButtonElement>(`.recs .rec-row[data-id="${S.s03}"]`).click();
    expect($('.song-genre').textContent).toBe('재즈 · 비밥');
    byText('추천 5곡').click();
    $<HTMLButtonElement>(`.recs .rec-row[data-id="${S.s02}"]`).click();
    expect($('.song-genre').hidden).toBe(true);
    byText('추천 5곡').click();
    $('.balance').click();
    expect(all('.me .block h3').map((el) => el.textContent)).toContain('세부 장르');
    expect($('.me').textContent).toContain('쿨 재즈');
  });
  it('without small genres my taste has no such block', async () => {
    await startSignedUp();
    $('.balance').click();
    expect(all('.me .block h3').map((el) => el.textContent)).not.toContain('세부 장르');
  });
});
