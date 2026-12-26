/**
 * The play bar at the bottom: a floating, translucent mini player. For now it is a MOCK: every control is disabled and
 * nothing calls `setTrack` or `setProgress` yet. Connecting it to the 10-second preview (preview.ts) is the last item
 * of docs/backlog.md ('하단 재생 바 연동').
 */
import { h, setAttrs, svg } from './dom';
import './playbar.css';

export const PLAYBAR_TEXTS = {
  region: '재생 바 (준비 중)',
  emptyTitle: '재생 중인 곡 없음',
  emptyHint: '미리듣기 연결 준비 중',
  previous: '이전 곡 (준비 중)',
  play: '재생 (준비 중)',
  next: '다음 곡 (준비 중)',
  volume: '음량 (준비 중)',
};

export interface PlayBarTrack {
  title: string;
  artist: string;
  /** Address of the cover; without it the neutral gradient stays. */
  art?: string | null;
}

/** Simple own icons on a 24×24 grid. */
const ICONS = {
  previous: 'M6 5h2v14H6zM20 5v14L9.5 12z',
  play: 'M8 5v14l11-7z',
  next: 'M16 5h2v14h-2zM4 5v14l10.5-7z',
  volume: 'M4 9h4l5-4v14l-5-4H4z',
  waves: 'M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12',
};

/** `waves` are drawn as lines, the rest filled. */
function icon(d: string, waves?: string): SVGSVGElement {
  const el = svg('svg', { viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': 'true', focusable: 'false' });
  el.append(svg('path', { d, fill: 'currentColor' }));
  if (waves) el.append(svg('path', { d: waves, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round' }));
  return el;
}

/** A control that is shown but cannot be used yet: not focusable, announced as disabled. */
function control(cls: string, label: string, d: string, waves?: string): HTMLButtonElement {
  const button = h('button', { type: 'button', class: `pb-btn ${cls}`, 'aria-label': label, 'aria-disabled': 'true', tabindex: -1 });
  button.append(icon(d, waves));
  return button;
}

export const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function createPlayBar() {
  const art = h('div', { class: 'pb-art', 'aria-hidden': 'true' });
  const title = h('strong', { class: 'pb-title' }, PLAYBAR_TEXTS.emptyTitle);
  const sub = h('span', { class: 'pb-sub' }, PLAYBAR_TEXTS.emptyHint);
  const fill = h('i', { class: 'pb-fill' });
  const elapsed = h('span', { class: 'pb-time' }, formatTime(0));
  const total = h('span', { class: 'pb-time' }, formatTime(10));
  const volume = control('pb-volume', PLAYBAR_TEXTS.volume, ICONS.volume, ICONS.waves);
  const el = h('div', { class: 'playbar', role: 'region', 'aria-label': PLAYBAR_TEXTS.region, 'data-state': 'empty' },
    h('div', { class: 'pb-now' }, art, h('div', { class: 'pb-text' }, title, sub)),
    h('div', { class: 'pb-center' },
      h('div', { class: 'pb-transport' },
        control('pb-prev', PLAYBAR_TEXTS.previous, ICONS.previous),
        control('pb-play', PLAYBAR_TEXTS.play, ICONS.play),
        control('pb-next', PLAYBAR_TEXTS.next, ICONS.next)),
      h('div', { class: 'pb-progress' }, elapsed, h('div', { class: 'pb-track', 'aria-hidden': 'true' }, fill), total)),
    h('div', { class: 'pb-end' }, volume));

  return {
    el,
    /** Shows a song, or the empty state for null. Not called anywhere yet (backlog: '하단 재생 바 연동'). */
    setTrack(track: PlayBarTrack | null): void {
      title.textContent = track?.title ?? PLAYBAR_TEXTS.emptyTitle;
      sub.textContent = track?.artist ?? PLAYBAR_TEXTS.emptyHint;
      art.style.backgroundImage = track?.art ? `url("${encodeURI(track.art)}")` : '';
      setAttrs(el, { 'data-state': track ? 'track' : 'empty' });
      if (!track) this.setProgress(0, 10);
    },
    /** Moves the thin bar and the times. */
    setProgress(seconds: number, totalSeconds: number): void {
      const ratio = totalSeconds > 0 ? Math.min(1, Math.max(0, seconds / totalSeconds)) : 0;
      fill.style.width = `${ratio * 100}%`;
      elapsed.textContent = formatTime(seconds);
      total.textContent = formatTime(totalSeconds);
    },
  };
}

export type PlayBar = ReturnType<typeof createPlayBar>;
