// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Recap, RecapRow } from '../src/core/recap';
import { createRecapView, RECAP_TEXTS, recapRows } from '../src/ui/recap';
import { $, all, byText, EVIL, flush, S, startSignedUp } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const row = (key: string, label: string, sub: string | null, count: number, share: number): RecapRow => ({ key, label, sub, count, share });
/** The hand example of core-recap.test.ts. */
const example: Recap = {
  total: 7, counted: 6,
  songs: [row('b1', 'B1', 'Beta', 2, 2 / 6), row('a1', 'A1', 'Alpha', 2, 2 / 6), row('u1', 'U1', '[unknown]', 1, 1 / 6), row('a2', 'A2', 'Alpha, Beta', 1, 1 / 6)],
  artists: [row('ar-beta', 'Beta', null, 3, 0.5), row('ar-alpha', 'Alpha', null, 3, 0.5)],
  genres: [row('jazz', '재즈', null, 3, 0.6), row('rock', '록', null, 2, 0.4)],
  eras: [row('2010s', '2010년대', null, 3, 0.6), row('1990s', '90년대', null, 2, 0.4)],
  albums: [],
};

const dialog = () => $<HTMLDialogElement>('dialog.recap');
const fire = (name: string, key?: string) => dialog().dispatchEvent(key ? new KeyboardEvent(name, { key, bubbles: true, cancelable: true }) : new Event(name, { cancelable: true }));
const mount = (read: () => Recap, returnTo: () => HTMLElement | null = () => null) => {
  document.body.innerHTML = '';
  const view = createRecapView({ read, returnTo });
  document.body.append(view.el);
  return view;
};
const heading = () => $('.rc-heading').textContent;
const spoken = () => all('.rc-list > li .sr-only').map((s) => s.textContent);
const kindButton = (name: string) => all('.rc-switch button').find((b) => b.textContent === name)!;

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('recapRows', () => {
  it('speaks rank, name and value', () => {
    const artists = recapRows(example, 'artists');
    expect(artists[0]).toMatchObject({ rank: 1, spoken: '1위 Beta 3번', width: 100 });
    expect(recapRows(example, 'songs')[0]!.spoken).toBe('1위 B1, Beta 2번');
    const genres = recapRows(example, 'genres');
    expect(genres.map((g) => g.value)).toEqual(['60%', '40%']);
    expect(genres[0]!.spoken).toBe('1위 재즈 60퍼센트');
    expect(recapRows(example, 'eras')[0]!.label).toBe('2010년대');
  });
});

describe('the recap view', () => {
  it('switches kinds and shows ordered lists', () => {
    const view = mount(() => example);
    view.open();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(kindButton('가수'));
    expect(kindButton('가수').getAttribute('aria-pressed')).toBe('true');
    expect(heading()).toBe('가수 Top 10');
    expect(all('.rc-list > li')).toHaveLength(2);
    expect(spoken()[0]).toBe('1위 Beta 3번');
    kindButton('장르').click();
    expect(heading()).toBe('장르 Top 10');
    expect($('.rc-note').hidden).toBe(false);
    expect(kindButton('가수').getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the empty and the partial states', () => {
    const none: Recap = { total: 0, counted: 0, artists: [], songs: [], genres: [], eras: [], albums: [] };
    let current = none;
    const view = mount(() => current);
    view.open();
    expect($('.rc-empty').hidden).toBe(false);
    expect($('.rc-list').hidden).toBe(true);
    expect($('.rc-lead').textContent).toBe(RECAP_TEXTS.empty);
    view.close();
    current = example;
    view.open();
    expect($('.rc-lead').textContent).toBe(RECAP_TEXTS.partial(6, 7));
    kindButton('앨범').click();
    expect($('.rc-empty').textContent).toBe(RECAP_TEXTS.none.albums);
    expect($('.rc-list').hidden).toBe(true);
    expect($('.rc-note').hidden).toBe(true);
  });

  it('closes with Escape and gives the focus back', () => {
    const back = document.createElement('button');
    document.body.append(back);
    const view = mount(() => example, () => back);
    document.body.append(back);
    view.open();
    fire('cancel');
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(back);
    view.open();
    fire('keydown', 'Escape');
    expect(view.isOpen).toBe(false);
  });

  it('shows titles as text, never as HTML', () => {
    const view = mount(() => ({ ...example, songs: [row('e', EVIL, EVIL, 1, 1)] }));
    view.open();
    kindButton('노래').click();
    expect(document.querySelector('.rc-list img')).toBeNull();
    expect($('.rc-title').textContent).toBe(EVIL);
  });

  it('redraws on refresh only while open', () => {
    let current = example;
    const view = mount(() => current);
    view.refresh();
    expect(all('.rc-list > li')).toHaveLength(0);
    view.open();
    current = { ...example, artists: [row('only', 'Only', null, 1, 1)] };
    view.refresh();
    expect(spoken()).toEqual(['1위 Only 1번']);
  });
});

describe('the recap in the app', () => {
  it('opens from the profile menu with the listens of this tab', async () => {
    await startSignedUp([S.s07, S.s08]);
    $('.avatar').click();
    byText('리캡 보기').click();
    await flush();
    expect(dialog().hasAttribute('open')).toBe(true);
    kindButton('노래').click();
    expect(spoken()).toEqual(['1위 곡 s08, 가수 1번', '2위 곡 s07, 가수 1번']);
    kindButton('가수').click();
    expect(spoken()).toEqual(['1위 가수 2번']);
    kindButton('앨범').click();
    expect($('.rc-empty').textContent).toBe(RECAP_TEXTS.none.albums);
    fire('cancel');
    expect(document.activeElement).toBe($('.avatar'));
  });

  it('the menu keeps its order', async () => {
    await startSignedUp();
    $('.avatar').click();
    expect(all('[role="menuitem"]').map((b) => b.textContent)).toEqual(
      ['내 취향 보기', '들은 기록 가져오기', '음악 플랫폼 · YouTube', '리캡 보기', '취향 다시 고르기', '기록 지우기', '프로필 삭제', '자세히']);
  });
});
