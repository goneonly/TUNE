// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlayBar, formatTime, liftAbove, MESSAGE_MS, PLAYBAR_TEXTS, type PlayBarView } from '../src/ui/playbar';

const EMPTY: PlayBarView = { track: null, state: 'empty', seconds: 0, first: null, canPrevious: false, canNext: false };
const PLAYING: PlayBarView = {
  track: { title: 'Dynamite', artist: 'BTS', art: '/api/cover/x?size=250' },
  state: 'playing', seconds: 3.4, first: 'Dynamite', canPrevious: true, canNext: false,
};
const noop = { onToggle: () => {}, onPrevious: () => {}, onNext: () => {} };
const buttons = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('button')];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('play bar', () => {
  it('shows the empty bar in a labelled region, with ▶ for the first recommendation', () => {
    const { el, update } = createPlayBar(noop);
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-label')).toBe('재생 바');
    expect(el.textContent).toContain('재생 중인 곡 없음');
    expect(el.textContent).toContain('▶를 누르면 추천 곡을 10초 들려줘요');
    expect(el.textContent).toContain('0:00');
    expect(el.textContent).toContain('0:10');
    update({ ...EMPTY, first: 'Dynamite' });
    const [previous, play, next] = buttons(el);
    expect(play!.getAttribute('aria-label')).toBe("'Dynamite' 10초 미리듣기");
    expect(play!.hasAttribute('aria-disabled')).toBe(false);
    expect(play!.getAttribute('aria-pressed')).toBe('false');
    expect(previous!.getAttribute('aria-disabled')).toBe('true');
    expect(next!.getAttribute('aria-disabled')).toBe('true');
    update({ ...EMPTY, first: null });
    expect(play!.getAttribute('aria-label')).toBe('미리듣기할 곡이 없어요');
    expect(play!.getAttribute('aria-disabled')).toBe('true');
  });

  it('has no volume control, and no button is taken out of the Tab order', () => {
    const { el } = createPlayBar(noop);
    expect(el.querySelector('.pb-volume')).toBeNull();
    const all = buttons(el);
    expect(all.map((b) => b.getAttribute('aria-label'))).toEqual([PLAYBAR_TEXTS.previous, PLAYBAR_TEXTS.nothing, PLAYBAR_TEXTS.next]);
    for (const b of all) expect(b.hasAttribute('tabindex')).toBe(false);
  });

  it('shows the song, the progress and ■ while it plays', () => {
    const { el, update } = createPlayBar(noop);
    update(PLAYING);
    expect(el.textContent).toContain('Dynamite');
    expect(el.textContent).toContain('BTS');
    expect(el.textContent).toContain('0:03');
    expect(el.querySelector<HTMLElement>('.pb-fill')!.style.width).toBe('34%');
    expect(el.dataset.state).toBe('playing');
    const [previous, play, next] = buttons(el);
    expect(play!.getAttribute('aria-label')).toBe('미리듣기 멈추기');
    expect(play!.getAttribute('aria-pressed')).toBe('true');
    expect(previous!.hasAttribute('aria-disabled')).toBe(false);
    expect(next!.getAttribute('aria-disabled')).toBe('true');
    expect(el.querySelector<HTMLElement>('.pb-art')!.style.backgroundImage).toContain('/api/cover/x');
    expect(el.hasAttribute('aria-busy')).toBe(false);
    update({ ...PLAYING, state: 'loading', seconds: 0 });
    expect(el.getAttribute('aria-busy')).toBe('true');
  });

  it('calls back only from buttons that are on', () => {
    const [onToggle, onPrevious, onNext] = [vi.fn(), vi.fn(), vi.fn()];
    const { el, update } = createPlayBar({ onToggle, onPrevious, onNext });
    update({ ...EMPTY, first: null });
    for (const b of buttons(el)) b.click();
    expect([onToggle, onPrevious, onNext].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    update({ ...PLAYING, canNext: true });
    for (const b of buttons(el)) b.click();
    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('shows a message for a few seconds, and a new preview replaces it', () => {
    vi.useFakeTimers();
    const { el, message, update } = createPlayBar(noop);
    const sub = () => el.querySelector('.pb-sub')!.textContent;
    message('미리듣기가 없어요');
    expect(sub()).toBe('미리듣기가 없어요');
    expect(el.hasAttribute('data-message')).toBe(true);
    vi.advanceTimersByTime(MESSAGE_MS - 1);
    expect(sub()).toBe('미리듣기가 없어요');
    vi.advanceTimersByTime(1);
    expect(sub()).toBe(PLAYBAR_TEXTS.emptyHint);
    expect(el.hasAttribute('data-message')).toBe(false);
    message('미리듣기를 불러오지 못했어요.');
    update(PLAYING);
    expect(sub()).toBe('BTS');
    expect(el.hasAttribute('data-message')).toBe(false);
  });

  it('keeps the focus on ▶ when it turns into ■', () => {
    const { el, update } = createPlayBar(noop);
    document.body.append(el);
    update({ ...EMPTY, first: 'Dynamite' });
    const play = buttons(el)[1]!;
    play.focus();
    expect(document.activeElement).toBe(play);
    update(PLAYING);
    expect(document.activeElement).toBe(play);
    expect(buttons(el)[1]).toBe(play);
  });

  it('lifts the notices above the bar while it is in view', () => {
    let saved: (entries: unknown[]) => void = () => {};
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (entries: unknown[]) => void) { saved = cb; }
      observe() {}
      disconnect() {}
    });
    const [bar, target] = [document.createElement('div'), document.createElement('div')];
    liftAbove(bar, target);
    saved([{ isIntersecting: true, intersectionRect: { height: 40 } }]);
    expect(target.style.getPropertyValue('--playbar-lift')).toBe('48px');
    saved([{ isIntersecting: false, intersectionRect: { height: 0 } }]);
    expect(target.style.getPropertyValue('--playbar-lift')).toBe('0px');
    vi.stubGlobal('IntersectionObserver', undefined);
    expect(() => liftAbove(bar, document.createElement('div'))).not.toThrow();
  });

  it('formats times', () => {
    expect(formatTime(75)).toBe('1:15');
    expect(formatTime(-3)).toBe('0:00');
  });
});
