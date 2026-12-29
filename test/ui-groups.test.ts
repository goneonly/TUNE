// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import songsJson from './fixtures/songs.json';
import { GENRES } from '../src/core/genres';
import type { GenreGroup } from '../src/core/groups';
import { DEFAULT_SETTINGS, type Dataset } from '../src/core/types';
import { createGroupLayer, GROUP_COLORS, GROUPS_KEY, groupsOfScene, readGroupsOn, writeGroupsOn } from '../src/ui/groups';
import { buildScene } from '../src/ui/select';
import { $, all, byText, card, fakeApi, poolFor, press, S, save, settle, start, startSignedUp } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const tap = async (el: Element) => {
  press(el);
  await settle();
};
const group = (genre: GenreGroup['genre'], ids: string[], at: { x: number; y: number }[]): GenreGroup => ({
  genre, ids, circles: at.map((p) => ({ ...p, r: 33 })), top: { x: at[0]!.x, y: at[0]!.y - 33 },
});
const kpop = group('kpop', ['a', 'b', 'c'], [{ x: 100, y: 100 }, { x: 140, y: 100 }, { x: 180, y: 100 }]);
const jazz = group('jazz', ['d', 'e', 'f'], [{ x: 400, y: 300 }, { x: 440, y: 300 }, { x: 480, y: 300 }]);
const transforms = () => all('.card').map((c) => [c.dataset.key, c.getAttribute('transform')]);
/** The jazz tag on every song, so that the pool has a genre. */
const jazzApi = () => {
  const api = fakeApi();
  api.handlers.pool = (req) => {
    const p = poolFor(req);
    p.songs = p.songs.map((s) => ({ ...s, tags: [{ name: 'jazz', count: 5 }] }));
    return p;
  };
  return api;
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the group layer', () => {
  it('is decoration behind everything', () => {
    const { el } = createGroupLayer();
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.getAttribute('pointer-events')).toBe('none');
  });

  it('draws one tinted group per cluster and one name each', () => {
    const layer = createGroupLayer();
    layer.set([kpop, jazz], { width: 904, height: 687 });
    const groups = [...layer.el.querySelectorAll('.genre-group')];
    expect(groups.map((g) => g.getAttribute('fill'))).toEqual([GROUP_COLORS.kpop.fill, GROUP_COLORS.jazz.fill]);
    expect(groups.map((g) => g.querySelectorAll('circle').length)).toEqual([3, 3]);
    const names = [...layer.el.querySelectorAll('.genre-label')];
    expect(names.map((n) => n.textContent)).toEqual(['K-pop', '재즈']);
    expect(names.map((n) => n.getAttribute('fill'))).toEqual([GROUP_COLORS.kpop.text, GROUP_COLORS.jazz.text]);
    expect(layer.el.querySelector('.label')).toBeNull();
  });

  it('skips a name that would cover another', () => {
    const layer = createGroupLayer();
    layer.set([kpop, { ...jazz, top: kpop.top }], { width: 904, height: 687 });
    expect([...layer.el.querySelectorAll('.genre-label')].map((n) => n.textContent)).toEqual(['K-pop']);
  });

  it('follows the zoom and keeps the names\' size', () => {
    const layer = createGroupLayer();
    layer.set([kpop], { width: 904, height: 687 });
    layer.follow({ x: 10, y: 20, k: 2 });
    expect(layer.el.getAttribute('transform')).toBe('translate(10.00,20.00) scale(2.0000)');
    expect(layer.el.querySelector('.genre-label')!.getAttribute('transform')).toMatch(/scale\(0\.5000\)$/);
    layer.set([], { width: 904, height: 687 });
    expect(layer.el.querySelectorAll('.genre-group, .genre-label')).toHaveLength(0);
  });

  it('hides at once and shows again', () => {
    const layer = createGroupLayer();
    layer.hide();
    expect(layer.el.hasAttribute('data-moving')).toBe(true);
    layer.show();
    expect(layer.el.hasAttribute('data-moving')).toBe(false);
  });
});

describe('the colours and the setting', () => {
  it('has a colour per genre, no red, and readable names', () => {
    expect(Object.keys(GROUP_COLORS).sort()).toEqual(GENRES.map((g) => g.id).sort());
    for (const { fill, text } of Object.values(GROUP_COLORS)) {
      expect(['#fa233b', '#d90f28', '#ef6f7e']).not.toContain(fill.toLowerCase());
      expect(['#fa233b', '#d90f28', '#ef6f7e']).not.toContain(text.toLowerCase());
      expect(1.05 / (luminance(text) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('is on unless switched off, and survives a browser that refuses storage', () => {
    const store = () => window.localStorage;
    expect(readGroupsOn(store)).toBe(true);
    writeGroupsOn(store, false);
    expect(localStorage.getItem(GROUPS_KEY)).toBe('off');
    expect(readGroupsOn(store)).toBe(false);
    writeGroupsOn(store, true);
    expect(localStorage.getItem(GROUPS_KEY)).toBeNull();
    const refusing = () => { throw new Error('no storage'); };
    expect(readGroupsOn(refusing)).toBe(true);
    expect(() => writeGroupsOn(refusing, false)).not.toThrow();
  });
});

describe('the areas in a real scene', () => {
  it('never move a song', async () => {
    const actual = await vi.importActual<typeof import('../src/core/index')>('../src/core/index');
    const rec = actual.createRecommender(songsJson as unknown as Dataset);
    const result = rec.recommend({ genres: { jazz: 2, rock: 1 }, artists: {}, eras: [] }, [], DEFAULT_SETTINGS);
    const view = { width: 904, height: 687 };
    const scene = buildScene(result, [], view);
    const before = scene.nodes.map((n) => [n.id, n.x, n.y]);
    const groups = groupsOfScene(scene, rec.songs);
    expect(scene.nodes.map((n) => [n.id, n.x, n.y])).toEqual(before);
    expect(buildScene(result, [], view).nodes.map((n) => [n.id, n.x, n.y])).toEqual(before);
    expect(groups.length).toBeGreaterThan(0);
    const mains = actual.mainGenres(rec.songs);
    const drawn = new Set(scene.nodes.map((n) => n.id));
    for (const g of groups) {
      expect(g.ids.length).toBeGreaterThanOrEqual(3);
      for (const id of g.ids) {
        expect(drawn.has(id)).toBe(true);
        expect(id).not.toBe('@me');
        expect(mains.get(id)).toBe(g.genre);
      }
    }
  });
});

describe('the areas in the app', () => {
  it('draws the layer first and switches it', async () => {
    await startSignedUp();
    expect($('svg.tree').firstElementChild!.classList.contains('genre-groups')).toBe(true);
    const toggle = byText('장르 영역');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    const before = transforms();
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('tune:groups')).toBe('off');
    expect(all('.genre-group')).toHaveLength(0);
    expect(transforms()).toEqual(before);
    await start();
    expect(byText('장르 영역').getAttribute('aria-pressed')).toBe('false');
    byText('장르 영역').click();
    expect(localStorage.getItem('tune:groups')).toBeNull();
  });

  it('with genres, areas appear and the songs stay where they were', async () => {
    save({});
    await start(true, jazzApi());
    expect(all('.genre-group[data-genre="jazz"]').length).toBeGreaterThan(0);
    expect(all('.genre-label').map((l) => l.textContent)).toContain('재즈');
    const before = transforms();
    byText('장르 영역').click();
    expect(all('.genre-group')).toHaveLength(0);
    expect(transforms()).toEqual(before);
  });

  it('is hidden while the songs move and back after', async () => {
    vi.useFakeTimers();
    await startSignedUp([], false, jazzApi());
    await tap(card(S.s07));
    expect($('.genre-groups').hasAttribute('data-moving')).toBe(true);
    vi.advanceTimersByTime(2000);
    expect($('.genre-groups').hasAttribute('data-moving')).toBe(false);
  });

  it('lists the genres in the legend', async () => {
    await startSignedUp();
    byText('표시 설명').click();
    const items = all('#legend .legend-genres li');
    expect(items).toHaveLength(GENRES.length);
    expect(items[0]!.textContent).toBe('K-pop');
  });
});
