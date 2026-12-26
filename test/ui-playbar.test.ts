// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createPlayBar, formatTime, PLAYBAR_TEXTS } from '../src/ui/playbar';

describe('play bar (mock)', () => {
  it('shows the empty placeholder in a labelled region', () => {
    const { el } = createPlayBar();
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-label')).toBe('재생 바 (준비 중)');
    expect(el.textContent).toContain('재생 중인 곡 없음');
    expect(el.textContent).toContain('미리듣기 연결 준비 중');
    expect(el.textContent).toContain('0:00');
    expect(el.textContent).toContain('0:10');
  });

  it('has only disabled controls that the keyboard skips', () => {
    const { el } = createPlayBar();
    document.body.append(el);
    const buttons = [...el.querySelectorAll('button')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(
      [PLAYBAR_TEXTS.previous, PLAYBAR_TEXTS.play, PLAYBAR_TEXTS.next, PLAYBAR_TEXTS.volume]);
    for (const b of buttons) {
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(b.tabIndex).toBe(-1);
      b.focus();
    }
    el.remove();
  });

  it('keeps a small interface for later', () => {
    const bar = createPlayBar();
    bar.setTrack({ title: 'Dynamite', artist: 'BTS' });
    bar.setProgress(3.4, 10);
    expect(bar.el.dataset.state).toBe('track');
    expect(bar.el.textContent).toContain('Dynamite');
    expect(bar.el.textContent).toContain('0:03');
    bar.setTrack(null);
    expect(bar.el.textContent).toContain('재생 중인 곡 없음');
    expect(formatTime(75)).toBe('1:15');
  });
});
