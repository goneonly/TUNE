// @vitest-environment jsdom
/** 추천 흐름 and 소리 물결 in the whole app: what starts them and what ends them (design doc 21). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SILENCE_MS } from '../src/ui/ripple';
import { $, all, byText, card, fakeApi, IDS, press, S, settle, startSignedUp, stored, wait } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

class FakeAudio {
  static last: FakeAudio;
  static fail = false;
  src = ''; preload = ''; volume = 1; currentTime = 0;
  private run?: ReturnType<typeof setInterval>;
  private listeners: Record<string, () => void> = {};
  constructor() { FakeAudio.last = this; }
  play() {
    if (FakeAudio.fail) return Promise.reject(new Error('NotAllowedError'));
    this.run = setInterval(() => { this.currentTime += 0.05; }, 50);
    return Promise.resolve();
  }
  /** Also what the media keys of the keyboard do. */
  pause() { clearInterval(this.run); }
  load() {}
  removeAttribute() {}
  removeEventListener() {}
  addEventListener(type: string, fn: () => void) { this.listeners[type] = fn; }
  emit(type: string) { this.listeners[type]?.(); }
}

const light = () => document.querySelector('.flow-light');
const flowing = () => $('.flow').childNodes.length > 0;
const goal = () => all('.flow-glow').at(-1)!;
const rings = () => all('.ripple circle').length;
const row = (id: string) => $(`.recommendations .rec-row[data-id="${id}"]`);
const play = (id: string) => $(`.recommendations .preview-play[data-id="${id}"]`);
const at = (id: string) => /translate\(([-\d.]+),([-\d.]+)\)/.exec(card(id).getAttribute('transform')!)!.slice(1).map(Number).map(Math.round);

beforeEach(() => {
  localStorage.clear();
  FakeAudio.fail = false;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open() {
  vi.stubGlobal('Audio', FakeAudio);
  const api = Object.assign(fakeApi(), { preview: async (id: string) => ({ previewUrl: id === S.s03 ? null : `https://audio.test/${id}`, trackUrl: null }) });
  await startSignedUp([], false, api);
  await wait(2000);
}

describe('추천 흐름 in the app', () => {
  it('runs for a pressed red song and for its row, again at every press, and never by itself', async () => {
    await open();
    expect(flowing()).toBe(false);
    press(card(S.s02));
    expect(light()).not.toBeNull();
    expect([goal().getAttribute('cx'), goal().getAttribute('cy')].map(Number).map(Math.round)).toEqual(at(S.s02));
    await wait(1500);
    expect(flowing()).toBe(false);
    press(card(S.s02));
    expect(light()).not.toBeNull();
    byText('추천 5곡').click();
    expect(flowing()).toBe(false);
    row(S.s04).click();
    expect(light()).not.toBeNull();
    expect([goal().getAttribute('cx'), goal().getAttribute('cy')].map(Number).map(Math.round)).toEqual(at(S.s04));
    expect(stored().history).toEqual([]);
  });

  it('stops for a listen, for ME and for a new scene', async () => {
    await open();
    press(card(S.s02));
    press(card(S.s09));
    expect(flowing()).toBe(false);
    await settle();
    await wait(2500);
    expect(flowing()).toBe(false);
    press(card(S.s02));
    expect(flowing()).toBe(true);
    press(card('@me'));
    expect(flowing()).toBe(false);
  });
});

describe('소리 물결 in the app', () => {
  it('begins when the time of the sound runs and ends with ■', async () => {
    await open();
    play(S.s01).click();
    await wait(0);
    expect(play(S.s01).dataset.state).toBe('playing');
    expect(rings()).toBe(0);
    await wait(120);
    expect(rings()).toBe(3);
    await wait(3000);
    expect(rings()).toBe(3);
    play(S.s01).click();
    expect(rings()).toBe(0);
  });

  it('ends after 10 seconds, on an error, when another one starts and when it is paused from outside', async () => {
    await open();
    play(S.s01).click();
    await wait(9000);
    expect(rings()).toBe(3);
    await wait(1500);
    expect(rings()).toBe(0);

    play(S.s01).click();
    await wait(200);
    FakeAudio.last.emit('error');
    expect(rings()).toBe(0);

    play(S.s01).click();
    await wait(200);
    expect(rings()).toBe(3);
    play(S.s02).click();
    expect(rings()).toBe(0);
    await wait(200);
    expect($('.ripple').getAttribute('transform')).toBe(`translate(${/translate\(([^)]+)\)/.exec(card(S.s02).getAttribute('transform')!)![1]!.split(',').map((v) => Number(v).toFixed(1)).join()})`);

    FakeAudio.last.pause();
    await wait(SILENCE_MS + 100);
    expect(rings()).toBe(0);
  });

  it('never begins when the browser refuses to play or when there is no preview', async () => {
    await open();
    FakeAudio.fail = true;
    play(S.s01).click();
    await wait(500);
    expect(rings()).toBe(0);
    play(S.s03).click();
    await wait(500);
    expect(rings()).toBe(0);
    expect(IDS).toContain(S.s03);
  });

  it('ends when the page is hidden', async () => {
    await open();
    play(S.s01).click();
    await wait(200);
    expect(rings()).toBe(3);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(rings()).toBe(0);
    vi.restoreAllMocks();
  });
});
