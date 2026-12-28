// @vitest-environment jsdom
// Adjusting the five recommendations: 위로, 아래로, 빼기 and 되돌리기 (live catalog docs 14).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, ME, type Feedback, type Result } from '../src/core/types';
import { createPanel } from '../src/ui/panel';
import { $, all, byText, card, flush, IDS, lastRecommender, press, PROFILE, S, save, settle, start, startSignedUp } from './ui-stub';
import { STORAGE_KEY } from '../src/ui/storage';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id);
const tool = (id: string, kind: 'up' | 'down' | 'remove') =>
  $<HTMLButtonElement>(`.recommendations > .recs .rec-tool[data-tool="${kind}"][data-id="${id}"]`);
const feedback = () => (JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { feedback?: Feedback }).feedback ?? { removed: [], moves: [] };
const live = () => $('#app > .sr-only[aria-live]').textContent ?? '';
const focused = () => document.activeElement as HTMLElement;
const openMenu = async (item: string) => { $('.avatar').click(); byText(item).click(); if (item === '기록 지우기') byText(item).click(); await flush(); };

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the buttons of a recommendation row', () => {
  it('every row has 위로, 아래로 and 빼기 with Korean names; the ends are aria-disabled but stay reachable', async () => {
    await startSignedUp();
    expect(rows()).toEqual(IDS.slice(0, 5));
    const first = all('.recommendations > .recs > li')[0]!;
    expect([...first.querySelectorAll('.rec-tool')].map((b) => b.getAttribute('aria-label')))
      .toEqual(["'곡 s00' 한 칸 위로", "'곡 s00' 한 칸 아래로", "'곡 s00' 추천에서 빼기"]);
    expect(first.querySelector('.rec-tools')!.getAttribute('role')).toBe('group');
    expect(first.querySelector('.rec-tools')!.getAttribute('aria-label')).toBe("'곡 s00' 순서 조정");
    for (const b of all('.rec-tool')) {
      expect(b.tagName).toBe('BUTTON');
      expect(b.getAttribute('type')).toBe('button');
      expect(b.hasAttribute('tabindex')).toBe(false);
      expect(b.hasAttribute('disabled')).toBe(false);
      expect(b.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    }
    expect(tool(S.s00, 'up').getAttribute('aria-disabled')).toBe('true');
    expect(tool(S.s04, 'down').getAttribute('aria-disabled')).toBe('true');
    expect(tool(S.s02, 'up').hasAttribute('aria-disabled')).toBe(false);
    // An outside title is only text, also in the names of the buttons.
    expect(tool(S.s01, 'remove').getAttribute('aria-label')).toBe("'<img src=x onerror=alert(1)>' 추천에서 빼기");
    expect(document.querySelector('img[src="x"]')).toBeNull();
    // Pressing a disabled end does nothing.
    tool(S.s00, 'up').click();
    expect(rows()).toEqual(IDS.slice(0, 5));
    expect(feedback()).toEqual({ removed: [], moves: [] });
  });

  it('위로 moves the song, recalculates at once, saves the move, and the focus follows the song (keyboard)', async () => {
    await startSignedUp();
    const calls = vi.mocked(lastRecommender().recommend).mock.calls.length;
    tool(S.s03, 'up').focus();
    tool(S.s03, 'up').click(); // what Enter or Space on a focused button does
    expect(rows()).toEqual([S.s00, S.s01, S.s03, S.s02, S.s04]);
    expect(vi.mocked(lastRecommender().recommend).mock.calls.length).toBe(calls + 1);
    expect(feedback().moves).toEqual([{ id: S.s03, from: 4, to: 3, at: expect.any(Number), other: S.s02, after: null }]);
    expect(focused()).toBe(tool(S.s03, 'up'));
    expect(live()).toContain("'곡 s03' 지금 3위예요.");
    // Pressing again and again carries it to the top, where 위로 turns off with the focus still on it.
    focused().click();
    focused().click();
    expect(rows()).toEqual([S.s03, S.s00, S.s01, S.s02, S.s04]);
    expect(focused()).toBe(tool(S.s03, 'up'));
    expect(focused().getAttribute('aria-disabled')).toBe('true');
    expect(all('.recommendations > .recs .rank').map((r) => r.textContent)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('아래로 right after 위로 on the same pair undoes it instead of adding a record', async () => {
    await startSignedUp();
    tool(S.s01, 'up').click();
    expect(rows()).toEqual([S.s01, S.s00, S.s02, S.s03, S.s04]);
    tool(S.s01, 'down').click();
    expect(rows()).toEqual(IDS.slice(0, 5));
    expect(feedback().moves).toEqual([]);
  });

  it('the comparison and the final-pick cards have no buttons', async () => {
    await startSignedUp([S.s07]);
    byText('옛 공식과 비교').click();
    await flush();
    expect(all('.columns .rec-tool')).toEqual([]);
    expect(all('.columns .rec-row').length).toBeGreaterThan(0);
    byText('추천 5곡').click();
    await flush();
    expect(all('.recommendations > .recs .rec-tool')).toHaveLength(15);
    expect(document.querySelectorAll('.fp-overlay .rec-tool, .fp-card button.rec-tool')).toHaveLength(0);
  });
});

describe('빼기 and 되돌리기', () => {
  it('a removed song leaves the list, the next one comes in, and the focus goes to the row in its place', async () => {
    await startSignedUp();
    tool(S.s02, 'remove').click();
    expect(rows()).toEqual([S.s00, S.s01, S.s03, S.s04, S.s05]);
    expect(feedback().removed).toEqual([S.s02]);
    expect(focused()).toBe(tool(S.s03, 'remove'));
    expect($('.notice').hidden).toBe(false);
    expect($('.notice span').textContent).toBe("'곡 s02' 추천에서 뺐어요.");
    expect(live()).toContain('5초 안에 되돌릴 수 있어요');
    expect(card(S.s02).dataset.look).not.toBe('rec');
  });

  it('되돌리기 within 5 seconds puts it back; after that the notice goes and the removal stays', async () => {
    vi.useFakeTimers();
    await startSignedUp();
    tool(S.s02, 'remove').click();
    byText('되돌리기').click();
    expect(rows()).toEqual(IDS.slice(0, 5));
    expect(feedback().removed).toEqual([]);
    expect(focused()).toBe(tool(S.s02, 'remove'));
    expect(live()).toContain("'곡 s02' 다시 추천에 넣었어요.");
    tool(S.s00, 'remove').click();
    vi.advanceTimersByTime(5001);
    expect($('.notice').hidden).toBe(true);
    expect(feedback().removed).toEqual([S.s00]);
    expect(rows()).not.toContain(S.s00);
  });

  it('a removed song stays away after a reload, and a song listened to after all is no longer removed', async () => {
    await startSignedUp();
    tool(S.s02, 'remove').click();
    tool(S.s00, 'down').click();
    await start();
    expect(rows()).toEqual([S.s01, S.s00, S.s03, S.s04, S.s05]);
    expect(feedback()).toMatchObject({ removed: [S.s02], moves: [{ id: S.s00, other: S.s01 }] });
    press(card(S.s02));
    await flush();
    expect(feedback().removed).toEqual([]);
    expect((JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { history: string[] }).history).toEqual([S.s02]);
  });

  it('data saved before there were adjustments still opens, with all five', async () => {
    save({ history: [S.s07] });
    await start();
    expect(rows()).toHaveLength(5);
    expect(all('.recommendations > .recs .rec-tool')).toHaveLength(15);
  });

  it('기록 지우기 clears the adjustments too, and its 되돌리기 brings both back', async () => {
    await startSignedUp([S.s07]);
    tool(S.s00, 'remove').click();
    await openMenu('기록 지우기');
    expect(feedback()).toEqual({ removed: [], moves: [] });
    expect($('.notice span').textContent).toBe('기록과 추천 조정을 지웠어요.');
    expect(rows()).toContain(S.s00);
    byText('되돌리기').click();
    await flush();
    expect(feedback().removed).toEqual([S.s00]);
    expect(rows()).not.toContain(S.s00);
  });

  it('with only adjustments and no listens, 기록 지우기 still has something to clear', async () => {
    await startSignedUp();
    tool(S.s01, 'remove').click();
    await openMenu('기록 지우기');
    expect($('.notice span').textContent).toBe('기록과 추천 조정을 지웠어요.');
    expect(rows()).toEqual(IDS.slice(0, 5));
  });

  it('sends only the ids of removed songs to the server, never the moves', async () => {
    const api = await startSignedUp([S.s07]);
    expect(api.of('pool').at(-1)!.args[0]).not.toHaveProperty('removed');
    tool(S.s00, 'remove').click();
    tool(S.s02, 'up').click();
    press(card(S.s09));
    await settle();
    const sent = JSON.stringify(api.calls.map((c) => c.args));
    expect(sent).not.toContain('moves');
    expect(api.of('pool').at(-1)!.args[0]).toEqual({ taste: expect.anything(), history: [S.s07, S.s09], removed: [S.s00] });
  });
});

describe('the score breakdown', () => {
  const id = IDS[0]!;
  const result = (feedbackEffect: Result['recommendations'][number]['breakdown'] extends infer B ? B extends { feedback?: infer F } ? F : never : never): Result => ({
    root: ME, tasteSongs: [], tasteWeight: 1,
    tree: new Map([[ME, { id: ME, parent: null, strength: 1, depth: 0, weight: 0, tagOnlyLink: false, origin: null }],
      [id, { id, parent: ME, strength: 1, depth: 1, weight: 1, tagOnlyLink: false, origin: 'taste' }]]),
    recommendations: [{
      id, rank: 1, score: 0.7, breakdown: {
        link: { kind: 'me', parent: ME, weight: 1 }, tasteMultiplier: 1.4, walk: { from: '@feedback', value: 0.1 },
        combined: { value: 0.2, shares: [{ from: '@feedback', share: 0.6 }, { from: ME, share: 0.4 }] },
        diversity: { relevance: 0.7, penalty: 0, similarTo: null, finalScore: 0.7 }, feedback: feedbackEffect,
      },
    }],
  });
  const show = (r: Result) => {
    document.body.innerHTML = '';
    const panel = createPanel({
      song: (x) => ({ id: x, title: `곡 ${x.slice(-2)}`, artist: '가수' }),
      onSelect() {}, onBack() {}, onMe() {}, onRetake() {}, onFormula() {}, onCompare() {}, onListen() {}, onSetting() {}, onSettingDone() {},
    });
    document.body.append(panel.el);
    panel.update({ page: 'song', profile: PROFILE, history: [], compare: false, formula: 'new', results: { new: r, old: null }, selected: id, settings: DEFAULT_SETTINGS, degraded: false });
  };

  it('says in one sentence when a chosen small genre has few songs, and only then', () => {
    const r = result({ tasteMultiplierBefore: 1.5, seedShare: 0, penalty: 1, manualOrder: false });
    const note = (more: object) => {
      document.body.innerHTML = '';
      const panel = createPanel({
        song: (x) => ({ id: x, title: x, artist: '가수' }),
        onSelect() {}, onBack() {}, onMe() {}, onRetake() {}, onFormula() {}, onCompare() {}, onListen() {}, onSetting() {}, onSettingDone() {},
      });
      document.body.append(panel.el);
      panel.update({ page: 'list', profile: PROFILE, history: [], compare: false, formula: 'new', results: { new: r, old: null }, selected: null, settings: DEFAULT_SETTINGS, degraded: false, ...more });
      const el = $('.few-small');
      return el.hidden ? null : el.textContent;
    };
    const few = [{ small: 'ska', big: 'reggae' }];
    expect(note({ few })).toBe('스카 노래가 아직 적어서 가까운 레게 노래도 함께 추천했어요.');
    expect(note({ few: [...few, { small: 'dub', big: 'reggae' }] })).toBe('스카·덥 노래가 아직 적어서 가까운 레게 노래도 함께 추천했어요.');
    expect(note({ few: [] })).toBeNull();
    expect(note({})).toBeNull();
    expect(note({ few, category: '재즈' })).toBeNull();
  });

  it('adds 피드백 반영 with what changed, and names the moved-up start', () => {
    show(result({ tasteMultiplierBefore: 1.5, seedShare: 0.6, penalty: 0.9, manualOrder: true }));
    const steps = all('.steps > li');
    expect(steps).toHaveLength(6);
    const last = steps[5]!.textContent!;
    expect(last).toContain('피드백 반영');
    expect(last).toContain('×1.50에서 ×1.40');
    expect(last).toContain('60%는 위로 올린 곡에서');
    expect(last).toContain('×0.90');
    expect(last).toContain('직접 정한 순서');
    expect($('.why-main').textContent).toContain('위로 올린 곡');
  });

  it('leaves the step out when no change shows', () => {
    show(result({ tasteMultiplierBefore: 1.4001, seedShare: 0, penalty: 1, manualOrder: false }));
    expect(all('.steps > li')).toHaveLength(5);
  });
});
