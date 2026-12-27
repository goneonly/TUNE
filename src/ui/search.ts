/** The search field at the top (design doc 7.4): the server finds the songs, this file keeps the window calm while the answers come. */
import { asksServices, isAbort, toApiError } from '../api/client';
import type { Api, SearchMode, SearchResponse, SongBrief } from '../api/types';
import { mergeEvidence, readIntent } from '../core/intent';
import { h, setAttrs, syncRows } from './dom';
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

const SEARCHING = '찾고 있어요';
const NOTHING = '찾는 노래가 없어요. 가수 이름을 함께 입력해 보세요.';
/** Only for a server that cannot be reached; a server that answered with an error is running. */
const FAILED_OFFLINE = '검색하지 못했어요. 서버가 실행 중인지 확인해 주세요.';
const FAILED = '검색하지 못했어요. 잠시 뒤에 다시 시도해 주세요.';
const SONGS_FAILED = '인기곡을 불러오지 못했어요.';
const NO_SONGS = '이 가수의 노래를 찾지 못했어요.';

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
const unique = <T extends { id: string }>(items: readonly T[]) => items.filter((item, i) => items.findIndex((o) => o.id === item.id) === i);

export interface SearchOptions {
  api: Pick<Api, 'search' | 'artistSongs'>;
  /** Short note shown next to a result, such as "추천 중". */
  noteFor: (id: string) => string;
  onPick: (song: SongBrief) => void;
}

/** Search field with a result list (ARIA combobox pattern: focus stays in the field). */
export function createSearch({ api, noteFor, onPick }: SearchOptions): HTMLElement {
  const input = h('input', {
    type: 'text', class: 'search-input', placeholder: '노래 제목이나 가수 검색', 'aria-label': '노래 제목이나 가수 검색',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'search-list', 'aria-autocomplete': 'list',
    autocomplete: 'off', spellcheck: 'false',
  });
  const list = h('ul', { id: 'search-list', role: 'listbox', 'aria-label': '검색 결과' });
  const empty = h('p', { class: 'search-empty' });
  const more = h('p', { class: 'search-more' }, SEARCHING);
  const status = h('span', { class: 'sr-only', role: 'status' });
  const popup = h('div', { class: 'search-popup', hidden: true }, list, empty, more);
  const el = h('div', { class: 'search', role: 'search' }, input, popup, status);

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
  let controller: AbortController | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];

  function cancel(): void {
    controller?.abort();
    controller = null;
    timers.forEach(clearTimeout);
    timers = [];
    waiting = new Set();
  }

  const active = () => rows.findIndex((row) => row.key === activeKey);

  function highlight(): void {
    const at = active();
    [...list.children].forEach((row, i) => row.setAttribute('aria-selected', String(i === at)));
    const row = list.children[at];
    setAttrs(input, { 'aria-activedescendant': row?.id ?? null });
    row?.scrollIntoView?.({ block: 'nearest' });
  }

  /** Draws `rows`. `message` is what to say when there are none. */
  function paint(message: string, busy: boolean): void {
    if (fresh) {
      activeKey = null;
      fresh = false;
    }
    if (active() < 0) activeKey = rows[0]?.key ?? null;
    syncRows(list, rows, (i) => h('li', { id: `search-option-${i}`, role: 'option' }), (item, row) => {
      const note = row.kind === 'song' ? noteFor(row.id) : '';
      item.dataset.kind = row.kind;
      setAttrs(item, { 'aria-label': row.kind === 'artist' ? `${row.title}, 가수` : null });
      item.replaceChildren(
        row.kind === 'song' ? thumb(row) : h('span', { class: 'search-tile search-artist-mark', 'aria-hidden': 'true' }),
        h('span', { class: 'search-title' }, row.title),
        row.kind === 'artist' ? h('span', { class: 'search-kind' }, '가수') : h('span', { class: 'search-artist' }, row.artist),
        note ? h('span', { class: 'search-note' }, note) : '',
      );
    });
    list.hidden = !rows.length;
    empty.hidden = rows.length > 0;
    empty.textContent = message;
    more.hidden = !rows.length || !busy;
    status.textContent = busy ? SEARCHING : rows.length
      ? `검색 결과 ${[rows.filter((r) => r.kind === 'artist').length && `가수 ${rows.filter((r) => r.kind === 'artist').length}팀`, `노래 ${rows.filter((r) => r.kind === 'song').length}곡`].filter(Boolean).join(', ')}` : message;
    popup.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight();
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
    rows = first === 'songs' ? [...songs, ...people] : isArtist ? [people[0]!, ...songs, ...people.slice(1)] : [...people, ...songs];
    const busy = waiting.size > 0;
    const allFailed = failed.size === asked;
    paint(busy ? SEARCHING : allFailed ? ([...failed.values()].every((code) => code === 'offline') ? FAILED_OFFLINE : FAILED) : NOTHING, busy);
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

  function pick(index: number): void {
    const row = rows[index];
    if (!row || popup.hidden) return;
    if (row.kind === 'artist') return showArtist(row);
    input.value = '';
    close();
    onPick({ id: row.id, title: row.title, artist: row.artist });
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
    }
  });
  // Keep the focus in the field, or the list would close before the click arrives.
  popup.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const row = (e.target as Element).closest('li');
    if (row) pick([...list.children].indexOf(row));
  });
  return el;
}
