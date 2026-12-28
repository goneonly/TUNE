/**
 * The play bar at the bottom: a floating, translucent mini player that shows the 10-second preview (preview.ts) and controls it.
 * It never plays by itself: every sound starts from a press, here or on a ▶. A preview is never a listen.
 */
import { h, setAttrs, svg } from './dom';
import { PREVIEW_SECONDS } from './preview';
import './playbar.css';

export const PLAYBAR_TEXTS = {
  region: '재생 바',
  emptyTitle: '재생 중인 곡 없음',
  emptyHint: '▶ 추천 곡 10초 듣기',
  previous: '이전 추천 곡 미리듣기',
  next: '다음 추천 곡 미리듣기',
  play: (title: string) => `'${title}' 10초 미리듣기`,
  stop: '미리듣기 멈추기',
  nothing: '미리듣기할 곡이 없어요',
  store: (title: string) => `iTunes Store에서 '${title}' 보기 (새 탭)`,
  /** Apple's own words for the source of a preview; they stay in English. */
  courtesy: 'provided courtesy of iTunes',
  nowPlaying: (title: string, artist: string) => `미리듣기 중: ${title}, ${artist}`,
};
/** How long a message (no preview, failed) stays in the second line. */
export const MESSAGE_MS = 4000;
/** Free space between the bar and the notices lifted above it, in px. */
const LIFT_GAP = 8;

export interface PlayBarTrack {
  title: string;
  artist: string;
  /** Address of the cover; without it the neutral gradient stays. */
  art?: string | null;
}
export interface PlayBarView {
  track: PlayBarTrack | null;
  state: 'empty' | 'loading' | 'playing';
  seconds: number;
  /** Page of the playing song in the iTunes Store. */
  store?: string | null;
  /** Title of the song that ▶ plays while nothing plays; null when there is none. */
  first: string | null;
  canPrevious: boolean;
  canNext: boolean;
}
export interface PlayBarOptions {
  onToggle: () => void;
  onPrevious: () => void;
  onNext: () => void;
}

/** Simple own icons on a 24×24 grid. */
const ICONS = {
  previous: 'M6 5h2v14H6zM20 5v14L9.5 12z',
  play: 'M8 5v14l11-7z',
  stop: 'M7 7h10v10H7z',
  next: 'M16 5h2v14h-2zM4 5v14l10.5-7z',
};

function icon(d: string): SVGSVGElement {
  const el = svg('svg', { viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': 'true', focusable: 'false' });
  el.append(svg('path', { d, fill: 'currentColor' }));
  return el;
}

/** A button that does nothing while aria-disabled; it keeps the focus then (like the ⌃⌄ of the list). */
function control(cls: string, d: string, onClick: () => void): HTMLButtonElement {
  const button = h('button', { type: 'button', class: `pb-btn ${cls}` });
  button.append(icon(d));
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') !== 'true') onClick();
  });
  return button;
}

export const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const EMPTY: PlayBarView = { track: null, state: 'empty', seconds: 0, first: null, canPrevious: false, canNext: false };

export function createPlayBar({ onToggle, onPrevious, onNext }: PlayBarOptions) {
  const art = h('div', { class: 'pb-art', 'aria-hidden': 'true' });
  const title = h('strong', { class: 'pb-title' }, PLAYBAR_TEXTS.emptyTitle);
  const sub = h('span', { class: 'pb-sub' }, PLAYBAR_TEXTS.emptyHint);
  const fill = h('i', { class: 'pb-fill' });
  const elapsed = h('span', { class: 'pb-time' }, formatTime(0));
  const total = h('span', { class: 'pb-time' }, formatTime(PREVIEW_SECONDS));
  const previous = control('pb-prev', ICONS.previous, onPrevious);
  const play = control('pb-play', ICONS.play, onToggle);
  const next = control('pb-next', ICONS.next, onNext);
  // Apple's conditions for a preview (docs/deploy.md): its badge, unchanged and at least 30 px high, with the way to the store, and the source.
  const badge = h('a', { class: 'pb-badge', target: '_blank', rel: 'noopener noreferrer' },
    h('img', { src: `${import.meta.env.BASE_URL}badges/get-it-on-itunes-store.svg`, alt: 'Get it on iTunes Store', width: 102, height: 30 }));
  // It keeps the buttons in the middle also while it is empty.
  const offer = h('div', { class: 'pb-end' }, badge, h('span', { class: 'pb-courtesy' }, PLAYBAR_TEXTS.courtesy));
  const el = h('div', { class: 'playbar', role: 'region', 'aria-label': PLAYBAR_TEXTS.region, 'data-state': 'empty' },
    h('div', { class: 'pb-now' }, art, h('div', { class: 'pb-text' }, title, sub)),
    h('div', { class: 'pb-center' },
      h('div', { class: 'pb-transport' }, previous, play, next),
      h('div', { class: 'pb-progress' }, elapsed, h('div', { class: 'pb-track', 'aria-hidden': 'true' }, fill), total)),
    offer);

  let view: PlayBarView = EMPTY;
  let message: string | null = null;
  let messageTimer: ReturnType<typeof setTimeout> | undefined;

  const enable = (button: HTMLButtonElement, label: string, on: boolean) =>
    setAttrs(button, { 'aria-label': label, title: label, 'aria-disabled': on ? null : 'true' });

  function paint(): void {
    const { track, state, seconds, first, canPrevious, canNext } = view;
    title.textContent = track?.title ?? PLAYBAR_TEXTS.emptyTitle;
    sub.textContent = message ?? track?.artist ?? PLAYBAR_TEXTS.emptyHint;
    art.style.backgroundImage = track?.art ? `url("${encodeURI(track.art)}")` : '';
    setAttrs(el, { 'data-state': state, 'data-message': message !== null, 'aria-busy': state === 'loading' ? 'true' : null });
    const on = state !== 'empty';
    enable(play, on ? PLAYBAR_TEXTS.stop : first ? PLAYBAR_TEXTS.play(first) : PLAYBAR_TEXTS.nothing, on || first !== null);
    setAttrs(play, { 'aria-pressed': String(on) });
    // The icon changes only with the state: the button itself stays, so the focus does too.
    if (play.dataset.on !== String(on)) {
      play.dataset.on = String(on);
      play.replaceChildren(icon(on ? ICONS.stop : ICONS.play));
    }
    setAttrs(offer, { 'data-on': Boolean(track && view.store) });
    if (track && view.store) setAttrs(badge, { href: view.store, 'aria-label': PLAYBAR_TEXTS.store(track.title), title: PLAYBAR_TEXTS.store(track.title) });
    else setAttrs(badge, { href: null });
    enable(previous, PLAYBAR_TEXTS.previous, canPrevious);
    enable(next, PLAYBAR_TEXTS.next, canNext);
    const ratio = Math.min(1, Math.max(0, seconds / PREVIEW_SECONDS));
    fill.style.width = `${ratio * 100}%`;
    elapsed.textContent = formatTime(seconds);
  }
  paint();

  return {
    el,
    /** Shows what plays (or the empty bar) and which buttons can be used. */
    update(next: PlayBarView): void {
      // A preview that starts takes the place of an old message.
      if (next.state !== 'empty' && message !== null) {
        clearTimeout(messageTimer);
        message = null;
      }
      view = next;
      paint();
    },
    /** A short message in the second line for a few seconds (no preview, failed). */
    message(text: string): void {
      clearTimeout(messageTimer);
      message = text;
      paint();
      messageTimer = setTimeout(() => {
        message = null;
        paint();
      }, MESSAGE_MS);
    },
  };
}

export type PlayBar = ReturnType<typeof createPlayBar>;

/**
 * On a narrow screen the bar is the last block of the page. While it is in view, `target` (the notices) is lifted above it:
 * the visible height of the bar (+ LIFT_GAP) goes to the CSS variable --playbar-lift on `target` (playbar.css uses it).
 */
export function liftAbove(bar: HTMLElement, target: HTMLElement): void {
  if (typeof IntersectionObserver !== 'function') return;
  const steps = Array.from({ length: 21 }, (_, i) => i / 20);
  new IntersectionObserver((entries) => {
    const entry = entries.at(-1);
    const visible = entry?.isIntersecting ? Math.ceil(entry.intersectionRect.height) : 0;
    target.style.setProperty('--playbar-lift', `${visible > 0 ? visible + LIFT_GAP : 0}px`);
  }, { threshold: steps }).observe(bar);
}
