// @vitest-environment jsdom
/** The logo brings the graph back to the first view, and 자세히 in the profile menu turns the popup into a page. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME } from '../src/core/types';
import { HOME_SHARE } from '../src/ui/tree';
import { $, all, byText, card, fakeApi, press, S, start, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

const HOME = 1 / HOME_SHARE;
const W = 904;
const H = 687;
const canvas = () => $<SVGSVGElement>('svg.tree');
const zoomOf = () => ({ ...(canvas() as unknown as { __zoom: { k: number; x: number; y: number } }).__zoom });
const wheel = (deltaY: number, ctrlKey = false) =>
  canvas().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ctrlKey, clientX: 200, clientY: 150 }));
const pointer = (type: string, target: EventTarget, x: number, y: number, pointerType = 'mouse') => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'view', { value: window });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  target.dispatchEvent(e);
};
const drag = () => {
  pointer('pointerdown', canvas(), 300, 300);
  pointer('mousedown', canvas(), 300, 300);
  pointer('pointermove', canvas(), 420, 380);
  pointer('mousemove', window, 420, 380);
  pointer('pointerup', canvas(), 420, 380);
  pointer('mouseup', window, 420, 380);
};
const logo = () => $<HTMLButtonElement>('header h1 button');
/** Where ME is on the screen. */
const me = () => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(ME).getAttribute('transform')!)!.slice(1).map(Number);
const expectHome = () => {
  expect(zoomOf().k).toBeCloseTo(HOME, 6);
  expect(me()[0]).toBeCloseTo(W / 2, 0);
  expect(me()[1]).toBeCloseTo(H / 2, 0);
  expect(canvas().hasAttribute('data-zoomed')).toBe(false);
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the logo', () => {
  it('is one named button in the heading', async () => {
    await startSignedUp();
    expect(all('header h1')).toHaveLength(1);
    expect(logo().getAttribute('aria-label')).toBe('TUNE, 그래프를 가운데로');
    expect(logo().textContent).toBe('TUNE');
    expect(logo().querySelector('svg.logo')).not.toBeNull();
  });

  const states: [string, () => void | Promise<void>][] = [
    ['+', () => byText('+').click()],
    ['−', () => byText('−').click()],
    ['the wheel', () => { wheel(-700); }],
    ['a pinch', () => { wheel(-40, true); }],
    ['a drag', drag],
    ['the wheel and a drag', async () => { wheel(-700); await wait(500); drag(); }],
    ['전체 보기', () => byText('전체 보기').click()],
    ['the mouse in a corner', () => pointer('pointermove', canvas(), 0, 0)],
  ];
  describe.each([['with motion', false], ['with reduced motion', true]])('%s', (_, reduced) => {
    it.each(states)('comes back from %s', async (_name, change) => {
      await startSignedUp([S.s07], reduced);
      await wait(500);
      const first = zoomOf();
      await change();
      await wait(1500);
      expect(zoomOf()).not.toEqual(first);
      logo().click();
      await wait(1500);
      expectHome();
    });

    it.each(states)('comes back while %s is still running', async (_name, change) => {
      await startSignedUp([S.s07], reduced);
      await wait(500);
      await change();
      await wait(40);
      logo().click();
      await wait(1500);
      expectHome();
    });
  });

  it('glides with motion and goes at once without', async () => {
    for (const reduced of [false, true]) {
      localStorage.clear();
      await startSignedUp([], reduced);
      wheel(-700);
      await wait(500);
      const { k } = zoomOf();
      logo().click();
      await wait(40);
      if (reduced) expect(zoomOf().k).toBeCloseTo(HOME, 6);
      else {
        expect(zoomOf().k).toBeGreaterThan(HOME + 0.01);
        expect(zoomOf().k).toBeLessThan(k);
      }
      await wait(1000);
      expectHome();
    }
  });

  it('works while the graph is still moving after a listen, and a later listen keeps the view', async () => {
    await startSignedUp([], false);
    wheel(-700);
    await wait(500);
    press(card(S.s07));
    await wait(700);
    logo().click();
    await wait(3000);
    expectHome();
    press(card(S.s08));
    await wait(3000);
    expectHome();
    expect(stored().history).toEqual([S.s07, S.s08]);
  });

  it('the view follows the mouse again afterwards', async () => {
    await startSignedUp();
    wheel(-700);
    await wait(500);
    logo().click();
    await wait(1000);
    pointer('pointermove', canvas(), W, H);
    await wait(1500);
    expect(zoomOf().k).toBeCloseTo(HOME, 6);
    expect(zoomOf().x).toBeCloseTo(W * (1 - HOME), 0);
  });

  it('changes nothing but the view', async () => {
    const api = fakeApi();
    await startSignedUp([S.s07], true, api);
    const chip = $('.category[data-genre="jazz"]');
    chip.click();
    await wait(3000);
    press(card(all('.card[data-look="rec"]')[0]!.getAttribute('data-key')!));
    await wait(500);
    const seen = () => [$('aside').innerHTML, JSON.stringify(stored()), api.calls.length, all('.card').map((c) => c.getAttribute('data-key') + c.getAttribute('data-look')!).join()];
    const before = seen();
    expect(chip.outerHTML).toContain('aria-pressed="true"');
    wheel(-700);
    await wait(500);
    logo().click();
    await wait(1500);
    expectHome();
    expect(seen()).toEqual(before);
  });

  it('scrolls a phone to the top, and only a phone', async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    vi.stubGlobal('scrollY', 900);
    await startSignedUp();
    logo().click();
    expect(scrollTo).not.toHaveBeenCalled();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width: 899') || query.includes('reduced-motion') }));
    logo().click();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('does nothing while the sign-up lies over the app', async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    await start();
    logo().click();
    await startSignedUp();
    wheel(-700);
    await wait(500);
    $('.avatar').click();
    byText('취향 다시 고르기').click();
    await wait(500);
    const { k } = zoomOf();
    expect(k).toBeGreaterThan(HOME);
    logo().click();
    await wait(1000);
    expect(zoomOf().k).toBe(k);
  });
});

describe('자세히 in the profile menu', () => {
  const key = (name: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const popup = () => $('.menu');
  const main = () => $('.menu-main');
  const page = () => $('.menu-page');
  const row = () => $('[role="menuitem"].menu-more');
  const back = () => $('.menu-back');
  const openPage = async () => {
    await startSignedUp();
    $('.avatar').click();
    row().click();
  };
  const expectMenu = () => {
    expect(popup().hidden).toBe(false);
    expect(page().hidden).toBe(true);
    expect(main().style.visibility).toBe('');
    expect($('.avatar').getAttribute('aria-controls')).toBe('profile-menu');
  };

  it('is the last item, behind a separator', async () => {
    await startSignedUp();
    $('.avatar').click();
    const menu = $('#profile-menu');
    expect(menu.lastElementChild).toBe(row());
    expect(row().textContent).toBe('자세히');
    expect(row().previousElementSibling!.getAttribute('role')).toBe('separator');
    expect(row().previousElementSibling!.previousElementSibling!.textContent).toBe('프로필 삭제');
    expectMenu();
  });

  it('opens a page over the menu, which keeps its room, with one line per source', async () => {
    const api = fakeApi();
    api.preview = async () => ({ previewUrl: '', trackUrl: '' });
    await startSignedUp([], true, api);
    $('.avatar').click();
    row().click();
    expect(popup().hidden).toBe(false);
    expect(page().hidden).toBe(false);
    // Not display: none: the menu still gives the popup its size.
    expect(main().hidden).toBe(false);
    expect(main().style.visibility).toBe('hidden');
    expect(document.activeElement).toBe(back());
    expect($('.avatar').getAttribute('aria-controls')).toBe('profile-more');
    expect(all('.menu-page li').map((li) => li.textContent)).toEqual([
      '함께 들은 데이터: ListenBrainz', '태그: MusicBrainz (CC BY-NC-SA 3.0)', '앨범 표지: Cover Art Archive', '미리듣기: provided courtesy of iTunes. iTunes Store는 미국과 다른 나라에 등록된 Apple Inc.의 서비스표예요.']);
  });

  it('goes back to the menu with the focus on 자세히', async () => {
    await openPage();
    back().click();
    expectMenu();
    expect(document.activeElement).toBe(row());
    key('ArrowDown');
    expect(document.activeElement!.textContent).toBe('내 취향 보기');
  });

  it('leaves the arrow keys to the page', async () => {
    await openPage();
    const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    back().dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(back());
  });

  it.each([
    ['Escape', () => key('Escape'), true],
    ['the profile button', () => $('.avatar').click(), true],
    ['a press outside', () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); }, false],
    ['the focus going elsewhere', () => $('header input').focus(), false],
  ])('%s closes the popup, which opens on the menu again', async (_, leave, refocus) => {
    await openPage();
    leave();
    expect(popup().hidden).toBe(true);
    if (refocus) expect(document.activeElement).toBe($('.avatar'));
    $('.avatar').click();
    expectMenu();
    expect(document.activeElement!.textContent).toBe('내 취향 보기');
  });

  it('the panel no longer carries the text', async () => {
    await startSignedUp();
    expect($('aside').textContent).not.toMatch(/ListenBrainz|MusicBrainz|Cover Art/);
  });
});
