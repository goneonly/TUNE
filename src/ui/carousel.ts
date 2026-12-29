/**
 * '최종 선택': the current recommendations as cards in a row that goes round and round.
 * The row drifts slowly to the left and stops while the pointer is on it, while a card has the focus, while it is dragged,
 * and when the page is hidden; with reduced motion it does not drift at all.
 * Only one copy of the cards can be reached by keyboard and screen readers; the copies around it are pictures of it (aria-hidden).
 * Pressing a card opens the song on the platform chosen in the profile menu. It does not record a listen.
 */
import './carousel.css';
import type { Song } from '../core/types';
import { addCover } from './art';
import { createBackClose } from './back-close';
import { coverUrl } from './cover';
import { h } from './dom';
import { MUSIC_PLATFORMS, songUrl, type PlatformId } from './platform';
import { createTasteRank } from './taste-rank';
import { artistLabel } from './text';

export const FINAL_TEXTS = {
  button: '최종 선택',
  title: '나를 위한 추천',
  opensOn: (name: string) => `${name}에서 열려요`,
  close: '닫기',
  notReady: '이 플랫폼은 아직 준비 중이에요',
  noAlbum: '앨범 정보 없음',
  hint: '끌거나 휠, 방향키로 넘겨 보세요',
};

/** Pixels per second of the drift. */
export const DRIFT_SPEED = 28;
/** After a drag or a wheel turn the row waits this long before it drifts again. */
const RESUME_MS = 1600;
/** A move shorter than this is a press, not a drag. */
const DRAG_PX = 6;
/** Card width plus the gap, when it cannot be measured (jsdom). */
const FALLBACK_PITCH = 264;

/** '앨범 (2019)', '(2019)', '앨범', or '앨범 정보 없음'. */
export function albumText(song: Pick<Song, 'album' | 'releaseDate'>): string {
  const album = song.album?.trim() || '';
  const year = /^(\d{4})/.exec(song.releaseDate ?? '')?.[1] ?? '';
  if (album && year) return `${album} (${year})`;
  if (album) return album;
  if (year) return `(${year})`;
  return FINAL_TEXTS.noAlbum;
}

/** The album line as two parts: the name may be cut short, the year always shows. */
function albumParts(song: Pick<Song, 'album' | 'releaseDate'>): Node[] {
  const album = song.album?.trim() || '';
  const year = /^(\d{4})/.exec(song.releaseDate ?? '')?.[1] ?? '';
  if (!album || !year) return [h('span', { class: 'fp-album-name' }, albumText(song))];
  return [h('span', { class: 'fp-album-name' }, album), h('span', { class: 'fp-year' }, `\u00a0(${year})`)];
}

const platformName = (id: PlatformId) => MUSIC_PLATFORMS.find((p) => p.id === id)?.name ?? id;

export interface FinalPickOptions {
  /** The platform chosen in the profile menu, read whenever it is needed. */
  platform: () => PlatformId;
  /** Opens a page; window.open in a new tab without opener or referrer by default. */
  openUrl?: (url: string) => void;
}

export function createFinalPick({ platform, openUrl = (url) => void window.open(url, '_blank', 'noopener,noreferrer') }: FinalPickOptions) {
  let songs: Song[] = [];
  let signature = '';

  const button = h('button', { type: 'button', class: 'final-pick-button', disabled: true, 'aria-haspopup': 'dialog' }, FINAL_TEXTS.button);
  const note = h('p', { id: 'final-pick-note', class: 'fp-note' });
  const message = h('p', { class: 'fp-message', role: 'status' });
  const closeButton = h('button', { type: 'button', class: 'secondary fp-close' }, FINAL_TEXTS.close);
  const track = h('ul', { class: 'fp-track', 'aria-label': '추천 곡' });
  /** '내 음악 취향' below the cards (taste-rank.ts); fed by updateTaste. */
  const tasteRank = createTasteRank();
  const viewport = h('div', { class: 'fp-viewport' }, track);
  const heading = h('h2', { id: 'final-pick-title' }, FINAL_TEXTS.title);
  const el = h('dialog', { class: 'final-pick', 'aria-labelledby': 'final-pick-title', 'aria-describedby': 'final-pick-note' },
    h('div', { class: 'fp-top' }, closeButton),
    h('div', { class: 'fp-body' },
      h('div', { class: 'fp-head' }, heading, note),
      viewport,
      h('p', { class: 'fp-hint', 'aria-hidden': 'true' }, FINAL_TEXTS.hint),
      message,
      tasteRank.el));

  // ---- Cards ---------------------------------------------------------------

  /** The real cards: buttons, in rank order. */
  let cards: HTMLButtonElement[] = [];
  /** Copies of the set before the real one, and copies in all. */
  let before = 1;
  let copies = 3;
  let pitch = FALLBACK_PITCH;
  let setWidth = FALLBACK_PITCH;
  let viewWidth = 0;
  let cardWidth = FALLBACK_PITCH - 24;

  /** The small cover is there already (the list has it) and shows until the large one has come: a new one can take the server many seconds. */
  function cardContent(song: Song, rank: number): Node[] {
    const img = h('img', { class: 'fp-art', src: coverUrl(song.id), alt: '', draggable: 'false', width: 240, height: 200 });
    return [
      h('span', { class: 'fp-art-box', 'aria-hidden': 'true' }, addCover(addCover(h('span', { class: 'fp-art-layer' }, img), song, 250), song, 500),
        h('span', { class: 'fp-rank' }, String(rank))),
      h('span', { class: 'fp-text' },
        h('span', { class: 'fp-title' }, song.title),
        h('span', { class: 'fp-meta' },
          h('span', { class: 'fp-artist' }, artistLabel(song.artist)),
          h('span', { class: 'fp-album', title: albumText(song) }, ...albumParts(song)))),
    ];
  }

  function label(song: Song, rank: number): string {
    return `${rank}위 ${song.title}, ${artistLabel(song.artist)}, ${albumText(song)}`;
  }

  function build(): void {
    const focused = cards.findIndex((c) => c === document.activeElement);
    const focusedId = focused >= 0 ? songs[focused]?.id : undefined;
    measure();
    const items: HTMLLIElement[] = [];
    cards = [];
    for (let copy = 0; copy < copies; copy++) {
      songs.forEach((song, i) => {
        const real = copy === before;
        const card = real
          ? h('button', { type: 'button', class: 'fp-card', 'data-index': i, 'aria-label': label(song, i + 1) }, ...cardContent(song, i + 1))
          : h('div', { class: 'fp-card', 'data-index': i }, ...cardContent(song, i + 1));
        if (real) cards.push(card as HTMLButtonElement);
        items.push(real ? h('li', {}, card) : h('li', { 'aria-hidden': 'true', 'data-clone': '' }, card));
      });
    }
    track.replaceChildren(...items);
    measure();
    if (focusedId !== undefined) {
      const again = songs.findIndex((s) => s.id === focusedId);
      (cards[again] ?? cards[0])?.focus();
    }
    normalize(true);
    apply();
  }

  /** Card pitch, the width of one set and how many copies cover the view on both sides. */
  function measure(): void {
    const first = track.querySelector<HTMLElement>('.fp-card');
    const second = track.children[1]?.querySelector<HTMLElement>('.fp-card');
    const a = first?.getBoundingClientRect();
    const b = second?.getBoundingClientRect();
    pitch = a && b && b.left - a.left > 0 ? b.left - a.left : (a?.width ? a.width + 24 : FALLBACK_PITCH);
    cardWidth = a?.width || pitch - 24;
    setWidth = Math.max(1, songs.length) * pitch;
    viewWidth = viewport.clientWidth || 1280;
    before = Math.max(1, Math.ceil(viewWidth / setWidth));
    const needed = 2 * before + 2;
    if (needed !== copies && track.children.length) {
      copies = needed;
      // The number of copies depends on the width: build again with the new number.
      if (track.children.length !== copies * songs.length) queueMicrotask(() => { if (isOpen()) build(); });
    } else copies = needed;
  }

  // ---- Position --------------------------------------------------------------

  /** How far the view is scrolled into the track, in pixels. The real set starts at before * setWidth. */
  let scroll = 0;
  /** Where a keyboard move is gliding to. */
  let glide: number | null = null;
  let hovering = false;
  let dragging = false;
  let pausedUntil = 0;
  let frame = 0;
  let last = 0;

  const lo = () => before * setWidth;

  /** Moves by whole sets, which looks the same. `strict`: back into the real set; else only when the view would run off the copies. */
  function normalize(strict: boolean): void {
    if (!songs.length) return;
    const min = strict ? lo() : 0;
    const max = strict ? lo() + setWidth : copies * setWidth - viewWidth;
    let shift = 0;
    while (scroll + shift < min) shift += setWidth;
    while (scroll + shift >= max && scroll + shift - setWidth >= (strict ? min : 0)) shift -= setWidth;
    scroll += shift;
    if (glide !== null) glide += shift;
  }

  function apply(): void {
    track.style.transform = `translate3d(${(-scroll).toFixed(2)}px, 0, 0)`;
  }

  const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const focusInside = () => track.contains(document.activeElement);
  const paused = () => hovering || dragging || focusInside() || document.hidden || performance.now() < pausedUntil || reducedMotion();

  function tick(now: number): void {
    frame = 0;
    if (!isOpen()) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (glide !== null) {
      const step = (glide - scroll) * Math.min(1, dt * 12);
      scroll = Math.abs(glide - scroll) < 0.5 ? glide : scroll + step;
      if (scroll === glide) glide = null;
    } else if (!paused()) scroll += DRIFT_SPEED * dt;
    normalize(!focusInside() && glide === null);
    apply();
    frame = requestAnimationFrame(tick);
  }

  function startLoop(): void {
    if (frame || typeof requestAnimationFrame !== 'function') return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function stopLoop(): void {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }

  /** Brings the real card i into the middle, going the short way round. */
  function center(i: number, smooth: boolean): void {
    const target = lo() + i * pitch + cardWidth / 2 - viewWidth / 2;
    const from = glide ?? scroll;
    // The same picture lies every setWidth: jump unseen to the copy nearest to the target, then glide.
    const sets = Math.round((from - target) / setWidth);
    scroll -= sets * setWidth;
    if (glide !== null) glide -= sets * setWidth;
    if (smooth && !reducedMotion()) glide = target;
    else {
      scroll = target;
      glide = null;
    }
    apply();
  }

  /** True when the real card is fully in the view. */
  function visible(i: number): boolean {
    const left = lo() + i * pitch - scroll;
    return left >= 0 && left + cardWidth <= viewWidth;
  }

  // ---- Pressing ----------------------------------------------------------------

  let messageTimer: ReturnType<typeof setTimeout> | undefined;

  function press(i: number): void {
    const song = songs[i];
    if (!song) return;
    const url = songUrl(song, platform());
    if (!url) {
      message.textContent = FINAL_TEXTS.notReady;
      clearTimeout(messageTimer);
      messageTimer = setTimeout(() => { message.textContent = ''; }, 4000);
      return;
    }
    openUrl(url);
  }

  /** The press that ends a drag does not count. */
  let dragged = false;

  track.addEventListener('click', (e) => {
    if (dragged) {
      dragged = false;
      e.preventDefault();
      return;
    }
    const card = (e.target as Element).closest<HTMLElement>('.fp-card');
    if (!card) return;
    press(Number(card.dataset.index));
  });

  track.addEventListener('keydown', (e) => {
    const i = cards.indexOf(e.target as HTMLButtonElement);
    if (i < 0 || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + cards.length) % cards.length;
    // Right from the last card is the first one again, which comes next in the row: center() goes the short way.
    cards[next]!.focus({ preventScroll: true });
    center(next, true);
  });

  track.addEventListener('focusin', (e) => {
    const i = cards.indexOf(e.target as HTMLButtonElement);
    if (i >= 0 && !visible(i) && glide === null) center(i, true);
  });

  viewport.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hovering = true; });
  viewport.addEventListener('pointerleave', () => { hovering = false; });

  let pointer: { id: number; x: number; scroll: number } | null = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointer) return;
    dragged = false;
    pointer = { id: e.pointerId, x: e.clientX, scroll };
    glide = null;
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    const dx = e.clientX - pointer.x;
    if (!dragging && Math.abs(dx) < DRAG_PX) return;
    if (!dragging) {
      dragging = true;
      viewport.setAttribute('data-dragging', '');
      try { viewport.setPointerCapture(e.pointerId); } catch { /* jsdom */ }
    }
    scroll = pointer.scroll - dx;
    normalize(false);
    apply();
  });
  const endPointer = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    if (dragging) {
      dragged = true;
      // A drag that ends outside the cards fires no click: forget it soon.
      setTimeout(() => { dragged = false; }, 0);
      pausedUntil = performance.now() + RESUME_MS;
    }
    dragging = false;
    pointer = null;
    viewport.removeAttribute('data-dragging');
  };
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);

  viewport.addEventListener('wheel', (e) => {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewWidth : 1;
    const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
    if (!delta) return;
    e.preventDefault();
    glide = null;
    scroll += delta;
    normalize(false);
    apply();
    pausedUntil = performance.now() + RESUME_MS;
  }, { passive: false });

  // ---- Opening and closing ------------------------------------------------------

  const isOpen = () => el.hasAttribute('open');

  function writeNote(): void {
    note.textContent = FINAL_TEXTS.opensOn(platformName(platform()));
  }

  function open(): void {
    if (isOpen() || !songs.length) return;
    writeNote();
    message.textContent = '';
    if (typeof el.showModal === 'function') {
      try { el.showModal(); } catch { el.setAttribute('open', ''); }
    } else el.setAttribute('open', '');
    document.documentElement.setAttribute('data-final-pick', '');
    build();
    center(0, false);
    // The view starts a little to the left of the first card, so that the row looks endless at once.
    scroll -= pitch * 0.5;
    normalize(true);
    apply();
    // 닫기 first: focus on a card would stop the drift. Tab goes on to the cards.
    closeButton.focus({ preventScroll: true });
    startLoop();
    back.opened();
  }

  function close(refocus = true): void {
    if (!isOpen()) return;
    stopLoop();
    if (typeof el.close === 'function') {
      try { el.close(); } catch { el.removeAttribute('open'); }
    } else el.removeAttribute('open');
    el.removeAttribute('open');
    document.documentElement.removeAttribute('data-final-pick');
    hovering = dragging = false;
    pointer = null;
    if (refocus) button.focus({ preventScroll: true });
    back.closed();
  }

  const back = createBackClose('final-pick', {
    isOpen, close: () => close(),
    open: () => {
      // Nothing opens over the questions of the sign-up.
      if (!button.closest('[inert], [hidden]')) open();
      return isOpen();
    },
  });

  button.addEventListener('click', open);
  closeButton.addEventListener('click', () => close());
  el.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      // The focus stays inside: 닫기 and the real cards, round and round.
      const stops: HTMLElement[] = [closeButton, ...cards];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      const next = at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      stops[next]!.focus({ preventScroll: true });
    }
  });
  // The dialog fills the window whatever is in it. The size of the row would change with the cards that are built here, while it is being reported.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (isOpen()) { const keep = scroll - lo(); build(); scroll = lo() + keep; normalize(true); apply(); } }).observe(el);

  return {
    button,
    el,
    get isOpen(): boolean { return isOpen(); },
    open,
    close,
    /** The genre shares of '내 음악 취향' (core genreShares), shown below the cards. */
    updateTaste: tasteRank.update,
    /** The recommendations in rank order, and the name of the chosen category. Empty: the button is disabled and an open view closes. */
    update(next: readonly Song[], category: string | null = null): void {
      heading.textContent = category ? `${category} 추천` : FINAL_TEXTS.title;
      const sig = JSON.stringify(next.map((s) => [s.id, s.title, s.artist, s.album ?? null, s.releaseDate, s.cover ?? false]));
      button.disabled = next.length === 0;
      if (!next.length) {
        songs = [];
        signature = sig;
        if (isOpen()) close();
        return;
      }
      if (isOpen()) writeNote();
      if (sig === signature) return;
      signature = sig;
      songs = [...next];
      if (isOpen()) build();
    },
  };
}
