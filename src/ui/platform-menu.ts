/**
 * '음악 플랫폼' in the profile menu: where a recommendation card opens a song (platform.ts).
 * Only the available platforms can be chosen; the others are greyed out like in '들은 기록 가져오기' (connect.ts).
 * The choice is kept in the profile in this browser and never sent to the server (tasteOf leaves it out).
 */
import './connect.css';
import './platform-menu.css';
import { h, setAttrs } from './dom';
import type { Profile } from './profile';
import { cleanPlatform, MUSIC_PLATFORMS, type MusicPlatform, type PlatformId } from './platform';

/** The text of the menu item; the current platform is added after it as smaller text. */
export const PLATFORM_MENU_TEXT = '음악 플랫폼';

/** The platform a card should open, also before there is a profile. */
export const currentPlatform = (profile: Pick<Profile, 'platform'> | null | undefined): PlatformId => cleanPlatform(profile?.platform);

export const platformName = (id: PlatformId) => MUSIC_PLATFORMS.find((p) => p.id === id)!.name;

/** What a screen reader hears after a choice. */
export const platformMessage = (id: PlatformId) => `이제 ${platformName(id)}에서 열려요.`;

/** Shows the current platform in the menu item: "음악 플랫폼 · YouTube". The button stays the same element, so the menu keeps working. */
export function showPlatformInMenu(menu: HTMLElement, id: PlatformId): void {
  const row = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.startsWith(PLATFORM_MENU_TEXT));
  if (!row) return;
  const name = platformName(id);
  if (row.querySelector('.menu-sub')?.textContent === ` · ${name}`) return;
  row.replaceChildren(PLATFORM_MENU_TEXT, h('span', { class: 'menu-sub' }, ` · ${name}`));
}

export interface PlatformDialogOptions {
  current: () => PlatformId;
  /** Called for every choice of an available platform, also the current one, so that each choice is saved and confirmed. */
  onChoose: (id: PlatformId) => void;
  /** Where the focus goes when the dialog closes: the profile button. */
  returnTo: () => HTMLElement | null;
}

/**
 * A radio group of tiles. Arrow keys move over the available tiles only and choose as they move (a radio group's usual way);
 * the unavailable ones are read as "Apple Music, 준비 중, 흐리게 표시됨" and cannot be chosen.
 * Escape, 닫기 and a press on the backdrop close it.
 */
export function createPlatformDialog({ current, onChoose, returnTo }: PlatformDialogOptions) {
  const tiles = MUSIC_PLATFORMS.map(tile);
  const group = h('div', { class: 'platforms platform-choice', role: 'radiogroup', 'aria-labelledby': 'platform-title' }, ...tiles);
  const done = h('button', { type: 'button', class: 'secondary' }, '닫기');
  const el = h('dialog', { class: 'dialog platform-dialog', 'aria-labelledby': 'platform-title', 'aria-describedby': 'platform-text' },
    h('h2', { id: 'platform-title' }, '음악 플랫폼 선택'),
    h('p', { id: 'platform-text', class: 'connect-note' }, '‘최종 선택’에서 카드를 누르면 노래가 이 플랫폼에서 열려요.'),
    group,
    h('div', { class: 'dialog-buttons platform-buttons' }, done));

  const available = MUSIC_PLATFORMS.flatMap((p, i) => (p.available ? [tiles[i]!] : []));

  /** Marks the current platform; only it is a Tab stop. */
  const sync = () => {
    const now = current();
    MUSIC_PLATFORMS.forEach((p, i) => {
      const on = p.id === now;
      setAttrs(tiles[i]!, { 'aria-checked': String(on), tabindex: on ? 0 : -1 });
    });
  };

  const choose = (p: MusicPlatform) => {
    if (!p.available) return;
    onChoose(p.id);
    sync();
  };

  const isOpen = () => el.hasAttribute('open');
  const close = (refocus = true) => {
    if (!isOpen()) return;
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
    if (refocus) returnTo()?.focus();
  };

  tiles.forEach((t, i) => {
    const p = MUSIC_PLATFORMS[i]!;
    t.addEventListener('click', () => {
      choose(p);
      if (p.available) t.focus();
    });
  });
  // A press on a greyed tile keeps the focus where it is.
  group.addEventListener('mousedown', (e) => {
    if ((e.target as Element).closest('[aria-disabled="true"]')) e.preventDefault();
  });
  group.addEventListener('keydown', (e) => {
    const at = available.indexOf(document.activeElement as HTMLButtonElement);
    const n = available.length;
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      const next = available[((to % n) + n) % n]!;
      if (next === document.activeElement) return;
      next.focus();
      choose(MUSIC_PLATFORMS[tiles.indexOf(next)]!);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      const i = tiles.indexOf(document.activeElement as HTMLButtonElement);
      if (i >= 0) choose(MUSIC_PLATFORMS[i]!);
    }
  });
  done.addEventListener('click', () => close());
  el.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    close();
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
      sync();
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      (tiles.find((t) => t.getAttribute('aria-checked') === 'true') ?? done).focus();
    },
  };
}

/** A button with role radio. An unavailable one is aria-disabled, not disabled, so a screen reader still finds it. */
function tile({ name, mark, available }: MusicPlatform): HTMLButtonElement {
  return h('button', { type: 'button', role: 'radio', class: 'platform platform-option', 'aria-checked': 'false', tabindex: -1, 'aria-disabled': available ? null : 'true' },
    h('span', { class: 'platform-mark', 'aria-hidden': 'true' }, mark),
    h('span', { class: 'platform-name' }, name),
    available ? null : h('span', { class: 'platform-soon' }, '준비 중'));
}
