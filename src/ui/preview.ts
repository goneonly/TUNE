/**
 * 10-second previews (design doc 13). A small round button per song: pressed, it asks the server for the song's preview
 * address, then plays 10 seconds of it straight from Apple's servers, with a short fade in and out and a ring that fills.
 * One preview at a time; nothing is fetched or played until a button is pressed. Playing is not listening: it never
 * touches the history or the recommendations.
 */
import type { PreviewResponse } from '../api/types';
import { h, setAttrs, svg } from './dom';
import './preview.css';

export const PREVIEW_SECONDS = 10;
const FADE_IN = 0.5;
const FADE_OUT = 1;
const TICK_MS = 50;
const NOTICE_MS = 4000;

export const PREVIEW_TEXTS = {
  play: (title: string) => `${title} 10초 미리듣기`,
  stop: '미리듣기 멈추기',
  none: '미리듣기가 없어요',
  failed: '미리듣기를 불러오지 못했어요.',
  credit: '미리듣기: provided courtesy of iTunes. iTunes Store는 미국과 다른 나라에 등록된 Apple Inc.의 서비스표예요.',
  full: '전체 듣기',
};

type State = 'idle' | 'loading' | 'playing' | 'none';

/** What the player needs of an audio element; tests give a fake. */
export type AudioLike = Pick<HTMLAudioElement, 'play' | 'pause' | 'currentTime' | 'volume' | 'src' | 'preload' | 'addEventListener' | 'removeEventListener' | 'removeAttribute' | 'load'>;

/** What plays right now, for the play bar: the song, whether it is still loading, and how far it is (seconds). */
export interface PreviewNow { id: string; state: 'loading' | 'playing'; seconds: number; /** Its page in the iTunes Store, once known. */ store?: string | null }

export interface PreviewOptions {
  fetch: (id: string, signal: AbortSignal) => Promise<PreviewResponse>;
  title: (id: string) => string;
  createAudio?: () => AudioLike;
  doc?: Document;
  /** Called when the preview starts, moves on (every tick) or stops (null). Same values are not repeated. */
  onChange?: (now: PreviewNow | null) => void;
  /** The short message of the status line (no preview, failed), for the play bar. */
  onMessage?: (text: string) => void;
}

export function createPreviewPlayer({ fetch, title, createAudio = () => new Audio(), doc = document, onChange, onMessage }: PreviewOptions) {
  /** Answers of the server, so that a second press does not ask again. */
  const answers = new Map<string, PreviewResponse>();
  const buttons = new Set<HTMLButtonElement>();
  const links = new Set<HTMLAnchorElement>();
  const failed = new Set<string>();
  let current: { id: string; state: 'loading' | 'playing'; abort: AbortController; audio?: AudioLike; timer?: ReturnType<typeof setInterval>; progress: number } | null = null;

  const status = h('p', { class: 'preview-status', role: 'status', 'aria-live': 'polite' });
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  function notice(text: string) {
    onMessage?.(text);
    status.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { status.textContent = ''; }, NOTICE_MS);
  }

  const stateOf = (id: string): State =>
    current?.id === id ? current.state : answers.get(id)?.previewUrl === null ? 'none' : 'idle';

  function paint(button: HTMLButtonElement) {
    const id = button.dataset.id;
    if (!id) return;
    const state = stateOf(id);
    button.dataset.state = state;
    setAttrs(button, {
      'aria-label': state === 'playing' || state === 'loading' ? PREVIEW_TEXTS.stop : PREVIEW_TEXTS.play(title(id)),
      'aria-pressed': String(state === 'playing' || state === 'loading'),
      'aria-busy': state === 'loading' ? 'true' : null,
      title: state === 'none' ? PREVIEW_TEXTS.none : state === 'idle' ? PREVIEW_TEXTS.play(title(id)) : PREVIEW_TEXTS.stop,
      // aria-disabled, not disabled: the button keeps the keyboard focus when it turns out to have nothing to play.
      'aria-disabled': state === 'none' ? 'true' : null,
    });
    const ring = button.querySelector<SVGCircleElement>('.preview-ring-fill');
    if (ring) ring.style.strokeDashoffset = String(100 - (state === 'playing' ? (current?.progress ?? 0) * 100 : 0));
  }
  const nowOf = (): PreviewNow | null =>
    current ? { id: current.id, state: current.state, seconds: current.progress * PREVIEW_SECONDS, store: answers.get(current.id)?.trackUrl || null } : null;
  let reported = '';
  /** Tells `onChange` what plays, when that changed. */
  function report() {
    const now = nowOf();
    const key = now ? `${now.id}|${now.state}|${now.seconds.toFixed(2)}|${now.store ?? ''}` : '';
    if (key === reported) return;
    reported = key;
    onChange?.(now);
  }
  function paintAll() {
    for (const button of [...buttons]) {
      if (!button.isConnected) { buttons.delete(button); continue; }
      paint(button);
    }
    for (const link of [...links]) {
      if (!link.isConnected) { links.delete(link); continue; }
      const url = link.dataset.id ? answers.get(link.dataset.id)?.trackUrl : null;
      link.hidden = !url;
      if (url) link.href = url;
    }
    report();
  }

  function stop() {
    if (!current) return;
    const { abort, audio, timer } = current;
    current = null;
    abort.abort();
    clearInterval(timer);
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    paintAll();
  }

  function fail(id: string) {
    if (current?.id !== id) return;
    stop();
    failed.add(id);
    notice(PREVIEW_TEXTS.failed);
  }

  function play(id: string, url: string) {
    if (current?.id !== id) return;
    const audio = createAudio();
    const playing = current;
    playing.audio = audio;
    audio.preload = 'auto';
    audio.volume = 0;
    audio.src = url;
    audio.addEventListener('error', () => fail(id));
    audio.addEventListener('ended', () => { if (current === playing) stop(); });
    const tick = () => {
      if (current !== playing) return;
      const t = audio.currentTime;
      if (t >= PREVIEW_SECONDS) { stop(); return; }
      audio.volume = Math.max(0, Math.min(1, t / FADE_IN, (PREVIEW_SECONDS - t) / FADE_OUT));
      playing.progress = t / PREVIEW_SECONDS;
      paintAll();
    };
    playing.state = 'playing';
    paintAll();
    audio.play().then(() => {
      if (current !== playing) return;
      playing.timer = setInterval(tick, TICK_MS);
    }, () => fail(id));
  }

  async function press(id: string) {
    if (current?.id === id) { stop(); return; }
    stop();
    const abort = new AbortController();
    current = { id, state: 'loading', abort, progress: 0 };
    paintAll();
    let answer = answers.get(id);
    if (!answer || failed.has(id)) {
      try {
        answer = await fetch(id, abort.signal);
      } catch {
        if (abort.signal.aborted || current?.id !== id) return;
        fail(id);
        return;
      }
      if (current?.id !== id) return;
      answers.set(id, answer);
      failed.delete(id);
    }
    if (!answer.previewUrl) {
      stop();
      paintAll();
      notice(PREVIEW_TEXTS.none);
      return;
    }
    play(id, answer.previewUrl);
  }

  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') stop(); });

  return {
    /** The line that tells quietly what went wrong. Put it once on the screen. */
    status,
    /** A play button; give it a song with `assign`. */
    button(): HTMLButtonElement {
      const ring = svg('svg', { class: 'preview-ring', viewBox: '0 0 36 36', 'aria-hidden': 'true', focusable: 'false' });
      ring.append(
        svg('circle', { class: 'preview-ring-track', cx: 18, cy: 18, r: 16, pathLength: 100 }),
        svg('circle', { class: 'preview-ring-fill', cx: 18, cy: 18, r: 16, pathLength: 100 }),
      );
      const button = h('button', { type: 'button', class: 'preview-play' }, ring, h('span', { class: 'preview-icon', 'aria-hidden': 'true' }));
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = button.dataset.id;
        if (id && stateOf(id) !== 'none') void press(id);
      });
      buttons.add(button);
      return button;
    },
    assign(button: HTMLButtonElement, id: string) {
      buttons.add(button);
      if (button.dataset.id !== id) button.dataset.id = id;
      paint(button);
    },
    /** The 'full song' link to its page at Apple; shown once the server has told where it is. */
    link(): HTMLAnchorElement {
      const link = h('a', { class: 'preview-full', target: '_blank', rel: 'noopener noreferrer', hidden: true }, PREVIEW_TEXTS.full);
      links.add(link);
      return link;
    },
    assignLink(link: HTMLAnchorElement, id: string) {
      links.add(link);
      link.dataset.id = id;
      paintAll();
    },
    /** Stops the preview when its song is no longer among `ids`. */
    keepOnly(ids: ReadonlySet<string>) {
      if (current && !ids.has(current.id)) stop();
    },
    stop,
    /** Plays the preview of `id`, or stops it when it is the one playing: the same as pressing its ▶. */
    toggle(id: string): void {
      if (stateOf(id) === 'none') { notice(PREVIEW_TEXTS.none); return; }
      void press(id);
    },
    /** What plays right now; null when nothing does. */
    get now(): PreviewNow | null { return nowOf(); },
    /** The song being loaded or played, for tests. */
    get playing(): string | null { return current?.id ?? null; },
  };
}

export type PreviewPlayer = ReturnType<typeof createPreviewPlayer>;
