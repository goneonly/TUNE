// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolRequest } from '../src/api/types';
import type { Profile } from '../src/ui/profile';
import { currentPlatform } from '../src/ui/platform-menu';
import { load, STORAGE_KEY } from '../src/ui/storage';
import { $, all, byText, flush, PROFILE, save, start, startSignedUp, stored } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

/** Spotify can be made available for one test, to see a real change of platform. Everything else is the real platform.ts. */
const spotify = vi.hoisted(() => ({ on: false }));
vi.mock('../src/ui/platform', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/ui/platform')>();
  const list = real.MUSIC_PLATFORMS.map((p) => (p.id === 'spotify'
    ? Object.defineProperty({ ...p }, 'available', { get: () => spotify.on, enumerable: true }) : p));
  return {
    ...real,
    MUSIC_PLATFORMS: list,
    cleanPlatform: (value: unknown) => list.find((p) => p.id === value && p.available)?.id ?? real.DEFAULT_PLATFORM,
  };
});

const dialog = () => $<HTMLDialogElement>('dialog.platform-dialog');
const tiles = () => all('dialog.platform-dialog [role="radio"]');
const tile = (name: string) => tiles().find((t) => t.querySelector('.platform-name')!.textContent === name)!;
const menuRow = () => all('[role="menuitem"]').find((b) => b.textContent!.startsWith('음악 플랫폼'))!;
const key = (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const live = () => $('#app > .sr-only[role="status"]').textContent!.trim();
const openPlatforms = async () => {
  $('.avatar').click();
  menuRow().click();
  await flush();
};
const { platform: _, ...OLD_PROFILE } = PROFILE;

beforeEach(() => {
  localStorage.clear();
  spotify.on = false;
});
afterEach(() => vi.unstubAllGlobals());

describe('the platform in the profile', () => {
  it('is YouTube by default, and for a profile saved before there was a choice', () => {
    expect(currentPlatform(null)).toBe('youtube');
    expect(currentPlatform(PROFILE)).toBe('youtube');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, profile: OLD_PROFILE, history: [], settings: {} }));
    const loaded = load(() => localStorage);
    expect(loaded.status).toBe('ok');
    expect(loaded.migrated).toBe(false);
    expect(loaded.profile!.platform).toBe('youtube');
  });

  it('falls back to YouTube for a platform that is not available yet', () => {
    save({ profile: { ...PROFILE, platform: 'melon' } });
    expect(load(() => localStorage).profile!.platform).toBe('youtube');
  });
});

describe('음악 플랫폼 in the profile menu', () => {
  it('sits after 들은 기록 가져오기 and shows the current platform', async () => {
    save({ profile: OLD_PROFILE });
    await start();
    const texts = all('[role="menuitem"]').map((b) => b.textContent);
    expect(texts.indexOf('음악 플랫폼 · YouTube')).toBe(texts.indexOf('들은 기록 가져오기') + 1);
    expect(menuRow().querySelector('.menu-sub')!.textContent).toBe(' · YouTube');
  });

  it('opens 음악 플랫폼 선택 with YouTube chosen and focused, and every other platform grey and not choosable', async () => {
    const api = await startSignedUp();
    await openPlatforms();
    expect(dialog().hasAttribute('open')).toBe(true);
    expect($('#platform-title').textContent).toBe('음악 플랫폼 선택');
    expect($('#platform-text').textContent).toBe('‘최종 선택’에서 카드를 누르면 노래가 이 플랫폼에서 열려요.');
    expect($('dialog.platform-dialog [role="radiogroup"]').getAttribute('aria-labelledby')).toBe('platform-title');
    expect(tiles().map((t) => t.querySelector('.platform-name')!.textContent)).toEqual(
      ['YouTube', 'Apple Music', 'Spotify', 'YouTube Music', '멜론', '지니', 'FLO', '벅스']);
    expect(document.activeElement).toBe(tile('YouTube'));
    expect(tile('YouTube').getAttribute('aria-checked')).toBe('true');
    expect(tile('YouTube').hasAttribute('aria-disabled')).toBe(false);
    const before = api.calls.length;
    for (const t of tiles().slice(1)) {
      expect(t.getAttribute('aria-disabled')).toBe('true');
      expect(t.getAttribute('aria-checked')).toBe('false');
      expect(t.getAttribute('tabindex')).toBe('-1');
      expect(t.textContent).toContain('준비 중');
      t.click();
    }
    await flush();
    expect(tile('YouTube').getAttribute('aria-checked')).toBe('true');
    expect(stored().profile.platform).toBe('youtube');
    expect(api.calls.length).toBe(before);
    expect(dialog().hasAttribute('open')).toBe(true);
  });

  it('saves a choice at once, says so, and keeps it after a reload', async () => {
    save({ profile: OLD_PROFILE });
    await start();
    expect(stored().profile).not.toHaveProperty('platform');
    await openPlatforms();
    tile('YouTube').click();
    expect(stored().profile.platform).toBe('youtube');
    expect(live()).toBe('이제 YouTube에서 열려요.');

    spotify.on = true;
    tile('Spotify').click();
    expect(tile('Spotify').getAttribute('aria-checked')).toBe('true');
    expect(stored().profile.platform).toBe('spotify');
    expect(live()).toBe('이제 Spotify에서 열려요.');
    expect(menuRow().textContent).toBe('음악 플랫폼 · Spotify');

    await start();
    expect(menuRow().textContent).toBe('음악 플랫폼 · Spotify');
    await openPlatforms();
    expect(tile('Spotify').getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(tile('Spotify'));
  });

  it('is kept when the taste is chosen again', async () => {
    spotify.on = true;
    save({ profile: { ...PROFILE, platform: 'spotify' } });
    await start();
    $('.avatar').click();
    byText('취향 다시 고르기').click();
    await flush();
    // Through the remaining questions to the end.
    for (const text of ['계속', '계속', '취향 저장']) {
      byText(text).click();
      await flush();
    }
    expect((stored().profile as Profile).platform).toBe('spotify');
  });

  it('is never sent to the server', async () => {
    spotify.on = true;
    save({ profile: { ...PROFILE, platform: 'spotify' } });
    const api = await start();
    const requests = api.of('pool').map((c) => c.args[0] as PoolRequest);
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(Object.keys(request).sort()).toEqual(['history', 'taste']);
      expect(Object.keys(request.taste).sort()).toEqual(['artists', 'eras', 'genres']);
      expect(JSON.stringify(request)).not.toContain('spotify');
    }
  });
});

describe('keyboard', () => {
  it('arrow keys move over the available platforms only and choose as they move', async () => {
    spotify.on = true;
    await startSignedUp();
    await openPlatforms();
    expect(document.activeElement).toBe(tile('YouTube'));
    key('ArrowRight');
    // Apple Music is skipped: it is not available.
    expect(document.activeElement).toBe(tile('Spotify'));
    expect(stored().profile.platform).toBe('spotify');
    key('ArrowRight');
    expect(document.activeElement).toBe(tile('YouTube'));
    key('ArrowLeft');
    expect(document.activeElement).toBe(tile('Spotify'));
    key('Home');
    expect(document.activeElement).toBe(tile('YouTube'));
    expect(stored().profile.platform).toBe('youtube');
    expect(tiles().filter((t) => t.getAttribute('tabindex') === '0')).toEqual([tile('YouTube')]);
  });

  it('with only YouTube available the arrows stay on it and repeat nothing', async () => {
    await startSignedUp();
    await openPlatforms();
    const said = live();
    key('ArrowDown');
    key('End');
    expect(document.activeElement).toBe(tile('YouTube'));
    expect(live()).toBe(said);
  });

  it('Escape, 닫기 and the backdrop close it, and the focus goes back to the profile button', async () => {
    await startSignedUp();
    await openPlatforms();
    key('Escape');
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe($('.avatar'));
    await openPlatforms();
    byText('닫기').click();
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe($('.avatar'));
    await openPlatforms();
    dialog().dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0 }));
    expect(dialog().hasAttribute('open')).toBe(false);
  });
});
