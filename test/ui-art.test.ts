// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '../src/core/types';
import { addCover, coverSrc, lengthText, songFacts } from '../src/ui/art';
import { createFinalPick } from '../src/ui/carousel';
import { createSearch, LOCAL_DELAY_MS } from '../src/ui/search';
import { tile } from '../src/ui/tile';
import { fakeApi, songId, wait } from './ui-stub';

const mk = (n: number, extra: Partial<Song> = {}): Song => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, title: `노래 ${n}`, artist: `가수 ${n}`, region: 'KR', releaseDate: null,
  tagOnly: false, tags: [], artists: [{ id: `a${n}`, name: `가수 ${n}` }], ...extra,
});

describe('art: covers over the generated pictures', () => {
  it('adds a lazy, decorative cover from our own server only for cover: true', () => {
    const host = tile('x', true);
    const img = host.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/api/cover/x?size=250');
    expect(img.alt).toBe('');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('decoding')).toBe('async');
    expect(img.hasAttribute('data-loading')).toBe(true);
    expect(host.classList.contains('has-cover')).toBe(true);
    expect(tile('x').querySelector('img')).toBeNull();
    expect(tile('x', false).querySelector('img')).toBeNull();
    expect(addCover(document.createElement('span'), { id: 'y' }, 500).children).toHaveLength(0);
    expect(coverSrc('a/b', 500)).toBe('/api/cover/a%2Fb?size=500');
  });

  it('fades in on load and leaves only the placeholder on error', () => {
    const host = tile('x', true);
    const gradient = host.style.getPropertyValue('--from');
    const img = host.querySelector('img')!;
    img.dispatchEvent(new Event('load'));
    expect(img.hasAttribute('data-loading')).toBe(false);

    const broken = tile('z', true);
    broken.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(broken.querySelector('img')).toBeNull();
    expect(broken.classList.contains('tile')).toBe(true);
    expect(gradient).not.toBe('');
  });

  it('puts a 500 px cover on a final-pick card under the rank badge, and keeps the wave picture', () => {
    document.body.innerHTML = '';
    const pick = createFinalPick({ platform: () => 'youtube' });
    document.body.append(pick.button, pick.el);
    pick.update([mk(1, { cover: true }), mk(2)]);
    pick.open();
    const [first, second] = [...document.querySelectorAll<HTMLElement>('.fp-track button.fp-card')];
    const box = first!.querySelector('.fp-art-box')!;
    expect(box.querySelector('.fp-art')).not.toBeNull();
    // The small one, which the list has already, shows until the large one on top of it has come.
    expect([...box.querySelectorAll('.cover-art')].map((img) => img.getAttribute('src'))).toEqual([250, 500].map((size) => `/api/cover/${mk(1).id}?size=${size}`));
    expect(box.lastElementChild!.classList.contains('fp-rank')).toBe(true);
    expect(second!.querySelector('.cover-art')).toBeNull();
    expect(second!.querySelector('.fp-art')).not.toBeNull();
    pick.close(false);
  });

  it('gives search rows a small tile with the cover when there is one', async () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = '';
      const api = fakeApi();
      api.handlers.search = () => ({ songs: [{ id: songId(1), title: 'A', artist: 'x', cover: true }, { id: songId(2), title: 'B', artist: 'y' }], artists: [] });
      const el = createSearch({ api, noteFor: () => '', onPick: () => {}, onListen: () => {} });
      document.body.append(el);
      const input = el.querySelector('input')!;
      input.focus();
      input.value = 'a';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(LOCAL_DELAY_MS + 1);
      const rows = [...document.querySelectorAll('[role="option"]')];
      expect(rows[0]!.querySelector('.search-tile .cover-art')?.getAttribute('src')).toBe(`/api/cover/${songId(1)}?size=250`);
      expect(rows[1]!.querySelector('.search-tile')).not.toBeNull();
      expect(rows[1]!.querySelector('.cover-art')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes the length and the album line of the detail panel', () => {
    expect(lengthText(185_000)).toBe('3:05');
    expect(lengthText(59_600)).toBe('1:00');
    expect(lengthText(null)).toBe('');
    expect(lengthText(0)).toBe('');
    expect(songFacts({ album: 'Armageddon', releaseDate: '2024-05-27', lengthMs: 178_000 })).toBe('Armageddon (2024) · 2:58');
    expect(songFacts({ album: null, releaseDate: '1997', lengthMs: null })).toBe('1997');
    expect(songFacts({ album: ' ', releaseDate: null })).toBe('');
  });
});

afterEach(() => { document.body.innerHTML = ''; });
