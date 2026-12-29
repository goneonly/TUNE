/** The search field at the top (design doc 7.4): the server finds the songs, this file keeps the window calm while the answers come. */
import { asksServices, isAbort, toApiError } from '../api/client';
import { checkHint } from '../api/place';
import type { Api, SearchMode, SearchResponse, SongBrief } from '../api/types';
import { mergeEvidence, readIntent } from '../core/intent';
import { h, setAttrs, syncRows } from './dom';
import './search.css';
import { artistLabel } from './text';
import { tile } from './tile';

/** Stored songs and artists come first; the services are asked only when typing has paused. */
export const LOCAL_DELAY_MS = 80;
export const REMOTE_DELAY_MS = 400;
const MAX_SONGS = 8;
const MAX_ARTISTS = 3;
const MAX_ARTIST_SONGS = 10;
/** An artist was searched and fewer songs of it than this were found: its most listened songs are asked for. */
const FEW_SONGS = 3;
/** So long after the first rows of a query their places are fixed: a later answer only adds rows below them, at most so many. */
export const SETTLE_MS = 1500;
const MAX_LATE = 4;
/** So long the small line says that more is looked for. Slower answers are still taken. */
export const MORE_MS = 8000;
/** The mouse or the arrow keys rest on a row for this long: that song is probably meant. */
export const REST_MS = 150;

const SEARCHING = '찾고 있어요';
/** Below rows that are there already. */
const MORE = '더 찾는 중';
const NOTHING = '찾는 노래가 없어요. 가수 이름을 함께 입력해 보세요.';
/** Only for a server that cannot be reached; a server that answered with an error is running. */
const FAILED_OFFLINE = `검색하지 못했어요. ${checkHint()}`;
const FAILED = '검색하지 못했어요. 잠시 뒤에 다시 시도해 주세요.';
const SONGS_FAILED = '인기곡을 불러오지 못했어요.';
const NO_SONGS = '이 가수의 노래를 찾지 못했어요.';
export const SEARCH_TEXTS = {
  heard: '들었어요',
  /** Read with the field: the two buttons of a row are for the mouse and the finger only. */
  how: '노래를 고르면 노래 화면이 열려요. 거기서 들었어요를 누를 수 있어요.',
};

export { asksServices };

interface Row {
  /** `song:<id>` or `artist:<id>`: what the highlight remembers, so a late answer cannot move it. */
  key: string;
  kind: 'song' | 'artist';
  id: string;
  title: string;
  /** The artist of a song. */
  artist: string;
  /** A song with an album cover (art.ts). */
  cover?: boolean;
}

const songRow = ({ id, title, artist, cover }: SongBrief): Row => ({ key: `song:${id}`, kind: 'song', id, title, artist: artistLabel(artist), cover });
/** The small colour tile of a song row, with its album cover on top when it has one. */
const thumb = (row: Row) => {
  const el = tile(row.id, row.cover);
  el.classList.add('search-tile');
  return el;
};
const briefOf = ({ id, title, artist, cover }: Row): SongBrief => ({ id, title, artist, ...(cover ? { cover } : {}) });
const unique = <T extends { id: string }>(items: readonly T[]) => items.filter((item, i) => items.findIndex((o) => o.id === item.id) === i);

export interface SearchOptions {
  api: Pick<Api, 'search' | 'artistSongs'>;
  /** Short note shown next to a result, such as "추천 중". */
  noteFor: (id: string) => string;
  /** A song row was chosen: its page opens. Nothing is recorded. */
  onPick: (song: SongBrief) => void;
  /** 들었어요 on a song row: it is recorded. */
  onListen: (song: SongBrief) => void;
  /** This song will probably be picked: the first one of the complete results, or the one that the hand or the arrow keys rest on. */
  onLikely?: (id: string) => void;
  /** The ▶ of a song row (preview.ts); without it there are none. */
  preview?: { button: () => HTMLButtonElement; assign: (button: HTMLButtonElement, song: SongBrief) => void };
}

/**
 * Search field with a result list (ARIA combobox pattern: focus stays in the field).
 * An option may hold no buttons, so ▶ and 들었어요 stand beside it in the row, out of the Tab order and hidden from screen readers:
 * the page that the option opens has both.
 */
export function createSearch({ api, noteFor, onPick, onListen, onLikely, preview }: SearchOptions): HTMLElement {
  const input = h('input', {
    type: 'text', class: 'search-input', placeholder: '노래 제목이나 가수 검색', 'aria-label': '노래 제목이나 가수 검색',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'search-list', 'aria-autocomplete': 'list', 'aria-describedby': 'search-how',
    autocomplete: 'off', spellcheck: 'false',
  });
  const list = h('ul', { id: 'search-list', role: 'listbox', 'aria-label': '검색 결과' });
  const empty = h('p', { class: 'search-empty' });
  const more = h('p', { class: 'search-more' }, MORE);
  const status = h('span', { class: 'sr-only', role: 'status' });
  const popup = h('div', { class: 'search-popup', hidden: true }, list, empty, more);
  const how = h('span', { id: 'search-how', hidden: true }, SEARCH_TEXTS.how);
  const el = h('div', { class: 'search', role: 'search' }, input, popup, status, how);

  let rows: Row[] = [];
  let activeKey: string | null = null;
  /** The results of the query that is being searched. */
  let parts: Partial<Record<SearchMode, Pick<SearchResponse, 'songs' | 'artists' | 'evidence'>>> = {};
  /** More songs of the artist that was searched; null until they were asked for. */
  let extra: SongBrief[] | null = null;
  let waiting = new Set<SearchMode | 'more'>();
  /** The modes that failed, with the code of the error. */
  let failed = new Map<SearchMode, string>();
  let asked = 0;
  /** The first picture of a new query starts with the first row; later ones keep what is highlighted. */
  let fresh = true;
  /** The first rows of this query are there. */
  let settling = false;
  /** How many rows stood when their places were fixed; null before that. */
  let settled: number | null = null;
  /** MORE_MS have passed. */
  let quiet = false;
  let controller: AbortController | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** The first song of this query was named as the likely one. */
  let guessed = false;

  const likely = (row: Row | undefined) => { if (row?.kind === 'song') onLikely?.(row.id); };
  function restOn(key: string | undefined): void {
    clearTimeout(resting);
    if (key) resting = setTimeout(() => likely(rows.find((row) => row.key === key)), REST_MS);
  }

  function cancel(): void {
    clearTimeout(resting);
    guessed = false;
    controller?.abort();
    controller = null;
    timers.forEach(clearTimeout);
    timers = [];
    waiting = new Set();
    settling = false;
    settled = null;
    quiet = false;
  }

  const active = () => rows.findIndex((row) => row.key === activeKey);

  /** scroll: not for a late answer, which leaves the list where the person scrolled it. */
  function highlight(scroll = true): void {
    const at = active();
    [...list.children].forEach((row, i) => {
      row.firstElementChild!.setAttribute('aria-selected', String(i === at));
      setAttrs(row, { 'data-active': i === at });
    });
    const row = list.children[at];
    setAttrs(input, { 'aria-activedescendant': row?.firstElementChild!.id ?? null });
    if (scroll) row?.scrollIntoView?.({ block: 'nearest' });
  }

  /** Only a text that changed: writing the same one again could be read again. */
  function say(text: string): void {
    if (status.textContent !== text) status.textContent = text;
  }

  function summary(): string {
    const count = (kind: Row['kind']) => rows.filter((row) => row.kind === kind).length;
    return `검색 결과 ${[count('artist') && `가수 ${count('artist')}팀`, count('song') && `노래 ${count('song')}곡`].filter(Boolean).join(', ')}`;
  }

  function createRow(i: number): HTMLElement {
    const play = preview?.button() ?? null;
    play?.setAttribute('tabindex', '-1');
    const heard = h('button', { type: 'button', class: 'search-heard', tabindex: -1 }, SEARCH_TEXTS.heard);
    return h('li', { role: 'none' }, h('div', { id: `search-option-${i}`, role: 'option' }), h('span', { class: 'search-tools', 'aria-hidden': 'true' }, play, heard));
  }

  /** Draws `rows`. `message` is what to say when there are none. */
  function paint(message: string, busy: boolean): void {
    if (fresh) {
      activeKey = null;
      fresh = false;
    }
    if (active() < 0) activeKey = rows[0]?.key ?? null;
    syncRows(list, rows, createRow, (item, row) => {
      const [option, tools] = item.children as unknown as [HTMLElement, HTMLElement];
      const isSong = row.kind === 'song';
      const note = isSong ? noteFor(row.id) : '';
      item.dataset.kind = row.kind;
      setAttrs(option, { 'aria-label': isSong ? [row.title, row.artist, note].filter(Boolean).join(', ') : `${row.title}, 가수`, title: isSong ? `${row.title} — ${row.artist}` : null });
      option.replaceChildren(...(isSong
        ? [thumb(row), h('span', { class: 'search-names' }, h('span', { class: 'search-title' }, row.title),
          h('span', { class: 'search-line' }, h('span', { class: 'search-artist' }, row.artist), note ? h('span', { class: 'search-note' }, note) : null))]
        : [h('span', { class: 'search-tile search-artist-mark', 'aria-hidden': 'true' }), h('span', { class: 'search-title' }, row.title), h('span', { class: 'search-kind' }, '가수')]));
      tools.hidden = !isSong;
      const play = tools.querySelector<HTMLButtonElement>('.preview-play');
      if (isSong && play) preview!.assign(play, briefOf(row));
    });
    list.hidden = !rows.length;
    empty.hidden = rows.length > 0;
    empty.textContent = message;
    more.hidden = !rows.length || !busy || quiet;
    // Said once when the places are fixed and once at the end, not for every answer.
    if (!busy) say(rows.length ? summary() : message);
    else if (settled === null || !rows.length) say(SEARCHING);
    popup.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(settled === null);
  }

  /**
   * What the query is for decides the order (core/intent.ts): a song or a song with its artist: the songs first;
   * an artist: that artist, its songs, then other artists. Without evidence the artists stand first.
   */
  function render(): void {
    const artists = unique(parts.artists?.artists ?? parts.local?.artists ?? []).slice(0, MAX_ARTISTS);
    const evidence = mergeEvidence([parts.local?.evidence, parts.songs?.evidence, parts.artists?.evidence]);
    const { first } = readIntent(evidence);
    const isArtist = first === 'artists' && (evidence?.artist ?? 0) > 0 && artists.length > 0;
    const found = unique(parts.songs?.songs ?? parts.local?.songs ?? []);
    if (isArtist && found.length < FEW_SONGS && !waiting.size && extra === null) askMore(artists[0]!.id);
    const songs = unique([...found, ...(extra ?? [])]).slice(0, MAX_SONGS).map(songRow);
    const people = artists.map(({ id, name }): Row => ({ key: `artist:${id}`, kind: 'artist', id, title: name, artist: '' }));
    const ordered = first === 'songs' ? [...songs, ...people] : isArtist ? [people[0]!, ...songs, ...people.slice(1)] : [...people, ...songs];
    if (settled === null) rows = ordered;
    else rows = [...rows, ...ordered.filter(({ key }) => !rows.some((row) => row.key === key))].slice(0, settled + MAX_LATE);
    if (rows.length && !settling) {
      settling = true;
      timers.push(setTimeout(settle, SETTLE_MS));
    }
    // Before the services have named their songs the first row is often another song that only holds the words.
    if (!guessed && !waiting.has('local') && !waiting.has('songs') && rows.length) {
      guessed = true;
      likely(rows[0]);
    }
    const busy = waiting.size > 0;
    const allFailed = failed.size === asked;
    paint(busy ? SEARCHING : allFailed ? ([...failed.values()].every((code) => code === 'offline') ? FAILED_OFFLINE : FAILED) : NOTHING, busy);
  }

  function settle(): void {
    if (!rows.length) return;
    settled = rows.length;
    if (waiting.size) say(summary());
  }

  /** Only after everything else has answered, so that the first results come as fast as ever. */
  function askMore(artistId: string): void {
    const mine = controller;
    if (!mine) return;
    extra = [];
    waiting.add('more');
    const finish = (songs: SongBrief[]) => {
      if (mine !== controller) return;
      extra = songs;
      waiting.delete('more');
      render();
    };
    // What is there is enough when this fails.
    api.artistSongs(artistId, mine.signal).then(finish, () => finish([]));
  }

  const close = () => {
    cancel();
    rows = [];
    popup.hidden = true;
    status.textContent = '';
    setAttrs(input, { 'aria-expanded': 'false', 'aria-activedescendant': null });
  };

  /** Starts the search for what is in the field. The earlier one is cancelled; its rows stay until the new ones come. */
  function search(): void {
    cancel();
    const query = input.value.trim();
    if (!query) return close();
    const modes: [SearchMode, number][] = [['local', LOCAL_DELAY_MS], ...(asksServices(query) ? [['songs', REMOTE_DELAY_MS], ['artists', REMOTE_DELAY_MS]] as [SearchMode, number][] : [])];
    parts = {};
    extra = null;
    waiting = new Set(modes.map(([mode]) => mode));
    failed = new Map();
    asked = modes.length;
    fresh = true;
    const mine = (controller = new AbortController());
    for (const [mode, delay] of modes) {
      timers.push(setTimeout(() => {
        api.search(query, mode, mine.signal).then((answer) => {
          if (mine !== controller) return;
          parts[mode] = answer;
          waiting.delete(mode);
          render();
        }, (error: unknown) => {
          if (mine !== controller || isAbort(error)) return;
          waiting.delete(mode);
          failed.set(mode, toApiError(error).code);
          render();
        });
      }, delay));
    }
    timers.push(setTimeout(() => {
      quiet = true;
      more.hidden = true;
    }, MORE_MS));
    // What was shown stays until the first answer; a window that is still empty says so.
    if (!rows.length) paint(SEARCHING, true);
    else popup.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function showArtist(row: Row): void {
    cancel();
    input.value = row.title;
    rows = [];
    fresh = true;
    paint(SEARCHING, true);
    const mine = (controller = new AbortController());
    api.artistSongs(row.id, mine.signal).then((songs) => {
      if (mine !== controller) return;
      rows = unique(songs).slice(0, MAX_ARTIST_SONGS).map(songRow);
      paint(NO_SONGS, false);
    }, (error: unknown) => {
      if (mine !== controller || isAbort(error)) return;
      rows = [];
      paint(SONGS_FAILED, false);
    });
  }

  /** Takes a row: an artist shows its songs, a song goes to `use`. */
  function pick(index: number, use = onPick): void {
    const row = rows[index];
    if (!row || popup.hidden) return;
    if (row.kind === 'artist') return showArtist(row);
    input.value = '';
    close();
    use(briefOf(row));
  }

  input.addEventListener('input', search);
  input.addEventListener('focus', () => { if (input.value.trim()) search(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    // While Hangul is being composed, Enter and arrows belong to the input method.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      if (!e.repeat) pick(active());
    } else if (e.key === 'Escape') {
      if (popup.hidden) input.value = '';
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (popup.hidden) return search();
      if (!rows.length) return;
      activeKey = rows[(Math.max(0, active()) + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]!.key;
      highlight();
      restOn(activeKey);
    }
  });
  // Keep the focus in the field, or the list would close before the click arrives.
  popup.addEventListener('mousedown', (e) => e.preventDefault());
  const rowAt = (target: EventTarget | null) => [...list.children].indexOf((target as Element).closest('li')!);
  /** The row under the finger when it went down. The rows are reused: a late answer can put another song there before the click. */
  let pressed: string | null = null;
  list.addEventListener('pointerdown', (e) => {
    const row = rows[rowAt(e.target)];
    pressed = row?.key ?? null;
    clearTimeout(resting);
    likely(row);
  });
  list.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch') restOn(rows[rowAt(e.target)]?.key); });
  list.addEventListener('pointerleave', () => clearTimeout(resting));
  list.addEventListener('click', (e) => {
    const other = pressed !== null && rows[rowAt(e.target)]?.key !== pressed;
    pressed = null;
    if (other) e.stopPropagation();
  }, { capture: true });
  list.addEventListener('click', (e) => {
    const at = rowAt(e.target);
    const tools = (e.target as Element).closest('.search-tools');
    if (at < 0) return;
    if (!tools) pick(at);
    else if ((e.target as Element).closest('.search-heard')) pick(at, onListen);
  });
  return el;
}
