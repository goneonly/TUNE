// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { STORAGE_KEY } from '../src/ui/storage';
import { $, all, byText, card, EVIL, fakeApi, IDS, lastRecommender, looks, poolFor, press, PROFILE, S, save, settle, start, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

/** Presses and lets the pool of a listen arrive. */
const tap = async (el: Element) => {
  press(el);
  await settle();
};
const click = async (el: HTMLElement) => {
  el.click();
  await settle();
};
const openMenu = async (item: string) => { $('.avatar').click(); await click(byText(item)); if (item === '기록 지우기' && byText(item)) await click(byText(item)); };
const rows = () => all('.recommendations > .recs .rec-row').map((b) => b.dataset.id);
const slide = (key: string, value: string) => {
  const slider = $<HTMLInputElement>(`#setting-${key}`);
  slider.value = value;
  slider.dispatchEvent(new Event('input'));
};
const place = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(id).getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
const send = (type: string, el: EventTarget, [x, y]: [number, number]) =>
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('pressing songs', () => {
  it('without any listen there are already 5 recommendations around me', async () => {
    await startSignedUp();
    expect(looks('me')).toEqual([ME]);
    expect(looks('rec').sort()).toEqual(IDS.slice(0, 5));
    expect(rows()).toEqual(IDS.slice(0, 5));
    expect($('.count').textContent).toBe('들은 기록 0');
  });

  it('red explains without recording, grey is recorded and becomes the latest, black opens its page', async () => {
    await startSignedUp();
    await tap(card(S.s03));
    expect($('.details h2').textContent).toBe('곡 s03');
    expect($('.song-rank').textContent).toBe('추천 4위');
    expect(all('.steps > li')).toHaveLength(5);
    expect(stored().history).toEqual([]);
    await tap(card(S.s07));
    expect(stored().history).toEqual([S.s07]);
    expect($('.details').hidden).toBe(true);
    await tap(card(S.s07));
    expect(stored().history).toEqual([S.s07]);
    expect($('.details').hidden).toBe(false);
    expect($('.song-rank').textContent).toBe('방금 들은 곡');
    expect(looks('me')).toEqual([ME]);
    await tap(card(S.s01));
    await click(byText('이 곡 들었어요'));
    expect(stored().history).toEqual([S.s07, S.s01]);
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([S.s01]);
    expect(all('.card[data-heard]').map((c) => c.dataset.key).sort()).toEqual([S.s01, S.s07]);
  });

  it('me opens the summary of my taste, with its weight in plain words', async () => {
    await startSignedUp([S.s07]);
    await tap(card(ME));
    expect($('.me h2').textContent).toBe('지원의 취향');
    expect($('.weight').textContent).toBe('지금 추천에서 가입 취향의 비중 50%');
    expect(all('.chips li').map((c) => c.textContent)).toEqual(['♥\ufe0e♥\ufe0e재즈, 정말 좋아요', '♥\ufe0eBTS, 좋아요', '90년대']);
    expect(all('.songs .artist').map((a) => a.textContent)).toEqual(['BTS를 좋아해서', '재즈를 좋아해서']);
    expect(stored().history).toEqual([S.s07]);
  });

  it('the weight of the taste falls with every listen, but not below 20%', async () => {
    vi.useFakeTimers();
    await startSignedUp();
    const weights = [$('.balance b').textContent];
    for (const id of [S.s07, S.s08, S.s09, S.s10, S.s11, S.s12]) {
      await tap(card(id));
      weights.push($('.balance b').textContent);
    }
    expect(weights).toEqual(['100%', '50%', '33%', '25%', '20%', '20%', '20%']);
  });

  it('while moving, a recommendation that is still grey counts as grey', async () => {
    vi.useFakeTimers();
    await startSignedUp([], false);
    await tap(card(S.s07));
    vi.advanceTimersByTime(2000);
    await tap(card(S.s01)); // red: details only
    expect(stored().history).toEqual([S.s07]);

    // Listening to s01 makes s05 the new fifth recommendation, but it is not red yet.
    await click(byText('이 곡 들었어요'));
    expect(looks('rec')).not.toContain(S.s05);
    await tap(card(S.s05));
    expect(stored().history).toEqual([S.s07, S.s01, S.s05]);
    await wait(2000);
    expect(looks('rec').sort()).toEqual([S.s00, S.s02, S.s03, S.s04, S.s06]);
  });

  it('keeps focus on a pressed song and ignores a held key', async () => {
    await startSignedUp();
    card(S.s07).focus();
    const enter = (repeat: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true }));
    enter(false);
    expect(document.activeElement).toBe(card(S.s07));
    card(S.s09).focus();
    enter(true);
    expect(stored().history).toEqual([S.s07]);
  });

  it('shows titles and names as text, never as HTML', async () => {
    save({ profile: { ...PROFILE, name: '<img src=x>' } });
    await start();
    expect(document.querySelector('img')).toBeNull();
    expect($('.recs').textContent).toContain(EVIL);
    await tap(card(ME));
    expect($('.me h2').textContent).toBe('<img src=x>의 취향');
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('the drawing', () => {
  it('names the latest, the recommended and the taste songs, and has no numbers on lines', async () => {
    await startSignedUp([S.s09]);
    expect(all('.card')).toHaveLength(IDS.length + 1);
    expect(all('.edge')).toHaveLength(IDS.length);
    const named = all('.label:not([display])').map((l) => l.dataset.key);
    expect(named.sort()).toEqual([S.s00, S.s01, S.s02, S.s03, S.s04, S.s08, S.s09]);
    expect($(`.label[data-key="${S.s02}"]`).textContent).toBe('곡 s02가수');
    expect(card(S.s10).textContent).toBe('');
    expect(all('.badge').map((b) => b.textContent).sort()).toEqual(['1', '2', '3', '4', '5']);
  });

  it('marks a taste song by an outline, also when it is recommended or listened to', async () => {
    await startSignedUp([S.s08]);
    expect(all('.card[data-taste]').map((c) => c.dataset.key).sort()).toEqual([S.s00, S.s08]);
    expect(card(S.s00).querySelector('.outline')).not.toBeNull();
    expect(card(S.s08).querySelector('.outline')).not.toBeNull();
    expect(card(S.s01).querySelector('.outline')).toBeNull();
  });

  it('joins listened songs by lines that are thicker the more recent they are', async () => {
    await startSignedUp([S.s07, S.s09, S.s11]);
    const width = (id: string) => Number($(`.edge[data-child="${id}"]`).getAttribute('stroke-width'));
    expect(width(S.s07)).toBeGreaterThan(width(S.s10));
    expect(width(S.s09)).toBeGreaterThan(width(S.s07));
    expect(width(S.s11)).toBeGreaterThan(width(S.s09));
  });

  it('darkens the paths to the recommendations, most of all the selected one', async () => {
    await startSignedUp();
    const level = (id: string) => $(`.edge[data-child="${id}"]`).getAttribute('data-path');
    expect([level(S.s03), level(S.s01), level(S.s09)]).toEqual(['1', '1', '0']);
    await tap(card(S.s03));
    expect([level(S.s03), level(S.s01), level(S.s09)]).toEqual(['2', '1', '0']);
  });

  it('a press beside a song counts for it, one far from all songs does not', async () => {
    await startSignedUp();
    const [x, y] = place(S.s09);
    send('click', $('svg.tree'), [x, y + 200000]);
    expect(stored().history).toEqual([]);
    send('click', $('svg.tree'), [x, y + 9]);
    expect(stored().history).toEqual([S.s09]);
  });

  it('a drag is never a press, even when it ends where it began', async () => {
    await startSignedUp();
    const [x, y] = place(S.s09);
    send('pointerdown', card(S.s09), [x, y]);
    send('pointermove', window, [x + 40, y]);
    send('pointermove', window, [x, y]);
    send('pointerup', card(S.s09), [x, y]);
    send('click', card(S.s09), [x, y]);
    expect(stored().history).toEqual([]);
  });

  it('the pointer shows everything a song is', async () => {
    await startSignedUp([S.s08, S.s09]);
    const hover = (id: string) => {
      send('pointermove', card(id), place(id));
      return [...$('.tooltip').children].map((c) => c.textContent);
    };
    expect(hover(S.s08)).toEqual(['곡 s08', '가수', '전에 들은 곡', '취향 곡: 재즈를 좋아해서']);
    expect(hover(S.s00)).toEqual(['곡 s00', '가수', '추천 1위', '취향 곡: BTS를 좋아해서']);
    expect(hover(S.s09)).toEqual(['곡 s09', '가수', '방금 들은 곡']);
    expect(hover(S.s13)).toEqual(['곡 s13', '가수', '아직 듣지 않은 곡']);
    expect(hover(ME)).toEqual(['지원', '누르면 내 취향 요약을 봐요']);
  });

  it('a song whose artist is unknown says so in the tooltip, the list and the details', async () => {
    const api = fakeApi();
    api.handlers.pool = (request) => {
      const pool = poolFor(request);
      return { ...pool, songs: pool.songs.map((x) => (x.id === S.s03 ? { ...x, artist: '[unknown]' } : x.id === S.s00 ? { ...x, artist: '' } : x)) };
    };
    await startSignedUp([], true, api);
    send('pointermove', card(S.s03), place(S.s03));
    expect([...$('.tooltip').children].map((c) => c.textContent).slice(0, 2)).toEqual(['곡 s03', '알 수 없는 가수']);
    send('pointermove', card(S.s00), place(S.s00));
    expect($('.tooltip').children[1]!.textContent).toBe('알 수 없는 가수');
    expect(all('.recommendations > .recs .artist').map((a) => a.textContent)).toContain('알 수 없는 가수');
    expect(document.body.textContent).not.toContain('[unknown]');
    await tap(card(S.s03));
    expect($('.details .artist').textContent).toBe('알 수 없는 가수');
  });

  it('on a reload nothing is focused and no tooltip shows; after signing up the graph is focused without a tooltip', async () => {
    await startSignedUp();
    expect(document.activeElement).toBe(document.body);
    expect($('.tooltip').hidden).toBe(true);
    // The graph can still be reached with Tab: the person is its tab stop.
    expect(card(ME).getAttribute('tabindex')).toBe('0');
    // Moving with the keys shows the tooltip of the song that has the focus.
    card(ME).focus();
    expect($('.tooltip').hidden).toBe(false);
  });

  it('a slider and a new listen keep the zoom, clearing the history does not', async () => {
    await startSignedUp();
    $('svg.tree').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -500, clientX: 300, clientY: 300 }));
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(true);
    slide('lambda', '0.4');
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(true);
    await tap(card(S.s09));
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(true);
    await openMenu('기록 지우기');
    expect($('svg.tree').hasAttribute('data-zoomed')).toBe(false);
  });
});

describe('double clicks', () => {
  /** A full mouse press at a place, as a browser sends it. */
  const pressAt = (el: Element, x: number, y: number, detail = 1) => {
    for (const type of ['pointerdown', 'pointerup', 'click']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, detail }));
  };

  it('the second click never records the song that appeared under the pointer', async () => {
    await startSignedUp();
    pressAt(card(S.s06), 100, 100);
    pressAt(card(S.s07), 101, 100, 2);
    expect(stored().history).toEqual([S.s06]);
  });

  it('two quick clicks in different places record both songs', async () => {
    await startSignedUp();
    pressAt(card(S.s06), 100, 100);
    pressAt(card(S.s07), 300, 100);
    expect(stored().history).toEqual([S.s06, S.s07]);
  });

  it('a double click on undo does not reach the song below the button', async () => {
    await startSignedUp([S.s06]);
    await openMenu('기록 지우기');
    pressAt(byText('되돌리기'), 500, 600);
    pressAt(card(S.s07), 500, 600, 2);
    expect(stored().history).toEqual([S.s06]);
  });

  it('the second click on a recommendation does not press what the next page has there', async () => {
    await startSignedUp();
    all('.recs .rec-row')[0]!.click();
    byText('이 곡 들었어요').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(stored().history).toEqual([]);
  });
});

describe('the panel', () => {
  it('goes to a song and back, with the focus where it was', async () => {
    await startSignedUp();
    all('.recs .rec-row')[2]!.click();
    expect(document.activeElement).toBe($('.details h2'));
    expect(card(S.s02).hasAttribute('data-selected')).toBe(true);
    byText('추천 5곡').click();
    expect((document.activeElement as HTMLElement).dataset.id).toBe(S.s02);
    expect(card(S.s02).hasAttribute('data-selected')).toBe(false);
  });

  it('names the taste as the source, with the genre or artist behind it', async () => {
    await startSignedUp();
    await tap(card(S.s00));
    expect($('.why').textContent).toBe('가장 큰 영향을 준 것은 가입할 때 고른 취향 (100%)BTS를 좋아해서 고른 취향 곡이에요.');
    expect($('.steps li').textContent).toContain('나와 바로 이어진 취향 곡이에요');
    await tap(card(S.s07));
    await tap(card(S.s03));
    expect($('.why').textContent).toContain('가입할 때 고른 취향 (60%)');
    expect($('.steps li').textContent).toContain('곡 s08에서 이어져요');
    expect(all('.shares li').map((l) => l.textContent)).toEqual(['가입할 때 고른 취향60%', '곡 s0740%']);
  });

  it('keeps unfolded steps open for the next song', async () => {
    await startSignedUp();
    await tap(card(S.s00));
    const fold = $<HTMLDetailsElement>('.steps li:nth-child(2) details');
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    await tap(card(S.s01));
    expect(all('.steps details').map((d) => (d as HTMLDetailsElement).open)).toEqual([false, true, false, false, false]);
  });
});

describe('the profile menu', () => {
  const key = (name: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));

  it('works with the keyboard', async () => {
    await startSignedUp();
    $('.avatar').focus();
    key('ArrowDown');
    expect(document.activeElement!.textContent).toBe('내 취향 보기');
    key('ArrowUp');
    expect(document.activeElement!.textContent).toBe('자세히');
    key('ArrowDown');
    expect(document.activeElement!.textContent).toBe('내 취향 보기');
    key('Escape');
    expect($('.menu').hidden).toBe(true);
    expect(document.activeElement).toBe($('.avatar'));
  });

  it('makes one song or me the only Tab stop of the graph', async () => {
    await startSignedUp();
    expect($('svg.tree').getAttribute('tabindex')).toBe('-1');
    expect(all('.card[tabindex="0"]').map((c) => c.dataset.key)).toEqual([ME]);
  });
});

describe('comparison', () => {
  it('marks both lists, and red follows the formula in the graph', async () => {
    await startSignedUp([S.s05]);
    byText('옛 공식과 비교').click();
    const marks = all('.mark').map((m) => m.textContent);
    expect(marks).toHaveLength(10);
    expect(new Set(marks)).toEqual(new Set(['새 공식만', '옛 공식만']));
    byText('옛 공식').click();
    expect(looks('rec').sort()).toEqual([S.s09, S.s10, S.s11, S.s12, S.s13]);
    await tap(card(S.s10));
    expect($('.details').textContent).toContain('5단계 점수 내역은 새 공식에만 있어요');
    expect(stored().history).toEqual([S.s05]);
    // s01 is recommended by the new formula only, so it is grey here.
    await tap(card(S.s01));
    expect(stored().history).toEqual([S.s05, S.s01]);
    byText('추천 5곡').click();
    expect(looks('rec')).toContain(S.s02);
    expect(byText('옛 공식과 비교')).toBeDefined();
  });

  it('says that the old formula knows no taste when it has nothing', async () => {
    await startSignedUp();
    byText('옛 공식과 비교').click();
    expect($('.columns > div:nth-child(2) .note').textContent).toBe('옛 공식은 가입 취향을 몰라요. 노래를 하나 이상 들어야 추천할 수 있어요.');
    byText('옛 공식').click();
    expect(all('.card').map((c) => c.dataset.key)).toEqual([ME]);
    byText('새 공식').click();
    expect(looks('rec')).toHaveLength(5);
  });
});

describe('sliders, reset and storage', () => {
  it('a slider recalculates and saves without touching the history', async () => {
    await startSignedUp([S.s07]);
    slide('lambda', '0.4');
    expect(lastRecommender().recommend).toHaveBeenLastCalledWith(PROFILE, [S.s07], { alpha: 0.25, d: 0.86, lambda: 0.4 }, { removed: [], moves: [] });
    expect(stored()).toMatchObject({ history: [S.s07], settings: { lambda: 0.4 }, profile: PROFILE });
  });

  it('undo within 5 seconds restores the history; a newer pick is taken back first', async () => {
    vi.useFakeTimers();
    await startSignedUp([S.s05, S.s07]);
    await openMenu('기록 지우기');
    expect(stored()).toMatchObject({ history: [], profile: PROFILE });
    await tap(card(S.s09));
    await click(byText('되돌리기'));
    expect(stored().history).toEqual([]);
    await click(byText('되돌리기'));
    expect(stored().history).toEqual([S.s05, S.s07]);
    await openMenu('기록 지우기');
    vi.advanceTimersByTime(5001);
    expect($('.notice').hidden).toBe(true);
    expect(stored().history).toEqual([]);
  });

  it('follows another tab instead of overwriting what was saved there', async () => {
    await startSignedUp([S.s05]);
    save({ history: [S.s05, S.s06, S.s07], settings: { alpha: 0.4, d: 1, lambda: 0.5 } });
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([S.s07]);
    expect($('.count b').textContent).toBe('3');
    slide('lambda', '0.8');
    expect(stored()).toMatchObject({ history: [S.s05, S.s06, S.s07], settings: { alpha: 0.4, d: 1, lambda: 0.8 } });
  });

  it('restores a saved visit without asking again', async () => {
    save({ history: [S.s06, S.s07], settings: { alpha: 0.4, d: 1, lambda: 0.5 } });
    await start();
    expect($('.signup')).toBeNull();
    expect(all('.card[data-latest]').map((c) => c.dataset.key)).toEqual([S.s07]);
    expect(all('.slider output').map((o) => o.textContent)).toEqual(['0.40', '1.00', '0.50']);
  });
});
