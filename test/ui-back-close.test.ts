// @vitest-environment jsdom
/** 최종 선택 and the back button of the browser: one history entry while it is open, none after. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Song } from '../src/core/types';
import { createFinalPick } from '../src/ui/carousel';

const songs = [1, 2, 3, 4, 5].map((n): Song => ({
  id: `song-${n}`, title: `노래 ${n}`, artist: '가수', region: 'KR', releaseDate: null, tagOnly: false, tags: [], artists: [{ id: 'a', name: '가수' }], cover: true,
}));
/** Several short waits one after another: a busy computer that is late with one timer is not late with the steps of the history alone. */
const later = async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 5)); };
const ours = () => (history.state as { view?: string } | null)?.view === 'final-pick';
const setup = () => {
  document.body.innerHTML = '';
  const pick = createFinalPick({ platform: () => 'youtube' });
  document.body.append(pick.button, pick.el);
  pick.update(songs);
  return pick;
};
beforeEach(async () => {
  await later();
  history.pushState(null, '');
});

it('back closes the view and forward opens it again', async () => {
  const pick = setup();
  const before = history.length;
  pick.button.click();
  expect([ours(), history.length]).toEqual([true, before + 1]);
  history.back();
  await later();
  expect([pick.isOpen, ours()]).toEqual([false, false]);
  history.forward();
  await later();
  expect([pick.isOpen, ours(), history.length]).toEqual([true, true, before + 1]);
  pick.close();
  await later();
  expect(ours()).toBe(false);
});

it.each(['닫기', 'an empty list'])('closed by %s it leaves no entry, however often', async (how) => {
  const pick = setup();
  const before = history.length;
  for (let i = 0; i < 4; i++) {
    pick.button.click();
    if (how === '닫기') pick.close();
    else pick.update([]);
    await later();
    expect([pick.isOpen, ours()]).toEqual([false, false]);
    pick.update(songs);
  }
  expect(history.length).toBe(before + 1);
});

it('opened again at once it keeps exactly one entry', async () => {
  const pick = setup();
  pick.button.click();
  pick.close();
  pick.button.click();
  await later();
  expect([pick.isOpen, ours()]).toEqual([true, true]);
  history.back();
  await later();
  expect([pick.isOpen, ours()]).toEqual([false, false]);
});

it('after a reload with the view open the entry goes too', async () => {
  history.pushState({ view: 'final-pick' }, '');
  const back = vi.spyOn(history, 'back');
  const pick = setup();
  await later();
  expect(back).toHaveBeenCalledTimes(1);
  expect([pick.isOpen, ours()]).toEqual([false, false]);
  back.mockRestore();
});

it('a card shows the small cover of the list until the large one has come', () => {
  setup().button.click();
  const covers = [...document.querySelectorAll('button.fp-card')[0]!.querySelectorAll('.cover-art')].map((img) => img.getAttribute('src'));
  expect(covers).toEqual(['/api/cover/song-1?size=250', '/api/cover/song-1?size=500']);
});
