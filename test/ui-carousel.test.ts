// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '../src/core/types';
import { albumText, createFinalPick, FINAL_TEXTS } from '../src/ui/carousel';
import { coverSvg, coverUrl } from '../src/ui/cover';
import type { PlatformId } from '../src/ui/platform';
import { $, all, flush, IDS, startSignedUp, stored } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const mk = (n: number, extra: Partial<Song> = {}): Song => ({
  id: `song-${n}`, title: `노래 ${n}`, artist: `가수 ${n}`, region: 'KR', releaseDate: null, tagOnly: false, tags: [],
  artists: [{ id: `a${n}`, name: `가수 ${n}` }], ...extra,
});
const SONGS = [
  mk(1, { album: 'Love Yourself', releaseDate: '2018-05-18' }),
  mk(2, { releaseDate: '2001' }),
  mk(3, { album: 'Only Album' }),
  mk(4, { album: '  ', releaseDate: null }),
  mk(5, { artist: '' }),
];

let platform: PlatformId = 'youtube';
function setup(songs: Song[] = SONGS) {
  document.body.innerHTML = '';
  const pick = createFinalPick({ platform: () => platform });
  const outside = document.createElement('button');
  outside.textContent = 'outside';
  document.body.append(outside, pick.button, pick.el);
  pick.update(songs);
  return { pick };
}
const realCards = () => all('.fp-track button.fp-card');
const key = (el: Element, k: string, shift = false) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
const pointer = (type: string, el: Element, x: number) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, button: 0 });
  Object.assign(e, { pointerId: 1, pointerType: 'mouse' });
  el.dispatchEvent(e);
};

beforeEach(() => {
  platform = 'youtube';
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('final pick: the view', () => {
  it('the heading names the chosen category and goes back without one', () => {
    const { pick } = setup();
    const five = SONGS.slice(0, 5);
    pick.update(five, '재즈');
    pick.button.click();
    expect($('.final-pick h2').textContent).toBe('재즈 추천');
    pick.update(five);
    expect($('.final-pick h2').textContent).toBe('나를 위한 추천');
  });

  it('the button opens it with heading and platform note, Escape and 닫기 close it, focus goes back', () => {
    const { pick } = setup();
    expect(pick.button.textContent).toBe('최종 선택');
    expect(pick.button.disabled).toBe(false);
    pick.button.focus();
    pick.button.click();
    expect(pick.isOpen).toBe(true);
    expect($('.final-pick h2').textContent).toBe('나를 위한 추천');
    expect($('.fp-note').textContent).toBe('YouTube에서 열려요');
    expect(document.activeElement).toBe($('.fp-close'));
    key(document.activeElement!, 'Escape');
    expect(pick.isOpen).toBe(false);
    expect(document.activeElement).toBe(pick.button);
    pick.button.click();
    $<HTMLButtonElement>('.fp-close').click();
    expect(pick.isOpen).toBe(false);
    expect(document.activeElement).toBe(pick.button);
  });

  it('is disabled without recommendations, and an open view closes when they are gone', () => {
    const { pick } = setup([]);
    expect(pick.button.disabled).toBe(true);
    pick.open();
    expect(pick.isOpen).toBe(false);
    pick.update(SONGS);
    pick.open();
    expect(pick.isOpen).toBe(true);
    pick.update([]);
    expect(pick.isOpen).toBe(false);
    expect(pick.button.disabled).toBe(true);
  });

  it('only one copy is reachable: real cards are buttons in rank order, the copies are hidden and not focusable', () => {
    const { pick } = setup();
    pick.open();
    expect(realCards()).toHaveLength(5);
    expect(realCards().map((c) => c.getAttribute('aria-label')!.split(' ')[0])).toEqual(['1위', '2위', '3위', '4위', '5위']);
    const clones = all('.fp-track > li[data-clone]');
    expect(clones.length).toBeGreaterThanOrEqual(10);
    expect(clones.length % 5).toBe(0);
    for (const li of clones) {
      expect(li.getAttribute('aria-hidden')).toBe('true');
      expect(li.querySelector('button, [tabindex], a')).toBeNull();
    }
    expect(all('.fp-track li:not([data-clone])')).toHaveLength(5);
  });

  it('Tab stays inside (닫기 and the five cards), arrows move card by card and go round', () => {
    const { pick } = setup();
    pick.open();
    const order: string[] = [];
    for (let i = 0; i < 7; i++) {
      key(document.activeElement!, 'Tab');
      order.push((document.activeElement as HTMLElement).getAttribute('aria-label')?.split(' ')[0] ?? document.activeElement!.textContent!);
    }
    expect(order).toEqual(['1위', '2위', '3위', '4위', '5위', '닫기', '1위']);
    key(document.activeElement!, 'Tab', true);
    expect(document.activeElement!.textContent).toBe('닫기');
    realCards()[0]!.focus();
    key(document.activeElement!, 'ArrowRight');
    expect(document.activeElement).toBe(realCards()[1]);
    key(document.activeElement!, 'ArrowLeft');
    key(document.activeElement!, 'ArrowLeft');
    expect(document.activeElement).toBe(realCards()[4]);
    key(document.activeElement!, 'ArrowRight');
    expect(document.activeElement).toBe(realCards()[0]);
  });

  it('cards show the title, artist on the left and album (year) on the right, with fallbacks', () => {
    const { pick } = setup();
    pick.open();
    const text = (sel: string) => realCards().map((c) => c.querySelector(sel)!.textContent);
    expect(text('.fp-title')).toEqual(['노래 1', '노래 2', '노래 3', '노래 4', '노래 5']);
    expect(text('.fp-artist')).toEqual(['가수 1', '가수 2', '가수 3', '가수 4', '알 수 없는 가수']);
    expect(text('.fp-album').map((t) => t!.replace(/\u00a0/g, ' '))).toEqual(['Love Yourself (2018)', '(2001)', 'Only Album', '앨범 정보 없음', '앨범 정보 없음']);
    // The year is its own part, so a long album name is cut short before the year is.
    expect(realCards()[0]!.querySelector('.fp-album-name')!.textContent).toBe('Love Yourself');
    expect(realCards()[0]!.querySelector('.fp-year')!.textContent).toBe('\u00a0(2018)');
    expect(realCards()[1]!.querySelector('.fp-year')).toBeNull();
    expect(text('.fp-rank')).toEqual(['1', '2', '3', '4', '5']);
    expect(realCards()[0]!.getAttribute('aria-label')).toBe('1위 노래 1, 가수 1, Love Yourself (2018)');
    expect(albumText({ album: null, releaseDate: '1999-01-01' })).toBe('(1999)');
  });

  it('titles are text, never HTML', () => {
    const { pick } = setup([mk(1, { title: '<img src=x onerror=alert(1)>' })]);
    pick.open();
    expect(document.querySelector('.fp-track img:not(.fp-art)')).toBeNull();
    expect(realCards()[0]!.querySelector('.fp-title')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('a click opens the song on YouTube in a new tab; it works on the copies too', () => {
    const spy = vi.spyOn(window, 'open').mockReturnValue(null);
    const { pick } = setup();
    pick.open();
    realCards()[0]!.click();
    expect(spy).toHaveBeenCalledWith(`https://www.youtube.com/results?search_query=${encodeURIComponent('가수 1 노래 1')}`, '_blank', 'noopener,noreferrer');
    $('.fp-track li[data-clone] .fp-card[data-index="2"]').click();
    expect(spy).toHaveBeenLastCalledWith(`https://www.youtube.com/results?search_query=${encodeURIComponent('가수 3 노래 3')}`, '_blank', 'noopener,noreferrer');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('a press that ends a drag does not open', () => {
    const spy = vi.spyOn(window, 'open').mockReturnValue(null);
    const { pick } = setup();
    pick.open();
    const viewport = $('.fp-viewport');
    const before = $('.fp-track').style.transform;
    pointer('pointerdown', realCards()[1]!, 300);
    pointer('pointermove', realCards()[1]!, 260);
    pointer('pointermove', realCards()[1]!, 200);
    expect(viewport.hasAttribute('data-dragging')).toBe(true);
    expect($('.fp-track').style.transform).not.toBe(before);
    pointer('pointerup', realCards()[1]!, 200);
    realCards()[1]!.click();
    expect(spy).not.toHaveBeenCalled();
    // A short wobble is still a press.
    pointer('pointerdown', realCards()[1]!, 300);
    pointer('pointermove', realCards()[1]!, 303);
    pointer('pointerup', realCards()[1]!, 303);
    realCards()[1]!.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('a platform that is not ready says so and opens nothing', () => {
    const spy = vi.spyOn(window, 'open').mockReturnValue(null);
    platform = 'spotify';
    const { pick } = setup();
    pick.open();
    realCards()[0]!.click();
    expect(spy).not.toHaveBeenCalled();
    expect($('.fp-message').textContent).toBe(FINAL_TEXTS.notReady);
  });

  it('new recommendations replace the cards while it is open', () => {
    const { pick } = setup();
    pick.open();
    pick.update([mk(9), mk(8)]);
    expect(pick.isOpen).toBe(true);
    expect(realCards().map((c) => c.querySelector('.fp-title')!.textContent)).toEqual(['노래 9', '노래 8']);
  });
});

describe('final pick: the cover', () => {
  it('is the same for the same id, differs between ids, and is a soft grey-blue picture', () => {
    expect(coverSvg('a')).toBe(coverSvg('a'));
    expect(coverSvg('a')).not.toBe(coverSvg('b'));
    expect(coverUrl('a').startsWith('data:image/svg+xml')).toBe(true);
    const hues = ['a', 'b', 'c', 'd', 'e'].map((id) => Number(/hsl\((\d+)/.exec(coverSvg(id))![1]));
    for (const hue of hues) expect(hue).toBeGreaterThanOrEqual(200);
    for (const hue of hues) expect(hue).toBeLessThanOrEqual(240);
  });
});

describe('final pick in the app', () => {
  it('shows the new formula\'s five recommendations in rank order and does not record a listen', async () => {
    await startSignedUp();
    const spy = vi.spyOn(window, 'open').mockReturnValue(null);
    const button = $<HTMLButtonElement>('.final-pick-button');
    expect(button.closest('.tree-frame')).not.toBeNull();
    expect(button.disabled).toBe(false);
    button.click();
    expect(realCards().map((c) => c.dataset.index)).toEqual(['0', '1', '2', '3', '4']);
    expect(realCards().map((c) => c.querySelector('.fp-title')!.textContent)).toEqual(['곡 s00', '<img src=x onerror=alert(1)>', '곡 s02', '곡 s03', '곡 s04']);
    realCards()[0]!.click();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(stored().history).toEqual([]);
    key(document.activeElement!, 'Escape');
    expect(document.activeElement).toBe(button);
  });

  it('the button is disabled when there is nothing to recommend', async () => {
    await startSignedUp([...IDS]);
    await flush();
    expect($<HTMLButtonElement>('.final-pick-button').disabled).toBe(true);
  });
});
