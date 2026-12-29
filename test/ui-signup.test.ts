// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { OLD_KEY, STORAGE_KEY, V2_KEY } from '../src/ui/storage';
import { $, all, artist, ARTISTS, BTS, byText, fakeApi, flush, lastRecommender, looks, press, PROFILE, S, save, start, startSignedUp, stored, type, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const bubble = (key: string) => $(`.slot[data-key="${key}"]`);
const level = (key: string) => bubble(key).dataset.level;
const title = () => $('.signup h1').textContent;
const click = async (el: HTMLElement) => {
  el.click();
  await flush();
};
const next = async () => {
  $('.signup .primary').click();
  await flush();
};
const enter = (selector: string, init: KeyboardEventInit = {}) => $(selector).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }));
const openMenu = async (item: string) => { $('.avatar').click(); byText(item).click(); await flush(); };

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Fills in everything up to the last screen. */
async function answer(name = '지원', birth = '1998') {
  type('#signup-name', name);
  type('#signup-birth', birth);
  await next();
  press(bubble('jazz'));
  press(bubble('jazz'));
  press(bubble('kpop'));
  await next();
  press(bubble(BTS));
  await next();
}

describe('signing up', () => {
  it('asks four questions, then shows my graph with 5 recommendations before any listen', async () => {
    const api = await start();
    expect($('.app').hidden).toBe(true);
    expect($('.signup').textContent).toContain('이름과 태어난 해는 이 브라우저에만 저장돼요. 고른 취향과 들은 노래, 검색어는 추천할 노래를 찾기 위해 TUNE 서버로 보내고, 그중 가수와 노래, 검색어는 ListenBrainz와 MusicBrainz에 전달돼요.');
    expect($('.signup').textContent).not.toContain('이메일');
    // The first screen is only the title and the two fields; the notice opens on a press.
    expect($('.lead').textContent).toBe('');
    expect($<HTMLDetailsElement>('.privacy').open).toBe(false);
    expect($('.privacy summary').textContent).toBe('개인정보 안내');
    await answer();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    await next();
    expect($('.signup')).toBeNull();
    const taste = { genres: { jazz: 2, kpop: 1 }, artists: { [BTS]: 1 }, eras: ['2000s', '2010s'] };
    expect(stored()).toMatchObject({ version: 3, profile: { name: '지원', birthYear: 1998, artistNames: { [BTS]: 'BTS' }, ...taste }, history: [] });
    expect(lastRecommender().recommend).toHaveBeenLastCalledWith(expect.objectContaining(taste), [], expect.anything(), { removed: [], moves: [] });
    // The server hears the taste only.
    expect(api.of('pool')[0]!.args[0]).toEqual({ taste, history: [] });
    expect(looks('me')).toEqual([ME]);
    expect(looks('rec')).toHaveLength(5);
    expect($('.card[data-look="me"]').textContent).toBe('지원');
  });

  it('does not go on without a name or with an impossible year', async () => {
    await start();
    await next();
    expect($('#signup-name-problem').textContent).toBe('이름을 입력해 주세요.');
    type('#signup-name', '가'.repeat(21));
    await next();
    expect($('#signup-name-problem').textContent).toContain('20자까지');
    type('#signup-name', '  지원  ');
    type('#signup-birth', '1850');
    await next();
    expect($('#signup-birth-problem').textContent).toContain('1900부터');
    expect(document.activeElement).toBe($('#signup-birth'));
    type('#signup-birth', '');
    await next();
    expect(title()).toBe('어떤 장르를 좋아하세요?');
  });

  it('Enter goes on, but not while Hangul is being composed', async () => {
    await start();
    type('#signup-name', '지워');
    enter('#signup-name', { isComposing: true });
    enter('#signup-name', { keyCode: 229 });
    expect(title()).toBe('내 취향에 맞는 새 음악 찾기');
    enter('#signup-name');
    expect(title()).toBe('어떤 장르를 좋아하세요?');
  });

  it('a bubble goes from like to love to off, in words too, and one genre is needed', async () => {
    await start();
    type('#signup-name', '지원');
    await next();
    const seen = [];
    for (let i = 0; i < 3; i++) {
      press(bubble('jazz'));
      seen.push([level('jazz'), bubble('jazz').getAttribute('aria-pressed'), bubble('jazz').getAttribute('aria-label')]);
    }
    expect(seen).toEqual([['1', 'true', '재즈, 좋아요'], ['2', 'true', '재즈, 정말 좋아요'], ['0', 'false', '재즈']]);
    await next();
    expect(title()).toBe('어떤 장르를 좋아하세요?');
    expect($('.signup-message').textContent).toBe('장르를 하나 이상 골라 주세요.');
  });

  it('keeps the answers when going back, and a double click does not skip a screen', async () => {
    await start();
    type('#signup-name', '지원');
    await next();
    press(bubble('rock'));
    $('.signup .primary').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    $('.signup .primary').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(title()).toBe('좋아하는 가수가 있나요?');
    byText('뒤로').click();
    expect(level('rock')).toBe('1');
    byText('뒤로').click();
    expect($<HTMLInputElement>('#signup-name').value).toBe('지원');
  });

  it('shows grey circles while the artists come, and the artists of the chosen genres as the server asked for them', async () => {
    const api = fakeApi();
    api.hold.add('artists');
    await start(true, api);
    type('#signup-name', '지원');
    await next();
    press(bubble('jazz'));
    press(bubble('jazz'));
    press(bubble('kpop'));
    await next();
    expect(all('.skeleton')).toHaveLength(12);
    expect(all('.slot')).toHaveLength(12);
    expect(all('.slot[data-key]')).toHaveLength(0);
    expect(api.of('artists')[0]!.args[0]).toEqual({ jazz: 2, kpop: 1 });
    api.open('artists')[0]!.resolve();
    await flush();
    expect(all('.skeleton')).toHaveLength(0);
    expect(all('.slot')).toHaveLength(24);
    expect(all('.slot')[0]!.dataset.key).toBe(ARTISTS[0]!.id);
  });

  it('says it when the artists cannot be fetched, tries again, and does not insist on them', async () => {
    const api = fakeApi();
    api.handlers.artists = () => { throw { code: 'offline', message: 'x' }; };
    await start(true, api);
    type('#signup-name', '지원');
    await next();
    press(bubble('rock'));
    await next();
    expect($('.artists-failed').textContent).toContain('가수를 불러오지 못했어요');
    expect($('.artists-failed').hidden).toBe(false);
    expect(all('.skeleton')).toHaveLength(0);
    api.handlers.artists = () => ({ artists: ARTISTS });
    await click(byText('다시 시도'));
    expect($('.artists-failed').hidden).toBe(true);
    expect(all('.slot')).toHaveLength(24);
    // Failing once more: the step is not required, so it goes on.
    api.handlers.artists = () => { throw { code: 'offline', message: 'x' }; };
    byText('뒤로').click();
    press(bubble('pop'));
    await next();
    expect($('.artists-failed').hidden).toBe(false);
    await next();
    expect(title()).toBe('어느 시대 노래가 좋으세요?');
  });

  it('asks for the artists again only when the genres changed', async () => {
    const api = await start();
    type('#signup-name', '지원');
    await next();
    press(bubble('jazz'));
    await next();
    byText('뒤로').click();
    // Round and round to the same answer: nothing changed.
    press(bubble('jazz'));
    press(bubble('jazz'));
    press(bubble('jazz'));
    await next();
    expect(api.of('artists')).toHaveLength(1);
    byText('뒤로').click();
    press(bubble('rock'));
    await next();
    expect(api.of('artists')).toHaveLength(2);
  });

  it('allows 12 artists, finds more by search, and keeps chosen ones in sight', async () => {
    vi.useFakeTimers();
    const api = await start();
    api.handlers.search = (q, mode) => {
      const hit = ARTISTS.filter((a) => (q === '방탄' ? a.name === 'BTS' : a.name.includes(q)));
      return { songs: [], artists: mode === 'songs' ? [] : hit };
    };
    type('#signup-name', '지원');
    await next();
    press(bubble('jazz'));
    await next();
    expect(all('.slot')).toHaveLength(24);
    await click(byText('더 보기'));
    expect(all('.slot')).toHaveLength(30);
    type('.signup-search', '방탄');
    await wait(500);
    expect(all('.slot').map((b) => b.dataset.key)).toEqual([BTS]);
    // Enter leads to the first match without choosing it: the browser must not click it with the same key press.
    expect(enter('.signup-search')).toBe(false);
    expect(document.activeElement).toBe(bubble(BTS));
    expect(level(BTS)).toBe('0');
    type('.signup-search', 'artist 26');
    await wait(500);
    press(bubble(artist('artist 26').id));
    type('.signup-search', '없는 가수');
    await wait(500);
    expect($('.nothing').hidden).toBe(false);
    expect($('.nothing').textContent).toContain('찾는 가수가 없어요');
    type('.signup-search', '');
    expect(level(artist('artist 26').id)).toBe('1');
    for (let i = 0; i < 12; i++) press(bubble(artist(`artist ${i}`).id));
    expect(level(artist('artist 10').id)).toBe('1');
    expect(level(artist('artist 11').id)).toBe('0');
    expect($('.signup-message').textContent).toContain('12팀까지');
    // Loving one more is no thirteenth artist.
    press(bubble(artist('artist 0').id));
    expect(level(artist('artist 0').id)).toBe('2');
  });

  it('a chosen artist that only the search knew stays in sight, with its name, after the search is cleared', async () => {
    vi.useFakeTimers();
    const api = await start();
    const other = { id: '00000000-0000-4000-9000-0000000000ff', name: '새 가수', genres: [] };
    api.handlers.search = () => ({ songs: [], artists: [other] });
    type('#signup-name', '지원');
    await next();
    press(bubble('jazz'));
    await next();
    type('.signup-search', '새 가수');
    await wait(500);
    press(bubble(other.id));
    type('.signup-search', '');
    expect(all('.slot')[0]!.dataset.key).toBe(other.id);
    expect(all('.slot')[0]!.title).toBe('새 가수');
    await next();
    await next();
    expect(stored().profile).toMatchObject({ artists: { [other.id]: 1 }, artistNames: { [other.id]: '새 가수' } });
  });

  it('tells the server when an artist is chosen, so that the songs are looked for meanwhile', async () => {
    const api = await start();
    type('#signup-name', '지원');
    await next();
    press(bubble('jazz'));
    await next();
    press(bubble(BTS));
    press(bubble(BTS));
    expect(api.warmed).toEqual([[BTS], [BTS]]);
    press(bubble(BTS));
    expect(api.warmed).toHaveLength(2);
  });

  it('chooses eras from the year of birth, says so, and leaves changed ones alone', async () => {
    await start();
    await answer();
    expect($('.lead').textContent).toContain('1998년생이라 10대 때인 2000년대, 2010년대를 미리 골라 뒀어요');
    const back = () => { for (let i = 0; i < 3; i++) byText('뒤로').click(); };
    const forward = async () => { for (let i = 0; i < 3; i++) await next(); };
    back();
    type('#signup-birth', '1980');
    await forward();
    expect(['1980s', '1990s', '2000s'].map(level)).toEqual(['0', '1', '0']);
    press(bubble('1980s'));
    back();
    type('#signup-birth', '2005');
    await forward();
    expect(['1980s', '1990s', '2010s'].map(level)).toEqual(['1', '1', '0']);
    await next();
    expect(stored().profile).toMatchObject({ birthYear: 2005, eras: ['1980s', '1990s'] });
  });

  it('starts again after a reload in the middle, and works without a year', async () => {
    await start();
    await answer('A', '');
    await start();
    expect(title()).toBe('내 취향에 맞는 새 음악 찾기');
    expect($<HTMLInputElement>('#signup-name').value).toBe('');
    await answer('A', '');
    expect(all('.slot[aria-pressed="true"]')).toHaveLength(0);
    await next();
    expect(stored().profile).toMatchObject({ name: 'A', birthYear: null, eras: [] });
  });

  it('brings listens from the earlier version along', async () => {
    localStorage.setItem(OLD_KEY, JSON.stringify({ version: 1, history: [S.s02, S.s04], settings: { alpha: 0.4, d: 1, lambda: 0.5 } }));
    await start();
    expect($('.signup-note').textContent).toContain('들은 기록 2개');
    await answer();
    await next();
    expect(stored()).toMatchObject({ history: [S.s02, S.s04], settings: { alpha: 0.4, d: 1, lambda: 0.5 } });
    expect(localStorage.getItem(OLD_KEY)).toBeNull();
    expect($('.count b').textContent).toBe('2');
  });
});

describe('making the graph', () => {
  const pending = (api: ReturnType<typeof fakeApi>, rounds: number) => {
    let n = 0;
    const original = api.handlers.pool;
    api.handlers.pool = (request) => ({ ...original(request), pendingArtists: n++ < rounds ? [BTS] : [] });
  };

  it('shows a waiting screen with the circle of me until the pool has come', async () => {
    const api = fakeApi();
    api.hold.add('pool');
    await start(true, api);
    await answer();
    await next();
    expect(title()).toBe('나만의 그래프를 만들고 있어요');
    expect($('.signup').textContent).toContain('고른 취향 주변의 노래를 찾고 있어요.');
    expect(all('.signup .primary').filter((b) => !b.hidden)).toHaveLength(0);
    expect($('.signup .signup-circle')).not.toBeNull();
    // The profile is saved already: a reload in the middle goes on from here.
    expect(stored().profile.name).toBe('지원');
    expect($('.app').hidden).toBe(true);
    api.open('pool')[0]!.resolve();
    await flush();
    expect($('.signup')).toBeNull();
    expect($('.app').hidden).toBe(false);
    expect(looks('rec')).toHaveLength(5);
  });

  it('asks every 3 seconds while the songs of a chosen artist are still being looked for', async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    pending(api, 2);
    await start(true, api);
    await answer();
    await next();
    expect(api.of('pool')).toHaveLength(1);
    await wait(2999);
    expect(api.of('pool')).toHaveLength(1);
    expect(title()).toBe('나만의 그래프를 만들고 있어요');
    await wait(1);
    expect(api.of('pool')).toHaveLength(2);
    await wait(3000);
    expect(api.of('pool')).toHaveLength(3);
    expect($('.signup')).toBeNull();
    expect($('.app').hidden).toBe(false);
    expect($('.notice').hidden).toBe(true);
  });

  it('gives up after 20 seconds, shows the graph and says which artist has no songs', async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    pending(api, 1000);
    await start(true, api);
    await answer();
    await next();
    await wait(19_000);
    expect($('.app').hidden).toBe(true);
    await wait(3000);
    expect($('.signup')).toBeNull();
    expect($('.app').hidden).toBe(false);
    expect($('.notice').hidden).toBe(false);
    expect($('.notice').textContent).toContain("'BTS'의 노래를 찾지 못했어요.");
    expect(api.of('pool').length).toBeLessThanOrEqual(8);
    const polls = api.of('pool').length;
    await wait(10_000);
    expect(api.of('pool')).toHaveLength(polls);
  });

  it('when it fails: says why, with a button to try again', async () => {
    const api = fakeApi();
    api.handlers.pool = () => { throw { code: 'no_songs', message: '지금은 노래를 불러올 수 없어요. 잠시 뒤에 다시 시도해 주세요.' }; };
    await start(true, api);
    await answer();
    await next();
    expect(title()).toBe('나만의 그래프를 만들고 있어요');
    expect($('.signup').textContent).toContain('지금은 노래를 불러올 수 없어요.');
    expect($('.waiting-fail')).not.toBeNull();
    expect($('.app').hidden).toBe(true);
  });

  it('retry after a failure shows the graph; back leads to the last question again', async () => {
    const api = fakeApi();
    const real = api.handlers.pool;
    let fail = true;
    api.handlers.pool = (request) => {
      if (fail) throw { code: 'offline', message: '서버에 연결할 수 없어요. 서버가 실행 중인지 확인해 주세요.' };
      return real(request);
    };
    await start(true, api);
    await answer();
    await next();
    expect($('.signup').textContent).toContain('서버에 연결할 수 없어요');
    expect(document.activeElement).toBe(byText('다시 시도'));
    byText('뒤로').click();
    expect(title()).toBe('어느 시대 노래가 좋으세요?');
    expect($('.signup .primary').hidden).toBe(false);
    await next();
    expect($('.signup').textContent).toContain('서버에 연결할 수 없어요');
    fail = false;
    await click(byText('다시 시도'));
    expect($('.signup')).toBeNull();
    expect($('.app').hidden).toBe(false);
    expect(stored().profile.name).toBe('지원');
  });

  it('choosing the taste again waits for the pool too; cancelling after a failure keeps the old taste', async () => {
    const api = await startSignedUp([S.s07]);
    const real = api.handlers.pool;
    api.handlers.pool = () => { throw { code: 'offline', message: '서버에 연결할 수 없어요. 서버가 실행 중인지 확인해 주세요.' }; };
    await openMenu('취향 다시 고르기');
    press(bubble('metal'));
    await next();
    await next();
    await next();
    expect($('.signup').textContent).toContain('서버에 연결할 수 없어요');
    expect(stored().profile.genres).toEqual({ jazz: 2, metal: 1 });
    byText('취소').click();
    await flush();
    expect($('.signup')).toBeNull();
    expect(stored().profile).toEqual(PROFILE);
    expect(stored().history).toEqual([S.s07]);
    api.handlers.pool = real;
  });
});

describe('data of version 2', () => {
  it('is moved to version 3 when the app opens, and the server hears the artist ids', async () => {
    const ids = (await import('../src/data/artist-ids.json')).default as Record<string, string>;
    localStorage.setItem(V2_KEY, JSON.stringify({
      version: 2, profile: { name: '지원', birthYear: 1998, genres: { kpop: 1 }, artists: { BTS: 2, 'No Such Band': 1 }, eras: [] },
      history: [S.s02], settings: { alpha: 0.4, d: 1, lambda: 0.5 },
    }));
    const api = await start();
    expect($('.signup')).toBeNull();
    expect(localStorage.getItem(V2_KEY)).toBeNull();
    expect(stored()).toMatchObject({
      version: 3, profile: { artists: { [ids.BTS!]: 2 }, artistNames: { [ids.BTS!]: 'BTS' } }, history: [S.s02], settings: { alpha: 0.4 },
    });
    expect(api.of('pool')[0]!.args[0]).toMatchObject({ taste: { artists: { [ids.BTS!]: 2 } }, history: [S.s02] });
  });
});

describe('choosing the taste again', () => {
  it('starts from the old answers, and cancelling changes nothing', async () => {
    await startSignedUp([S.s07]);
    const before = localStorage.getItem(STORAGE_KEY);
    await openMenu('취향 다시 고르기');
    expect(level('jazz')).toBe('2');
    press(bubble('jazz'));
    press(bubble('metal'));
    byText('취소').click();
    expect($('.signup')).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
    await openMenu('취향 다시 고르기');
    expect(level('metal')).toBe('0');
    $('.signup').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect($('.signup')).toBeNull();
  });

  it('replaces the taste and keeps the listens', async () => {
    await startSignedUp([S.s07]);
    await openMenu('취향 다시 고르기');
    press(bubble('metal'));
    await next();
    expect(level(BTS)).toBe('1');
    await next();
    expect(['1990s', '2000s'].map(level)).toEqual(['1', '0']);
    expect($('.signup .primary').textContent).toBe('취향 저장');
    await next();
    expect(stored()).toMatchObject({ profile: { ...PROFILE, genres: { jazz: 2, metal: 1 } }, history: [S.s07] });
  });
});

describe('deleting the profile', () => {
  it('asks first, then removes everything and starts over', async () => {
    await startSignedUp([S.s07]);
    await openMenu('프로필 삭제');
    expect(document.activeElement).toBe(byText('취소'));
    byText('취소').click();
    expect(stored().history).toEqual([S.s07]);
    await openMenu('프로필 삭제');
    byText('삭제').click();
    expect(localStorage.length).toBe(0);
    expect(title()).toBe('내 취향에 맞는 새 음악 찾기');
    expect($('.app').hidden).toBe(true);
    await answer('새 사람');
    await next();
    expect(stored()).toMatchObject({ profile: { name: '새 사람' }, history: [], settings: { alpha: 0.25, d: 0.86, lambda: 0.7 } });
  });
});

describe('other tabs', () => {
  const tell = async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    await flush();
  };

  it('signing up there opens the graph here', async () => {
    await start();
    save({ history: [S.s03] });
    await tell();
    expect($('.signup')).toBeNull();
    expect($('.count b').textContent).toBe('1');
  });

  it('deleting the profile there leads to the sign-up here', async () => {
    await startSignedUp([S.s03]);
    localStorage.clear();
    await tell();
    expect(title()).toBe('내 취향에 맞는 새 음악 찾기');
    expect(localStorage.length).toBe(0);
  });

  it('listening there does not disturb the questions here, and nothing is lost', async () => {
    await startSignedUp([S.s03]);
    await openMenu('취향 다시 고르기');
    press(bubble('metal'));
    save({ history: [S.s03, S.s05] });
    await tell();
    expect(level('metal')).toBe('1');
    for (let i = 0; i < 3; i++) await next();
    expect(stored()).toMatchObject({ profile: { genres: { jazz: 2, metal: 1 } }, history: [S.s03, S.s05] });
  });
});

describe('while the graph is being made', () => {
  const hint = () => $('.waiting-hint').textContent;

  it('speaks of the genres when no artist was chosen', async () => {
    const api = fakeApi();
    api.hold.add('pool');
    await start(true, api);
    type('#signup-name', '테스트');
    await next();
    press(bubble('jazz'));
    for (let i = 0; i < 3; i++) await next();
    expect(hint()).toBe('고른 장르의 노래를 찾고 있어요');
  });

  it('shows a short sentence that changes every few seconds, ends on a calm one, and stops with the screen', async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    api.hold.add('pool');
    await start(true, api);
    await answer();
    const started = vi.spyOn(globalThis, 'setInterval');
    const stopped = vi.spyOn(globalThis, 'clearInterval');
    await next();
    expect(started).toHaveBeenCalledTimes(1);
    expect(hint()).toBe('고른 가수의 노래를 찾고 있어요');
    const seen = [hint()];
    for (let i = 0; i < 6; i++) {
      await wait(4000);
      if (hint() !== seen.at(-1)) seen.push(hint());
    }
    expect(seen).toEqual(['고른 가수의 노래를 찾고 있어요', '비슷한 노래를 모으고 있어요', '곧 그래프가 나와요', '조금 더 걸리고 있어요']);
    api.open('pool')[0]!.resolve();
    await flush();
    expect($('.signup')).toBeNull();
    // The timer is gone with the screen.
    expect(stopped).toHaveBeenCalledWith(started.mock.results[0]!.value);
  });

  it('is for the eyes only: a screen reader hears one calm sentence, not every change', async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    api.hold.add('pool');
    await start(true, api);
    await answer();
    await next();
    expect($('.waiting-hint').closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    expect($('.waiting-hint').getAttribute('aria-hidden')).toBe('true');
    const said = () => all('.signup [role="status"]').map((el) => el.textContent);
    expect(said()).toEqual(['몇 초 걸릴 수 있어요. 잠시만 기다려 주세요.']);
    await wait(9000);
    expect(said()).toEqual(['몇 초 걸릴 수 있어요. 잠시만 기다려 주세요.']);
  });

  it('a failure ends the hints; back and forward starts them again from the first', async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    let fail = true;
    const real = api.handlers.pool;
    api.handlers.pool = (request) => {
      if (fail) throw { code: 'offline', message: '서버에 연결할 수 없어요. 서버가 실행 중인지 확인해 주세요.' };
      return real(request);
    };
    await start(true, api);
    await answer();
    const started = vi.spyOn(globalThis, 'setInterval');
    const stopped = vi.spyOn(globalThis, 'clearInterval');
    await next();
    expect($('.waiting-hint')).toBeNull();
    expect(stopped).toHaveBeenCalledWith(started.mock.results[0]!.value);
    fail = false;
    api.hold.add('pool');
    await click(byText('다시 시도'));
    expect($('.waiting-hint').textContent).toBe('고른 가수의 노래를 찾고 있어요');
    // After the sign-up the graph has the focus, but no tooltip is stuck on it.
    api.open('pool')[0]!.resolve();
    await flush();
    expect($('.signup')).toBeNull();
    expect(document.activeElement).toBe($('.card[data-look="me"]'));
    expect($('.tooltip').hidden).toBe(true);
  });
});

describe('notices on the sign-up page', () => {
  it('stand in the page, above the questions, so that they never cover the text; they go back to the corner after', async () => {
    localStorage.setItem(STORAGE_KEY, 'broken');
    await start();
    expect($('.notice').textContent).toContain('저장된 기록을 읽지 못해');
    expect($('.signup').contains($('.notices'))).toBe(true);
    expect($('.signup').children[1]).toBe($('.notices'));
    byText('닫기').click();
    await answer();
    await next();
    expect($('.signup')).toBeNull();
    expect($('.notices').parentElement).toBe($('#app'));
  });

  it('are in the corner again when the sign-up is left', async () => {
    await startSignedUp();
    await openMenu('취향 다시 고르기');
    expect($('.signup').contains($('.notices'))).toBe(true);
    byText('취소').click();
    await flush();
    expect($('.notices').parentElement).toBe($('#app'));
  });
});

describe('storage that cannot be read or written', () => {
  it('explains what was lost', async () => {
    localStorage.setItem(STORAGE_KEY, 'broken');
    await start();
    expect($('.notice').textContent).toContain('저장된 기록을 읽지 못해 새로 시작했어요');
    expect(title()).toBe('내 취향에 맞는 새 음악 찾기');
    save({ profile: { name: '지원' }, history: [S.s01] });
    await start();
    expect($('.notice').textContent).toContain('저장된 취향을 읽지 못했어요');
    expect($('.signup-note').textContent).toContain('1개');
  });

  it('says so when the browser blocks it, and works until the reload', async () => {
    vi.stubGlobal('localStorage', undefined);
    const spy = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('SecurityError'); });
    await start();
    expect($('.notice').textContent).toContain('저장할 수 없어요');
    await answer();
    await next();
    expect(looks('rec')).toHaveLength(5);
    spy.mockRestore();
  });
});
