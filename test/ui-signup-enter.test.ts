// @vitest-environment jsdom
/** The opening of the sign-up, the change between its questions, and the small graph on the first screen. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hero } from '../src/ui/hero';
import type { createSignup as Create, SignupOptions } from '../src/ui/signup';
import { $, all, byText, fakeApi, flush, press, PROFILE, type, wait } from './ui-stub';

const heroes: { names: string[]; entered: number; stopped: number; circle: SVGCircleElement }[] = [];
vi.mock('../src/ui/hero', () => ({
  createHero(): Hero {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('class', 'hero');
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    el.append(circle);
    const seen = { names: [] as string[], entered: 0, stopped: 0, circle };
    heroes.push(seen);
    return { el, setName: (name) => seen.names.push(name), circle: () => circle, enter: () => { seen.entered++; }, stop: () => { seen.stopped++; } };
  },
}));

let ENTER_MS: number;
let STEP_MS: number;
let create: typeof Create;

function open(options: Partial<SignupOptions> = {}, reduced = false) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduced-motion') }));
  const view = create({ profile: null, api: fakeApi(), onDone: () => {}, onCancel: () => {}, onEdit: () => {}, ...options });
  document.body.replaceChildren(view.el);
  view.focus();
  return view;
}
const entering = () => $('.signup').classList.contains('entering');
const from = () => $('.signup-column').getAttribute('data-from');
const next = () => $('.signup .primary').click();
const toLast = async () => {
  type('#signup-name', '지원');
  next();
  press($('.slot[data-key="jazz"]'));
  next();
  await flush();
  next();
};

beforeEach(async () => {
  vi.useFakeTimers();
  heroes.length = 0;
  // A fresh module is a fresh page load.
  vi.resetModules();
  ({ createSignup: create, ENTER_MS, STEP_MS } = await import('../src/ui/signup'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the small graph', () => {
  it('stands above the title on the first screen only, and works again after going back', async () => {
    open({}, true);
    expect($('.signup-column').firstElementChild).toBe($('.hero'));
    expect($('.signup-me')).toBeNull();
    type('#signup-name', '지원');
    next();
    expect($('.hero')).toBeNull();
    expect($('.signup-column').firstElementChild).toBe($('.signup-me'));
    expect($('.signup-me').textContent).toBe('지원');
    expect(heroes[0]!.stopped).toBeGreaterThan(0);
    byText('뒤로').click();
    expect(all('.hero')).toHaveLength(1);
    expect($('.signup-me')).toBeNull();
    expect(heroes).toHaveLength(2);
    expect(heroes[1]).toMatchObject({ entered: 0, stopped: 0 });
    expect(heroes[1]!.names.at(-1)).toBe('지원');
  });

  it('shows the name while it is typed', () => {
    open({}, true);
    type('#signup-name', ' 지 ');
    type('#signup-name', '지원');
    type('#signup-name', '');
    expect(heroes[0]!.names).toEqual(['나', '지', '지원', '나']);
  });

  it('stops with the sign-up', () => {
    open().stop();
    expect(heroes[0]!.stopped).toBeGreaterThan(0);
  });

  it('gives the circle in every state', async () => {
    const view = open({}, true);
    const small = () => $('.signup-me .signup-circle');
    expect(view.circle()).toBe(heroes[0]!.circle);
    await toLast();
    expect(view.circle()).toBe(small());
    view.wait();
    expect(view.circle()).toBe(small());
    view.fail('x', () => {});
    expect(view.circle()).toBe(small());
    for (let i = 0; i < 4; i++) byText('뒤로').click();
    expect(view.circle()).toBe(heroes[1]!.circle);
  });

  it('is not there when the taste is chosen again, but one step before', () => {
    const view = open({ profile: PROFILE });
    expect(heroes).toHaveLength(0);
    expect(view.circle()).toBe($('.signup-circle'));
    byText('뒤로').click();
    expect($('.hero')).not.toBeNull();
    expect(heroes[0]!.entered).toBe(0);
    expect(entering()).toBe(false);
  });
});

describe('the opening', () => {
  it('plays once per page load, with the name field ready from the start', async () => {
    open();
    expect(entering()).toBe(true);
    expect(heroes[0]!.entered).toBe(1);
    expect(document.activeElement).toBe($('#signup-name'));
    await wait(ENTER_MS);
    expect(entering()).toBe(false);
    open();
    expect(entering()).toBe(false);
    expect(heroes[1]!.entered).toBe(0);
  });

  it.each(['keydown', 'pointerdown', 'input'])('%s shows the finished screen at once', (kind) => {
    open();
    $('#signup-name').dispatchEvent(new Event(kind, { bubbles: true }));
    expect(entering()).toBe(false);
    expect(document.activeElement).toBe($('#signup-name'));
    // The graph is finished too: a new one that never opened.
    expect(all('.hero')).toHaveLength(1);
    expect(heroes.map(({ entered, stopped }) => [entered, stopped > 0])).toEqual([[1, true], [0, false]]);
  });

  it('a press on the graph itself does not take it away', () => {
    open();
    $('.hero circle').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(entering()).toBe(false);
    expect(heroes).toHaveLength(1);
    expect(heroes[0]!.stopped).toBe(0);
  });

  it('does not play again after a later question or a failure', async () => {
    const view = open();
    await toLast();
    view.fail('x', () => {});
    for (let i = 0; i < 4; i++) {
      byText('뒤로').click();
      expect(entering()).toBe(false);
    }
    expect($('.hero')).not.toBeNull();
    expect(heroes.map((hero) => hero.entered)).toEqual([1, 0, 0]);
  });

  it('does not play with reduced motion, nor do the questions slide', () => {
    open({}, true);
    expect(entering()).toBe(false);
    expect(heroes[0]!.entered).toBe(0);
    type('#signup-name', '지원');
    next();
    expect(from()).toBeNull();
  });
});

describe('from one question to another', () => {
  it('comes from the side of the button, and leaves no mark', async () => {
    open();
    type('#signup-name', '지원');
    next();
    expect(from()).toBe('next');
    expect(document.activeElement).toBe($('.signup h1'));
    await wait(STEP_MS);
    expect(from()).toBeNull();
    byText('뒤로').click();
    expect(from()).toBe('back');
    await wait(STEP_MS);
    expect(from()).toBeNull();
  });
});
