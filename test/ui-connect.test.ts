// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLATFORMS } from '../src/ui/connect';
import { $, all, byText, flush, startSignedUp } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const dialog = () => $<HTMLDialogElement>('dialog.connect');
const openConnect = async () => {
  $('.avatar').click();
  byText('연동하기').click();
  await flush();
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('연동하기 (placeholder)', () => {
  it('sits right after 내 취향 보기 and opens the dialog with the 닫기 button focused', async () => {
    await startSignedUp();
    expect(all('[role="menuitem"]').map((b) => b.textContent).slice(0, 2)).toEqual(['내 취향 보기', '연동하기']);
    expect(dialog().hasAttribute('open')).toBe(false);
    await openConnect();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect($('#connect-title').textContent).toBe('음악 플랫폼 연동');
    expect($('#connect-text').textContent).toBe('들은 기록을 가져와 추천에 반영하는 기능을 준비하고 있어요.');
    expect(document.activeElement!.textContent).toBe('닫기');
  });

  it('shows 10 grey tiles that are disabled, are no controls and send no request', async () => {
    const api = await startSignedUp();
    const before = [api.calls.length, api.warmed.length];
    const fetchSpy = vi.fn(() => Promise.reject(new Error('no network')));
    vi.stubGlobal('fetch', fetchSpy);
    await openConnect();
    const tiles = all('dialog.connect .platform');
    expect(tiles.map((t) => t.querySelector('.platform-name')!.textContent)).toEqual(
      ['Apple Music', 'Spotify', 'YouTube Music', '멜론', '지니', 'FLO', '벅스', 'Deezer', 'Last.fm', 'ListenBrainz']);
    expect(tiles).toHaveLength(PLATFORMS.length);
    for (const t of tiles) {
      expect(t.getAttribute('aria-disabled')).toBe('true');
      expect(t.textContent).toContain('준비 중');
      expect(t.querySelector('button, a, input, [tabindex]')).toBeNull();
      expect(t.hasAttribute('tabindex')).toBe(false);
      expect(t.querySelector('img')).toBeNull();
      t.click();
    }
    await flush();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect([api.calls.length, api.warmed.length]).toEqual(before);
    expect(dialog().hasAttribute('open')).toBe(true);
    // The only control is 닫기, and Tab keeps the focus on it.
    expect(all('dialog.connect button').map((b) => b.textContent)).toEqual(['닫기']);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement!.textContent).toBe('닫기');
  });

  it('Escape closes it and returns the focus to the profile button', async () => {
    await startSignedUp();
    await openConnect();
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe($('.avatar'));
  });

  it('닫기 and a press on the backdrop close it too', async () => {
    await startSignedUp();
    await openConnect();
    byText('닫기').click();
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe($('.avatar'));
    await openConnect();
    dialog().dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0 }));
    expect(dialog().hasAttribute('open')).toBe(false);
  });
});
