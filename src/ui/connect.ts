/**
 * '음악 플랫폼 연동': a placeholder for a later feature (docs/backlog.md, last item).
 * It only lists the platforms planned for later. Nothing here connects, signs in or sends a request.
 */
import './connect.css';
import { h } from './dom';

export interface Platform {
  name: string;
  /** One or two letters on a plain grey circle. No logos or brand colours. */
  mark: string;
}

export const PLATFORMS: readonly Platform[] = [
  { name: 'Apple Music', mark: 'A' },
  { name: 'Spotify', mark: 'S' },
  { name: 'YouTube Music', mark: 'Y' },
  { name: '멜론', mark: '멜' },
  { name: '지니', mark: '지' },
  { name: 'FLO', mark: 'F' },
  { name: '벅스', mark: '벅' },
  { name: 'Deezer', mark: 'D' },
  { name: 'Last.fm', mark: 'L' },
  { name: 'ListenBrainz', mark: 'LB' },
];

/**
 * The tiles are plain list items, not buttons: they do nothing yet, so they are no Tab stops.
 * A screen reader reads each as "Apple Music, 준비 중" in the list; the only control is 닫기.
 */
function tile({ name, mark }: Platform): HTMLLIElement {
  return h('li', { class: 'platform', 'aria-disabled': 'true' },
    h('span', { class: 'platform-mark', 'aria-hidden': 'true' }, mark),
    h('span', { class: 'platform-name' }, name),
    h('span', { class: 'platform-soon' }, '준비 중'));
}

/** Escape, 닫기 and a press on the backdrop close it; the focus goes back to `returnTo`. */
export function createConnectDialog(returnTo: () => HTMLElement | null) {
  const done = h('button', { type: 'button', class: 'secondary' }, '닫기');
  const el = h('dialog', { class: 'dialog connect', 'aria-labelledby': 'connect-title', 'aria-describedby': 'connect-text' },
    h('h2', { id: 'connect-title' }, '음악 플랫폼 연동'),
    h('p', { id: 'connect-text', class: 'connect-note' }, '들은 기록을 가져와 추천에 반영하는 기능을 준비하고 있어요.'),
    h('ul', { class: 'platforms', 'aria-label': '연동할 플랫폼 (준비 중)' }, ...PLATFORMS.map(tile)),
    h('div', { class: 'dialog-buttons connect-buttons' }, done));

  const isOpen = () => el.hasAttribute('open');
  const close = (refocus = true) => {
    if (!isOpen()) return;
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
    if (refocus) returnTo()?.focus();
  };

  done.addEventListener('click', () => close());
  // A press on a tile keeps the focus on 닫기 instead of moving it to the dialog.
  el.querySelector('.platforms')!.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      // 닫기 is the only control, so the focus stays on it.
      e.preventDefault();
      done.focus();
    }
  });
  // A press on the dialog element itself, outside its content, is a press on the backdrop.
  el.addEventListener('click', (e) => {
    if (e.target !== el) return;
    const r = el.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside || r.width === 0) close();
  });

  return {
    el,
    /** `refocus` false when the page behind goes away (the profile was deleted). */
    close,
    open(): void {
      if (isOpen()) return;
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      done.focus();
    },
  };
}
