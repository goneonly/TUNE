// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewResponse } from '../src/api/types';
import { createPreviewPlayer, PREVIEW_TEXTS } from '../src/ui/preview';
import type { AudioLike } from '../src/ui/preview';
import { $, all, byText, card, fakeApi, flush, IDS, lastRecommender, press, S, startSignedUp, stored } from './ui-stub';

vi.mock('../src/core/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/index')>()),
  createRecommender: (await import('./ui-recommender')).fakeRecommender,
}));

/** An audio element whose time runs with the (fake) clock while it plays. */
class FakeAudio {
  static made: FakeAudio[] = [];
  src = '';
  preload = '';
  volume = 1;
  playing = false;
  volumes: number[] = [];
  private startedAt = 0;
  private offset = 0;
  private listeners = new Map<string, (() => void)[]>();
  failPlay = false;
  constructor() { FakeAudio.made.push(this); }
  get currentTime() { return this.playing ? this.offset + (Date.now() - this.startedAt) / 1000 : this.offset; }
  set currentTime(value: number) { this.offset = value; this.startedAt = Date.now(); }
  play() {
    if (this.failPlay) return Promise.reject(new Error('NotAllowedError'));
    this.playing = true;
    this.startedAt = Date.now();
    return Promise.resolve();
  }
  pause() { this.offset = this.currentTime; this.playing = false; }
  load() {}
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  addEventListener(type: string, fn: () => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  removeEventListener() {}
  emit(type: string) { for (const fn of this.listeners.get(type) ?? []) fn(); }
}

const URL_OF = (id: string) => `https://audio-ssl.itunes.apple.com/${id}.m4a`;

function setup(answer: (id: string) => PreviewResponse | Error = (id) => ({ previewUrl: URL_OF(id), trackUrl: `https://music.apple.com/${id}` })) {
  const asked: string[] = [];
  const player = createPreviewPlayer({
    fetch: async (id) => {
      asked.push(id);
      const value = answer(id);
      if (value instanceof Error) throw value;
      return value;
    },
    title: (id) => `노래 ${id}`,
    createAudio: () => new FakeAudio() as unknown as AudioLike,
  });
  const a = player.button();
  const b = player.button();
  document.body.replaceChildren(a, b, player.status);
  player.assign(a, 'a');
  player.assign(b, 'b');
  return { player, a, b, asked };
}

beforeEach(() => {
  FakeAudio.made = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('preview player', () => {
  it('fetches nothing and plays nothing until pressed', async () => {
    const { a, asked } = setup();
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual([]);
    expect(FakeAudio.made).toHaveLength(0);
    expect(a.getAttribute('aria-label')).toBe('노래 a 10초 미리듣기');
    expect(a.dataset.state).toBe('idle');
  });

  it('plays 10 seconds with a fade in and out, fills the ring, then stops by itself', async () => {
    const { a, player } = setup();
    a.click();
    expect(a.dataset.state).toBe('loading');
    expect(a.getAttribute('aria-busy')).toBe('true');
    await flush();
    const audio = FakeAudio.made[0]!;
    expect(audio.src).toBe(URL_OF('a'));
    expect(audio.playing).toBe(true);
    expect(a.dataset.state).toBe('playing');
    expect(a.getAttribute('aria-label')).toBe(PREVIEW_TEXTS.stop);
    await vi.advanceTimersByTimeAsync(250);
    expect(audio.volume).toBeGreaterThan(0.2);
    expect(audio.volume).toBeLessThan(0.8);
    await vi.advanceTimersByTimeAsync(4750);
    expect(audio.volume).toBe(1);
    const ring = a.querySelector<SVGCircleElement>('.preview-ring-fill')!;
    expect(Number(ring.style.strokeDashoffset)).toBeCloseTo(50, -1);
    await vi.advanceTimersByTimeAsync(4500);
    expect(audio.volume).toBeLessThan(0.6);
    expect(player.playing).toBe('a');
    await vi.advanceTimersByTimeAsync(600);
    expect(player.playing).toBeNull();
    expect(audio.playing).toBe(false);
    expect(a.dataset.state).toBe('idle');
    expect(audio.currentTime).toBeLessThan(10.2);
  });

  it('plays one at a time, and a second press stops', async () => {
    const { a, b, player } = setup();
    a.click();
    await flush();
    b.click();
    await flush();
    const [first, second] = FakeAudio.made;
    expect(first!.playing).toBe(false);
    expect(second!.playing).toBe(true);
    expect(player.playing).toBe('b');
    expect(a.dataset.state).toBe('idle');
    b.click();
    await flush();
    expect(second!.playing).toBe(false);
    expect(player.playing).toBeNull();
  });

  it('asks the server once per song', async () => {
    const { a, asked } = setup();
    a.click();
    await flush();
    a.click();
    a.click();
    await flush();
    expect(asked).toEqual(['a']);
  });

  it('turns the button off when the song has no preview', async () => {
    const { a, b, asked } = setup((id) => (id === 'a' ? { previewUrl: null, trackUrl: null } : { previewUrl: URL_OF(id), trackUrl: null }));
    a.click();
    await flush();
    expect(FakeAudio.made).toHaveLength(0);
    expect(a.getAttribute('aria-disabled')).toBe('true');
    expect(a.title).toBe(PREVIEW_TEXTS.none);
    a.click();
    await flush();
    expect(asked).toEqual(['a']);
    expect(b.getAttribute('aria-disabled')).toBeNull();
  });

  it('says quietly in one line when the network or the audio fails, and lets it be tried again', async () => {
    let down = true;
    const { a, b, player } = setup((id) => (down ? new Error('offline') : { previewUrl: URL_OF(id), trackUrl: null }));
    a.click();
    await flush();
    expect(player.status.textContent).toBe(PREVIEW_TEXTS.failed);
    expect(a.dataset.state).toBe('idle');
    expect(a.getAttribute('aria-disabled')).toBeNull();
    down = false;
    a.click();
    await flush();
    expect(player.playing).toBe('a');
    FakeAudio.made[0]!.emit('error');
    expect(player.playing).toBeNull();
    expect(player.status.textContent).toBe(PREVIEW_TEXTS.failed);
    await vi.advanceTimersByTimeAsync(5000);
    expect(player.status.textContent).toBe('');
    b.click();
    await flush();
    expect(player.playing).toBe('b');
  });

  it('stops when the page is hidden', async () => {
    const { a, player } = setup();
    a.click();
    await flush();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(player.playing).toBeNull();
    expect(FakeAudio.made[0]!.playing).toBe(false);
  });

  it('stops when its song leaves the list', async () => {
    const { a, player } = setup();
    a.click();
    await flush();
    player.keepOnly(new Set(['a', 'c']));
    expect(player.playing).toBe('a');
    player.keepOnly(new Set(['c']));
    expect(player.playing).toBeNull();
  });
});

describe('preview in the app', () => {
  function apiWithPreview() {
    const api = fakeApi();
    const asked: string[] = [];
    api.preview = async (id) => {
      asked.push(id);
      return { previewUrl: URL_OF(id), trackUrl: `https://music.apple.com/kr/song/${id}` };
    };
    return { api, asked };
  }
  const plays = () => all('.recommendations > .recs .preview-play');

  it('puts a play button on every recommendation and in the song page, and pressing it is not a listen', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    const { api, asked } = apiWithPreview();
    await startSignedUp([], true, api);
    expect(plays().map((b) => b.dataset.id)).toEqual(IDS.slice(0, 5));
    expect(asked).toEqual([]);
    expect($('.credits').textContent).toContain('미리듣기: iTunes');
    const pools = api.of('pool').length;
    const made = lastRecommender();

    plays()[1]!.click();
    await flush();
    expect(asked).toEqual([IDS[1]]);
    expect(FakeAudio.made.at(-1)!.playing).toBe(true);
    expect(stored().history).toEqual([]);
    expect(api.of('pool')).toHaveLength(pools);
    expect(lastRecommender()).toBe(made);
    expect($('.details').hidden).toBe(true);

    // The song page of the same song shows it playing, and has the link to the whole song.
    press(card(S.s01));
    await flush();
    const songPlay = $('.details .preview-play');
    expect(songPlay.dataset.state).toBe('playing');
    const full = $<HTMLAnchorElement>('.details .preview-full');
    expect(full.hidden).toBe(false);
    expect(full.href).toBe(`https://music.apple.com/kr/song/${IDS[1]}`);
    expect(full.target).toBe('_blank');
    expect(full.rel).toContain('noopener');
    songPlay.click();
    await flush();
    expect(FakeAudio.made.at(-1)!.playing).toBe(false);
    expect(stored().history).toEqual([]);
    byText('추천 5곡').click();
    await flush();
  });

  it('stops the preview when its song leaves the recommendations', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    const { api } = apiWithPreview();
    await startSignedUp([], true, api);
    plays()[0]!.click();
    await flush();
    const audio = FakeAudio.made.at(-1)!;
    expect(audio.playing).toBe(true);
    // Listening to another song changes the recommendations; s00 is listened to, so it leaves them.
    press(card(S.s00));
    await flush();
    press(byText('이 곡 들었어요'));
    await flush();
    expect(stored().history).toEqual([S.s00]);
    expect(plays().map((b) => b.dataset.id)).not.toContain(S.s00);
    expect(audio.playing).toBe(false);
  });

  it('shows no play buttons when the server has no preview call', async () => {
    await startSignedUp();
    expect(plays()).toHaveLength(0);
    expect($('.credits').textContent).not.toContain('iTunes');
  });
});
