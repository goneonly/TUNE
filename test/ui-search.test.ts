// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtistBrief, SongBrief } from '../src/api/types';
import { asksServices, LOCAL_DELAY_MS, MORE_MS, REMOTE_DELAY_MS, REST_MS, SETTLE_MS, createSearch, SEARCH_TEXTS, type SearchOptions } from '../src/ui/search';
import { abortError, artistId, fakeApi, flush, offline, songId, wait, type FakeApi } from './ui-stub';

const song = (n: number, title = `노래 ${n}`, artist = '가수'): SongBrief => ({ id: songId(n), title, artist });
const artist = (n: number, name = `가수 ${n}`): ArtistBrief => ({ id: artistId(n), name, genres: [] });

let api: FakeApi;
let picked: SongBrief[];
let heard: SongBrief[];
let likely: string[];
let input: HTMLInputElement;

function mount(noteFor: (id: string) => string = () => '', preview?: SearchOptions['preview']): void {
  document.body.innerHTML = '';
  picked = [];
  heard = [];
  likely = [];
  const el = createSearch({ api, noteFor, onPick: (s) => picked.push(s), onListen: (s) => heard.push(s), onLikely: (id) => likely.push(id), preview });
  document.body.append(el);
  input = el.querySelector('input')!;
  input.focus();
}
const type = (text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const key = (name: string, init: KeyboardEventInit = {}) => input.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const names = () => rows().map((r) => r.querySelector('.search-title')!.textContent);
const selected = () => rows().filter((r) => r.getAttribute('aria-selected') === 'true').map((r) => r.querySelector('.search-title')!.textContent);
const modes = () => api.calls.filter((c) => c.kind === 'search').map((c) => c.args[1]);
const empty = () => document.querySelector<HTMLElement>('.search-empty')!;

beforeEach(() => {
  vi.useFakeTimers();
  api = fakeApi();
  mount();
});
afterEach(() => vi.useRealTimers());

describe('when the server is asked', () => {
  it('stored songs 80 ms after the last key, the services 400 ms after, both together', async () => {
    type('supernova');
    await wait(LOCAL_DELAY_MS - 1);
    expect(modes()).toEqual([]);
    await wait(1);
    expect(modes()).toEqual(['local']);
    await wait(REMOTE_DELAY_MS - LOCAL_DELAY_MS - 1);
    expect(modes()).toEqual(['local']);
    await wait(1);
    expect(modes()).toEqual(['local', 'songs', 'artists']);
    expect(api.of('search')[1]!.args[0]).toBe('supernova');
  });

  it('every new key cancels what was started, and starts the waiting again', async () => {
    type('super');
    await wait(100);
    const first = api.of('search')[0]!;
    type('supern');
    expect(first.signal.aborted).toBe(true);
    await wait(LOCAL_DELAY_MS - 1);
    expect(modes()).toEqual(['local']);
    await wait(1);
    expect(modes()).toEqual(['local', 'local']);
    // The services were never asked about 'super'.
    await wait(1000);
    expect(api.of('search').filter((c) => c.args[0] === 'super').map((c) => c.args[1])).toEqual(['local']);
  });

  it('one letter asks only the stored songs; one Korean, Chinese or Japanese character asks all', async () => {
    expect([asksServices('a'), asksServices('ab'), asksServices('밤'), asksServices('夜'), asksServices('あ'), asksServices('ア'), asksServices('1')]).toEqual([false, true, true, true, true, true, false]);
    // Symbols, emoji and a lone jamo say nothing a service could search for.
    const nothing = ['!', '!!!', '???', '😀', '😀😀', '♥ ♥', '...', 'ㅂ', 'ㅂ!', 'a!', ' a ', '- -'];
    expect(nothing.filter(asksServices)).toEqual([]);
    const something = ['ㅂㅂ', 'ab', 'a b', '12', 'bts!', '!밤', '😀 夜', 'IU', 'ア!'];
    expect(something.filter((q) => !asksServices(q))).toEqual([]);
    type('a');
    await wait(1000);
    expect(modes()).toEqual(['local']);
    type('밤');
    await wait(1000);
    expect(modes()).toEqual(['local', 'local', 'songs', 'artists']);
  });

  it('symbols, emoji and a lone jamo ask the stored songs only, and end with the usual "nothing found"', async () => {
    for (const query of ['!!!', '😀😀', 'ㅂ', 'a!']) {
      type(query);
      await wait(1000);
    }
    expect(modes()).toEqual(['local', 'local', 'local', 'local']);
    expect(empty().textContent).toBe('찾는 노래가 없어요. 가수 이름을 함께 입력해 보세요.');
  });

  it('searches during Hangul composition too, but leaves Enter to the input method', async () => {
    api.handlers.search = () => ({ songs: [song(1)], artists: [] });
    type('ㅂ');
    input.dispatchEvent(new Event('compositionstart'));
    type('바');
    await wait(100);
    expect(modes()).toEqual(['local']);
    key('Enter', { isComposing: true });
    key('Enter', { keyCode: 229 });
    expect(picked).toEqual([]);
    key('Enter');
    expect(picked).toEqual([song(1)]);
  });

  it('closing the window cancels what is on its way', async () => {
    type('supernova');
    await wait(500);
    api.hold.add('search');
    type('supernovb');
    await wait(500);
    const open = api.open('search');
    expect(open).toHaveLength(3);
    key('Escape');
    expect(open.every((c) => c.signal.aborted)).toBe(true);
  });
});

describe('what is shown', () => {
  it('artists on top (at most 3) with the word 가수, songs below (at most 8)', async () => {
    api.handlers.search = () => ({ songs: Array.from({ length: 12 }, (_, i) => song(i)), artists: Array.from({ length: 5 }, (_, i) => artist(i)) });
    type('가수');
    await wait(500);
    expect(names()).toEqual(['가수 0', '가수 1', '가수 2', ...Array.from({ length: 8 }, (_, i) => `노래 ${i}`)]);
    expect(rows().slice(0, 3).every((r) => r.querySelector('.search-kind')?.textContent === '가수')).toBe(true);
    expect(rows()[3]!.querySelector('.search-kind')).toBeNull();
    expect(rows()[3]!.querySelector('.search-artist')!.textContent).toBe('가수');
  });

  it('titles and names are text, never HTML; notes stand beside the songs', async () => {
    mount((id) => (id === songId(1) ? '추천 중' : ''));
    api.handlers.search = () => ({ songs: [song(1, '<img src=x onerror=alert(1)>')], artists: [] });
    type('img');
    await wait(100);
    expect(document.querySelector('img')).toBeNull();
    expect(rows()[0]!.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(rows()[0]!.querySelector('.search-note')!.textContent).toBe('추천 중');
  });

  it('what the services found replaces the stored answer', async () => {
    api.handlers.search = (_q, mode) => (mode === 'local' ? { songs: [song(1)], artists: [] } : { songs: [song(2), song(1)], artists: [artist(1)] });
    type('no');
    await wait(100);
    expect(names()).toEqual(['노래 1']);
    await wait(400);
    expect(names()).toEqual(['가수 1', '노래 2', '노래 1']);
  });

  it('says that it is searching, then what to do when there is nothing', async () => {
    type('zzzz');
    expect(empty().textContent).toBe('찾고 있어요');
    expect(document.querySelector('.search-popup')!.hasAttribute('hidden')).toBe(false);
    await wait(100);
    expect(empty().textContent).toBe('찾고 있어요');
    await wait(400);
    expect(empty().textContent).toBe('찾는 노래가 없어요. 가수 이름을 함께 입력해 보세요.');
    expect(document.querySelector('[role="status"]')!.textContent).toBe('찾는 노래가 없어요. 가수 이름을 함께 입력해 보세요.');
  });

  it('keeps stored results and says nothing alarming when only the services fail; says so when everything fails', async () => {
    api.handlers.search = (_q, mode) => {
      if (mode !== 'local') throw offline;
      return { songs: [song(1)], artists: [] };
    };
    type('no');
    await wait(500);
    expect(names()).toEqual(['노래 1']);
    api.handlers.search = () => { throw offline; };
    type('xx');
    await wait(500);
    expect(rows()).toHaveLength(0);
    expect(empty().textContent).toBe('검색하지 못했어요. 서버가 실행 중인지 확인해 주세요.');
  });

  it('a server that answered with an error is not "not running": a neutral text', async () => {
    api.handlers.search = () => { throw { code: 'server', message: '서버에 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.' }; };
    type('xx');
    await wait(500);
    expect(empty().textContent).toBe('검색하지 못했어요. 잠시 뒤에 다시 시도해 주세요.');
    expect(document.querySelector('[role="status"]')!.textContent).toBe('검색하지 못했어요. 잠시 뒤에 다시 시도해 주세요.');
    // One answer that was an error among network failures is still not "offline".
    api.handlers.search = (_q, mode) => { throw mode === 'local' ? offline : { code: 'timeout', message: 'x' }; };
    type('yy');
    await wait(500);
    expect(empty().textContent).toBe('검색하지 못했어요. 잠시 뒤에 다시 시도해 주세요.');
  });

  it('a song without a known artist says so', async () => {
    api.handlers.search = () => ({ songs: [song(1, '곡', '[unknown]'), song(2, '곡2', ''), song(3, '곡3', 'IU')], artists: [] });
    type('no');
    await wait(500);
    expect(rows().map((r) => r.querySelector('.search-artist')!.textContent)).toEqual(['알 수 없는 가수', '알 수 없는 가수', 'IU']);
    key('Enter');
    expect(picked[0]!.artist).toBe('알 수 없는 가수');
  });

  it('shows a small line while more is coming', async () => {
    api.handlers.search = () => ({ songs: [song(1)], artists: [] });
    type('no');
    await wait(100);
    expect(document.querySelector('.search-more')!.hasAttribute('hidden')).toBe(false);
    await wait(400);
    expect(document.querySelector('.search-more')!.hasAttribute('hidden')).toBe(true);
  });
});

describe('the highlight', () => {
  it('stays on the item it is on when a late answer puts others above it', async () => {
    api.handlers.search = (_q, mode) => (mode === 'local' ? { songs: [song(1), song(2)], artists: [] } : { songs: [song(3), song(1), song(2)], artists: [artist(1)] });
    type('no');
    await wait(100);
    expect(selected()).toEqual(['노래 1']);
    await wait(400);
    expect(names()).toEqual(['가수 1', '노래 3', '노래 1', '노래 2']);
    expect(selected()).toEqual(['노래 1']);
    key('Enter');
    expect(picked).toEqual([song(1)]);
  });

  it('stays on an item that the user moved to', async () => {
    api.handlers.search = (_q, mode) => (mode === 'local' ? { songs: [song(1), song(2)], artists: [] } : { songs: [song(3), song(1), song(2)], artists: [] });
    type('no');
    await wait(100);
    key('ArrowDown');
    expect(selected()).toEqual(['노래 2']);
    await wait(400);
    expect(selected()).toEqual(['노래 2']);
    expect(input.getAttribute('aria-activedescendant')).toBe(rows().find((r) => r.getAttribute('aria-selected') === 'true')!.id);
  });

  it('goes to the first item when its item is no longer in the list', async () => {
    api.handlers.search = (_q, mode) => (mode === 'local' ? { songs: [song(1), song(2)], artists: [] } : { songs: [song(3), song(4)], artists: [] });
    type('no');
    await wait(100);
    key('ArrowDown');
    await wait(400);
    expect(names()).toEqual(['노래 3', '노래 4']);
    expect(selected()).toEqual(['노래 3']);
  });

  it('a new text starts at the first item again, even where the old item is still there', async () => {
    api.handlers.search = () => ({ songs: [song(1), song(2)], artists: [] });
    type('no');
    await wait(100);
    key('ArrowDown');
    expect(selected()).toEqual(['노래 2']);
    type('non');
    await wait(100);
    expect(selected()).toEqual(['노래 1']);
  });

  it('Enter takes what is highlighted at that moment, also while more is on its way', async () => {
    api.handlers.search = () => ({ songs: [song(1), song(2)], artists: [] });
    type('no');
    await wait(100);
    key('ArrowDown');
    key('Enter');
    expect(picked).toEqual([song(2)]);
    expect(input.value).toBe('');
    expect(document.querySelector('.search-popup')!.hasAttribute('hidden')).toBe(true);
  });

  it('an answer for an older text never changes the list of the new one', async () => {
    api.ignoreAbort = true;
    api.hold.add('search');
    type('ab');
    await wait(500);
    const old = api.open('search');
    type('abc');
    await wait(500);
    const [local] = api.open('search').filter((c) => !old.includes(c));
    local!.resolve({ songs: [song(7)], artists: [] });
    await flush();
    old.forEach((c) => c.resolve({ songs: [song(9)], artists: [] }));
    await flush();
    expect(names()).toEqual(['노래 7']);
  });

  it('arrows wrap around, and Escape clears an empty window', async () => {
    api.handlers.search = () => ({ songs: [song(1), song(2)], artists: [] });
    type('no');
    await wait(100);
    key('ArrowUp');
    expect(selected()).toEqual(['노래 2']);
    key('ArrowDown');
    expect(selected()).toEqual(['노래 1']);
    key('Escape');
    expect(input.value).toBe('no');
    key('Escape');
    expect(input.value).toBe('');
  });
});

describe('choosing an artist', () => {
  it('shows the top songs of the artist, keeps the name in the field, and picks one of them', async () => {
    api.handlers.search = (_q, mode) => (mode === 'local' ? { songs: [], artists: [artist(1, 'IU')] } : { songs: [song(1, '다른 노래')], artists: [artist(1, 'IU')] });
    api.handlers.artistSongs = () => Array.from({ length: 12 }, (_, i) => song(20 + i, `IU 노래 ${i}`, 'IU'));
    type('아이유');
    await wait(500);
    expect(names()).toEqual(['IU', '다른 노래']);
    expect(selected()).toEqual(['IU']);
    key('Enter');
    await flush();
    expect(api.of('artistSongs')[0]!.args[0]).toBe(artistId(1));
    expect(input.value).toBe('IU');
    expect(names()).toEqual(Array.from({ length: 10 }, (_, i) => `IU 노래 ${i}`));
    expect(selected()).toEqual(['IU 노래 0']);
    expect(picked).toEqual([]);
    key('ArrowDown');
    key('Enter');
    expect(picked).toEqual([song(21, 'IU 노래 1', 'IU')]);
    expect(input.value).toBe('');
  });

  it('says that it is searching meanwhile, and when the songs could not be fetched', async () => {
    api.handlers.search = () => ({ songs: [], artists: [artist(1, 'IU')] });
    type('iu');
    await wait(500);
    api.hold.add('artistSongs');
    key('Enter');
    expect(empty().textContent).toBe('찾고 있어요');
    api.open('artistSongs')[0]!.reject(offline);
    await flush();
    expect(empty().textContent).toBe('인기곡을 불러오지 못했어요.');
  });

  it('typing again leaves the songs of the artist and searches again; a late answer of the artist is dropped', async () => {
    api.handlers.search = () => ({ songs: [], artists: [artist(1, 'IU')] });
    type('iu');
    await wait(500);
    api.hold.add('artistSongs');
    api.ignoreAbort = true;
    key('Enter');
    const call = api.open('artistSongs')[0]!;
    type('iu x');
    expect(call.signal.aborted).toBe(true);
    call.resolve([song(5)]);
    await wait(500);
    expect(names()).toEqual(['IU']);
  });

  it('an AbortError is never shown as a failure', async () => {
    api.hold.add('search');
    type('ab');
    await wait(500);
    api.open('search').forEach((c) => c.reject(abortError()));
    await flush();
    expect(empty().textContent).toBe('찾고 있어요');
  });
});

describe('the two buttons of a song row', () => {
  const preview = () => {
    const pressed: string[] = [];
    return {
      pressed,
      button: () => {
        const b = document.createElement('button');
        b.className = 'preview-play';
        b.addEventListener('click', (e) => { e.stopPropagation(); pressed.push(b.dataset.id!); });
        return b;
      },
      assign: (b: HTMLButtonElement, s: SongBrief) => { b.dataset.id = s.id; },
    };
  };
  const heardButtons = () => [...document.querySelectorAll<HTMLElement>('.search-heard')];
  const plays = () => [...document.querySelectorAll<HTMLElement>('.search-popup .preview-play')];
  const isOpen = () => !document.querySelector('.search-popup')!.hasAttribute('hidden');
  const down = (el: Element) => el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));

  it('들었어요 hands the song over and closes the window; the row itself opens its page; ▶ does neither', async () => {
    const player = preview();
    mount(undefined, player);
    api.handlers.search = () => ({ songs: [song(1), song(2)], artists: [] });
    type('no');
    await wait(500);
    plays()[1]!.click();
    expect(player.pressed).toEqual([songId(2)]);
    expect([isOpen(), picked, heard]).toEqual([true, [], []]);
    expect(input.value).toBe('no');
    heardButtons()[1]!.click();
    expect([isOpen(), picked, heard]).toEqual([false, [], [song(2)]]);
    expect(input.value).toBe('');
    type('no');
    await wait(500);
    rows()[0]!.click();
    expect([isOpen(), picked, heard]).toEqual([false, [song(1)], [song(2)]]);
  });

  it('an option holds no button; the buttons beside it are out of the Tab order and hidden, and the field says where they are', async () => {
    mount(() => '들음', preview());
    api.handlers.search = () => ({ songs: [song(1)], artists: [artist(1)] });
    type('no');
    await wait(500);
    expect(document.querySelectorAll('[role="option"] button')).toHaveLength(0);
    const list = document.querySelector('[role="listbox"]')!;
    expect([...list.children].every((li) => li.getAttribute('role') === 'none')).toBe(true);
    for (const b of list.querySelectorAll('button')) {
      expect(b.getAttribute('tabindex')).toBe('-1');
      expect(b.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    expect(rows().map((r) => r.getAttribute('aria-label'))).toEqual(['가수 1, 가수', '노래 1, 가수, 들음']);
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe(SEARCH_TEXTS.how);
    // Only songs have them.
    expect([...list.children].map((li) => li.querySelector('.search-tools')!.hasAttribute('hidden'))).toEqual([true, false]);
    expect(document.getElementById(input.getAttribute('aria-activedescendant')!)).toBe(rows()[0]);
  });

  it('the songs of an artist have them too', async () => {
    api.handlers.search = () => ({ songs: [], artists: [artist(1, 'IU')] });
    api.handlers.artistSongs = () => [song(21, 'IU 노래', 'IU')];
    type('iu');
    await wait(500);
    key('Enter');
    await flush();
    heardButtons()[0]!.click();
    expect(heard).toEqual([song(21, 'IU 노래', 'IU')]);
  });

  it('a late answer that puts another song under the finger: the press counts for neither', async () => {
    const player = preview();
    mount(undefined, player);
    api.handlers.search = (_q, mode) => ({ songs: mode === 'local' ? [song(1)] : [song(2), song(1)], artists: [] });
    type('no');
    await wait(100);
    for (const button of [heardButtons, plays, rows]) {
      type('no');
      await wait(100);
      const el = button()[0]!;
      down(el);
      await wait(400);
      expect(names()).toEqual(['노래 2', '노래 1']);
      el.click();
      expect([isOpen(), picked, heard, player.pressed]).toEqual([true, [], [], []]);
      key('Escape');
      key('Escape');
      await flush();
    }
    // The next press counts again.
    type('no');
    await wait(500);
    down(heardButtons()[0]!);
    heardButtons()[0]!.click();
    expect(heard).toEqual([song(2)]);
  });
});

describe('a slow service', () => {
  const more = () => document.querySelector<HTMLElement>('.search-more')!;
  const status = () => document.querySelector('[role="status"]')!.textContent;
  /** The stored songs answer at once, the services when the test says so. */
  async function slow(local: SongBrief[]): Promise<void> {
    api.hold.add('search');
    type('no');
    await wait(REMOTE_DELAY_MS);
    api.of('search')[0]!.resolve({ songs: local, artists: [] });
    await flush();
  }
  const answer = async (at: number, value: { songs: SongBrief[]; artists: ArtistBrief[] }) => {
    api.of('search')[at]!.resolve(value);
    await flush();
  };

  it('with rows there is only the small line, and it ends without an error', async () => {
    await slow([song(1)]);
    expect([empty().hidden, more().hidden, more().textContent]).toEqual([true, false, '더 찾는 중']);
    await wait(MORE_MS);
    expect([empty().hidden, more().hidden]).toEqual([true, true]);
    expect(names()).toEqual(['노래 1']);
    await answer(1, { songs: [song(2)], artists: [] });
    expect(names()).toEqual(['노래 1', '노래 2']);
    expect(more().hidden).toBe(true);
  });

  it('without rows the waiting text stays', async () => {
    await slow([]);
    await wait(MORE_MS + 1000);
    expect([empty().hidden, empty().textContent, more().hidden]).toEqual([false, '찾고 있어요', true]);
  });

  it('late answers go below: the rows, the chosen one and the scroll stay', async () => {
    await slow([song(1), song(2)]);
    key('ArrowDown');
    await wait(SETTLE_MS);
    const scrolled = vi.fn();
    rows().forEach((row) => { row.parentElement!.scrollIntoView = scrolled; });
    await answer(1, { songs: [song(3), song(2)], artists: [] });
    await answer(2, { songs: [], artists: [artist(1)] });
    expect(names()).toEqual(['노래 1', '노래 2', '노래 3', '가수 1']);
    expect(selected()).toEqual(['노래 2']);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('a full list still takes a few late ones', async () => {
    await slow(Array.from({ length: 8 }, (_, i) => song(i)));
    await wait(SETTLE_MS);
    await answer(1, { songs: Array.from({ length: 8 }, (_, i) => song(20 + i)), artists: [] });
    expect(names()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 20, 21, 22, 23].map((n) => `노래 ${n}`));
  });

  it('a screen reader hears the count when the rows are fixed and at the end, nothing between', async () => {
    await slow([song(1)]);
    expect(status()).toBe('찾고 있어요');
    await wait(SETTLE_MS);
    expect(status()).toBe('검색 결과 노래 1곡');
    await answer(1, { songs: [song(1), song(2)], artists: [] });
    await wait(MORE_MS);
    expect(status()).toBe('검색 결과 노래 1곡');
    await answer(2, { songs: [], artists: [] });
    expect(status()).toBe('검색 결과 노래 2곡');
  });

  it('a new text starts over', async () => {
    await slow([song(1)]);
    await wait(MORE_MS);
    type('non');
    await wait(REMOTE_DELAY_MS);
    api.of('search')[3]!.resolve({ songs: [song(5)], artists: [] });
    await flush();
    expect(names()).toEqual(['노래 5']);
    expect(more().hidden).toBe(false);
  });
});

describe('the song that is probably picked', () => {
  const answer = (songs: SongBrief[], artists: ArtistBrief[] = []) => ({ songs, artists });
  const over = (el: Element, pointerType = 'mouse') => el.dispatchEvent(Object.assign(new Event('pointerover', { bubbles: true }), { pointerType }));

  it('is the first song once the services have named theirs, told once per search', async () => {
    api.hold.add('search');
    type('supernova');
    await wait(500);
    const open = (mode: string) => api.open('search').find((c) => c.args[1] === mode)!;
    open('local').resolve(answer([song(1)]));
    await flush();
    expect(likely).toEqual([]);
    open('songs').resolve(answer([song(2), song(1)]));
    await flush();
    open('artists').resolve(answer([]));
    await flush();
    expect(likely).toEqual([songId(2)]);
  });

  it('is nothing while an artist stands first', async () => {
    api.handlers.search = () => answer([song(1)], [artist(1)]);
    type('supernova');
    await wait(500);
    expect(rows()[0]!.textContent).toContain('가수 1');
    expect(likely).toEqual([]);
  });

  it('is the one that the mouse or the arrow keys rest on, or that is pressed; not one they only pass', async () => {
    api.handlers.search = () => answer([song(1), song(2), song(3)]);
    type('supernova');
    await wait(500);
    likely = [];
    over(rows()[1]!);
    await wait(REST_MS - 1);
    over(rows()[2]!);
    await wait(REST_MS);
    expect(likely).toEqual([songId(3)]);
    over(rows()[0]!, 'touch');
    await wait(REST_MS);
    expect(likely).toHaveLength(1);
    key('ArrowDown');
    await wait(REST_MS);
    expect(likely).toEqual([songId(3), songId(2)]);
    rows()[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(likely.at(-1)).toBe(songId(1));
    over(rows()[1]!);
    key('Escape');
    await wait(1000);
    expect(likely).toHaveLength(3);
  });
});
