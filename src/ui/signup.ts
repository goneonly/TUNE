/** Sign-up and choosing the taste again: four questions, one screen each (onboarding docs chapter 3). */
import { isAbort } from '../api/client';
import type { Api, ArtistBrief } from '../api/types';
import { cleanSmall, smallGenreLabel, smallGenresOf, type SmallGenreId } from '../core/small-genres';
import { ERAS, GENRES, MAX_ARTISTS, erasForBirthYear, type ArtistId, type GenreId, type Strength, type Taste } from '../core/types';
import { placeBeside } from './beside';
import { h, setAttrs, svg, syncRows } from './dom';
import { createHero, type Hero } from './hero';
import { DEFAULT_PLATFORM } from './platform';
import {
  choose, cleanName, eraLabel, FIRST_BIRTH_YEAR, nameProblem, nextStrength, readBirthYear, type Profile,
} from './profile';
import { asksServices, LOCAL_DELAY_MS, REMOTE_DELAY_MS } from './search';
import { asObject, fitName, fitWords } from './text';
import './signup-enter.css';

export interface SignupOptions {
  /** Answers to start from when the taste is chosen again; null for a new profile. */
  profile: Profile | null;
  /** Something the user should know first, such as listens that were kept. */
  note?: string;
  api: Pick<Api, 'artists' | 'search' | 'warm' | 'similarArtists'>;
  onDone: (profile: Profile) => void;
  onCancel: () => void;
  /** After a failure while the graph was being made, the user went back to change the answers. */
  onEdit: () => void;
}

/** Artists shown at first, and added by every press of 더 보기. */
const PAGE = 24;
const MARKS: Record<Strength, string> = { 1: '♥\ufe0e 좋아요', 2: '♥\ufe0e♥\ufe0e 정말 좋아요' };
const TITLES = ['내 취향에 맞는 새 음악 찾기', '어떤 장르를 좋아하세요?', '좋아하는 가수가 있나요?', '어느 시대 노래가 좋으세요?'];
const LEVELS = '한 번 누르면 좋아요, 두 번이면 정말 좋아요, 세 번이면 해제돼요.';
const SKELETONS = 12;
export const RELATED_TEXTS = {
  lead: '가수를 누르면 옆에 연관 가수가 나와요.',
  shown: (name: string, count: number) => `${name} 옆에 연관 가수 ${count}팀이 나왔어요`,
};
/** For so long after artists changed places, a press on one that moved does not count: it was meant for the one before. */
export const MOVED_QUIET_MS = 400;
/** Columns when the width is not known (no layout). */
const COLUMNS = 6;
export const SMALL_TEXTS = {
  title: '세부 장르까지 고르기 (선택)',
  chosen: (count: number) => `세부 장르까지 고르기 (${count}개 골랐어요)`,
  note: '고르지 않아도 돼요. 고르면 그 장르의 노래를 더 앞에 둬요.',
  group: (genre: string) => `${genre}의 세부 장르`,
  /** Over the bottom bar while the choice itself is still below the screen. */
  jump: '세부 장르도 고를 수 있어요 ↓',
};
export const PRIVACY_TITLE = '개인정보 안내';
export const PRIVACY = '이름과 태어난 해는 이 브라우저에만 저장돼요. 고른 취향과 들은 노래, 검색어는 추천할 노래를 찾기 위해 TUNE 서버로 보내고, 그중 가수와 노래, 검색어는 ListenBrainz와 MusicBrainz에 전달돼요.';
export const WAITING_TITLE = '나만의 그래프를 만들고 있어요';
export const ARTISTS_FAILED = '가수를 불러오지 못했어요';
/** While the graph is made (up to 20 seconds) a short sentence changes every few seconds, and stays on the last one. */
export const WAITING_HINTS = ['고른 가수의 노래를 찾고 있어요', '비슷한 노래를 모으고 있어요', '곧 그래프가 나와요', '조금 더 걸리고 있어요'];
/** The first sentence when no artist was chosen; a genre always is. */
export const WAITING_GENRES = '고른 장르의 노래를 찾고 있어요';
export const HINT_MS = 4000;
/** What a screen reader hears, once, instead of every change. */
export const WAITING_SPOKEN = '몇 초 걸릴 수 있어요. 잠시만 기다려 주세요.';

/** Room for a name in a bubble that is not chosen, and the size of its letters (style.css, .bubble). On a phone both are smaller by about the same share. */
const BUBBLE_WIDTH = 86;
const BUBBLE_FONT = 15;

/** The opening of the first screen, and the change from one question to another (signup-enter.css). */
export const ENTER_MS = 1600;
export const STEP_MS = 220;
/** The opening plays once per page load. */
let entered = false;

const isStill = () => document.hidden || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

export function createSignup({ profile, note, api, onDone, onCancel, onEdit }: SignupOptions) {
  const isNew = profile === null;
  let step = isNew ? 0 : 1;
  let { genres, artists: liked, eras }: Taste = profile ?? { genres: {}, artists: {}, eras: [] };
  let small: readonly SmallGenreId[] = profile?.small ?? [];
  /** Names of every artist seen or chosen, by id. */
  const names = new Map<ArtistId, string>(Object.entries(profile?.artistNames ?? {}));
  /** 'ask': the questions. 'wait': the graph is being made. 'fail': it could not be made. */
  let mode: 'ask' | 'wait' | 'fail' = 'ask';
  /** Until the user changes an era, the eras follow the year of birth. */
  let erasChosen = !isNew;
  let limit = PAGE;

  // ---- Step 1: name and year of birth -------------------------------------

  const nameInput = h('input', {
    type: 'text', id: 'signup-name', autocomplete: 'nickname', spellcheck: 'false', enterkeyhint: 'next', required: true, 'aria-describedby': 'signup-name-problem',
  });
  const nameError = h('p', { id: 'signup-name-problem', class: 'field-error', role: 'alert' });
  const birthInput = h('input', {
    type: 'text', id: 'signup-birth', inputmode: 'numeric', autocomplete: 'bday-year', maxlength: 4, placeholder: '예: 1998', enterkeyhint: 'next',
    'aria-describedby': 'signup-birth-problem',
  });
  const birthError = h('p', { id: 'signup-birth-problem', class: 'field-error', role: 'alert' });
  nameInput.value = profile?.name ?? '';
  birthInput.value = profile?.birthYear?.toString() ?? '';
  const about = h('div', { class: 'fields' },
    h('div', { class: 'field' }, h('label', { for: 'signup-name' }, '이름'), nameInput, nameError),
    h('div', { class: 'field' },
      h('label', { for: 'signup-birth' }, '태어난 해 ', h('span', { class: 'optional' }, '선택')), birthInput, birthError),
    h('details', { class: 'privacy' }, h('summary', {}, PRIVACY_TITLE), h('p', {}, PRIVACY)));

  const showProblems = (all: boolean): boolean => {
    const problem = nameProblem(nameInput.value);
    const year = readBirthYear(birthInput.value);
    if (all || !problem || cleanName(nameInput.value)) nameError.textContent = problem ?? '';
    // A year that is still being typed is not wrong yet.
    if (all || year !== undefined) {
      birthError.textContent = year === undefined ? `${FIRST_BIRTH_YEAR}부터 ${new Date().getFullYear()} 사이의 네 자리 숫자로 적거나 비워 두세요.` : '';
    }
    setAttrs(nameInput, { 'aria-invalid': nameError.textContent ? 'true' : null });
    setAttrs(birthInput, { 'aria-invalid': birthError.textContent ? 'true' : null });
    return !problem && year !== undefined;
  };
  nameInput.addEventListener('input', () => { drawMe(); showProblems(false); });
  birthInput.addEventListener('input', () => showProblems(false));

  // ---- Bubbles ------------------------------------------------------------

  /** A round button. The level shows in size, fill and words, not in colour alone. */
  function fillBubble(button: HTMLElement, key: string, name: string, level: Strength | 0, mark: string): void {
    button.dataset.key = key;
    setAttrs(button, { 'data-level': level, 'aria-pressed': String(level > 0), 'aria-label': level && mark ? `${name}, ${mark.replace(/[^가-힣 ]/g, '').trim()}` : name, title: name });
    const { share, text } = fitWords(name, BUBBLE_WIDTH, BUBBLE_FONT);
    const label = h('span', { class: 'bubble-name' }, ...text.split(/(?<=·)/).flatMap((part, i) => (i ? [h('wbr'), part] : [part])));
    if (share < 1) label.style.setProperty('--fit', String(share));
    button.replaceChildren(h('span', { class: 'bubble' }, label,
      level ? h('span', { class: 'bubble-mark' }, mark) : null));
  }
  const bubbles = (label: string, onPress: (key: string) => void) => {
    const el = h('div', { class: 'bubbles', role: 'group', 'aria-label': label });
    el.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (button) onPress(button.dataset.key!);
    });
    return el;
  };
  const newBubble = () => h('button', { type: 'button', class: 'slot' });

  // ---- Step 2: genres -----------------------------------------------------

  const genreBubbles = bubbles('장르', (key) => {
    const id = key as keyof typeof genres;
    genres = choose(genres, id, nextStrength(genres[id]));
    small = cleanSmall(small, (big) => genres[big] !== undefined);
    say('');
    drawGenres();
  });
  genreBubbles.classList.add('genre-bubbles');
  // Below the bubbles and folded, so that the question is not longer for those who do not need it.
  const smallTitle = h('summary', {});
  const smallGroups = h('div', { class: 'small-groups' });
  const smallFold = h('details', { class: 'small-genres' }, smallTitle, h('p', { class: 'note' }, SMALL_TEXTS.note), smallGroups);
  smallGroups.addEventListener('click', (e) => {
    const id = (e.target as Element).closest('button')?.dataset.key as SmallGenreId | undefined;
    if (!id) return;
    small = cleanSmall(small.includes(id) ? small.filter((other) => other !== id) : [...small, id], (big) => genres[big] !== undefined);
    drawSmall();
  });
  /** One row per chosen big genre. A small genre of two chosen ones stands once, in the first row. */
  function drawSmall(): void {
    const shown = new Set<SmallGenreId>();
    const rows = GENRES.filter(({ id }) => genres[id]).map(({ id, label }) => {
      const own = smallGenresOf(id).filter((s) => !shown.has(s));
      own.forEach((s) => shown.add(s));
      return { label, own };
    }).filter(({ own }) => own.length);
    smallFold.hidden = !rows.length;
    drawJump();
    smallTitle.textContent = small.length ? SMALL_TEXTS.chosen(small.length) : SMALL_TEXTS.title;
    syncRows(smallGroups, rows, () => h('div', { class: 'small-group', role: 'group' }, h('h2'), h('div', { class: 'small-chips' })), (el, { label, own }) => {
      el.setAttribute('aria-label', SMALL_TEXTS.group(label));
      el.children[0]!.textContent = label;
      syncRows(el.children[1] as HTMLElement, own, () => h('button', { type: 'button', class: 'small-chip' }), (chip, s) => {
        chip.dataset.key = s;
        chip.textContent = smallGenreLabel(s);
        chip.setAttribute('aria-pressed', String(small.includes(s)));
      });
    });
  }
  function drawGenres(): void {
    syncRows(genreBubbles, GENRES, newBubble, (el, { id, label }) => fillBubble(el, id, label, genres[id] ?? 0, genres[id] ? MARKS[genres[id]] : ''));
    drawSmall();
  }

  // ---- Step 3: artists ----------------------------------------------------

  const artistSearch = h('input', {
    type: 'search', class: 'signup-search', placeholder: '가수 이름 검색', 'aria-label': '가수 이름 검색', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search',
  });
  const artistCount = h('p', { class: 'artist-count', role: 'status' });
  const relatedSpoken = h('p', { class: 'sr-only', role: 'status' });
  const artistBubbles = bubbles('가수', (id) => {
    if (moved.has(id) && Date.now() < quietUntil) return;
    const next = nextStrength(liked[id]);
    if (next === 1 && Object.keys(liked).length >= MAX_ARTISTS) return say(`가수는 ${MAX_ARTISTS}팀까지 고를 수 있어요. 다른 가수를 먼저 해제해 주세요.`);
    liked = choose(liked, id, next) as Taste['artists'];
    // The songs of a chosen artist are looked for while the other questions are answered.
    if (next !== undefined) api.warm([id]);
    say('');
    drawArtists();
    if (next === 1) {
      if (artistSearch.value.trim()) pressedInSearch.add(id);
      askRelated(id);
    }
  });
  const noArtist = h('p', { class: 'nothing' });
  const failed = h('div', { class: 'artists-failed', role: 'alert' }, h('p', {}, ARTISTS_FAILED));
  const retryArtists = h('button', { type: 'button', class: 'secondary' }, '다시 시도');
  failed.append(retryArtists);
  const more = h('button', { type: 'button', class: 'quiet' }, '더 보기');
  more.addEventListener('click', () => {
    const first = artistBubbles.children.length;
    limit += PAGE;
    drawArtists();
    (artistBubbles.children[first] as HTMLElement | undefined)?.focus();
  });
  retryArtists.addEventListener('click', () => {
    loadedFor = null;
    loadArtists();
    drawArtists();
  });

  /** The artists for the chosen genres, big and small, as the server orders them; null while they are being fetched or when that failed. */
  let list: ArtistBrief[] | null = null;
  /** So many at its front fit the chosen small genres, also when their own big genres are others. */
  let fitting = 0;
  let listState: 'loading' | 'failed' | 'done' = 'loading';
  let loadedFor: string | null = null;
  let listRequest: AbortController | null = null;
  /** What the search box found: null before the first answer of the current text. */
  let found: { local: ArtistBrief[] | null; remote: ArtistBrief[] | null } = { local: null, remote: null };
  let searchRequest: AbortController | null = null;
  let searchTimers: ReturnType<typeof setTimeout>[] = [];
  let searchWaiting = false;

  /** What stands on the screen, for the genres and for the search. It is kept, so that nothing jumps when an artist is chosen. */
  interface View { of: ArtistBrief[] | null; order: ArtistBrief[] }
  const listView: View = { of: null, order: [] };
  const searchView: View = { of: null, order: [] };
  const related = new Map<ArtistId, ArtistBrief[]>();
  const pressedInSearch = new Set<ArtistId>();
  const relatedRequests = new Map<ArtistId, AbortController>();
  /** Artists that just changed places, and until when they ignore a press. */
  let moved = new Set<ArtistId>();
  let quietUntil = 0;

  const remember = (items: readonly ArtistBrief[]) => items.forEach(({ id, name }) => names.set(id, name));

  function loadArtists(): void {
    const key = JSON.stringify([genres, small]);
    if (loadedFor === key && listState !== 'failed') return;
    loadedFor = key;
    listRequest?.abort();
    const mine = (listRequest = new AbortController());
    list = null;
    listState = 'loading';
    api.artists(genres, mine.signal, small).then(({ artists, fitting: first = 0 }) => {
      if (mine !== listRequest) return;
      remember(artists);
      list = artists;
      fitting = first;
      listState = 'done';
      if (step === 2) drawArtists();
    }, (error: unknown) => {
      if (mine !== listRequest || isAbort(error)) return;
      loadedFor = null;
      listState = 'failed';
      if (step === 2) drawArtists();
    });
  }

  function startSearch(): void {
    searchRequest?.abort();
    searchTimers.forEach(clearTimeout);
    searchTimers = [];
    limit = PAGE;
    pressedInSearch.clear();
    const query = artistSearch.value.trim();
    found = { local: null, remote: null };
    if (!query) {
      searchWaiting = false;
      return drawArtists();
    }
    searchWaiting = true;
    const mine = (searchRequest = new AbortController());
    const ask = (mode: 'local' | 'artists', delay: number) => searchTimers.push(setTimeout(() => {
      api.search(query, mode, mine.signal).then(({ artists }) => {
        if (mine !== searchRequest) return;
        remember(artists);
        found[mode === 'local' ? 'local' : 'remote'] = artists;
        if (mode === 'artists' || !asksServices(query)) searchWaiting = false;
        drawArtists();
      }, (error: unknown) => {
        if (mine !== searchRequest || isAbort(error)) return;
        // What the server could not tell, the text field cannot either: the other answer, or nothing, stands.
        if (mode === 'artists' || !asksServices(query)) searchWaiting = false;
        found[mode === 'local' ? 'local' : 'remote'] ??= [];
        drawArtists();
      });
    }, delay));
    ask('local', LOCAL_DELAY_MS);
    if (asksServices(query)) ask('artists', REMOTE_DELAY_MS);
    drawArtists();
  }
  artistSearch.addEventListener('input', startSearch);
  artistSearch.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      // Otherwise the same key press would also choose the artist that gets the focus.
      e.preventDefault();
      (artistBubbles.firstElementChild as HTMLElement | null)?.focus();
    }
    if (e.key === 'Escape' && artistSearch.value) {
      e.stopPropagation();
      e.preventDefault();
      artistSearch.value = '';
      startSearch();
    }
  });

  function skeletons(): HTMLElement[] {
    return Array.from({ length: SKELETONS }, () => h('span', { class: 'slot skeleton', 'aria-hidden': 'true' }, h('span', { class: 'bubble' })));
  }

  function columns(): number {
    const slot = artistBubbles.querySelector<HTMLElement>('.slot')?.offsetWidth;
    if (!slot) return COLUMNS;
    const gap = parseFloat(getComputedStyle(artistBubbles).columnGap) || 0;
    return Math.max(1, Math.floor((artistBubbles.clientWidth + gap) / (slot + gap)));
  }
  function place(view: View, id: ArtistId): void {
    const near = related.get(id);
    if (near) view.order = placeBeside(view.order, id, near, (other) => liked[other] !== undefined, columns());
  }

  /** Asks for artists like the one that was chosen. When that fails there are just none. */
  function askRelated(id: ArtistId): void {
    if (!api.similarArtists || related.has(id) || relatedRequests.has(id)) return;
    const mine = new AbortController();
    relatedRequests.set(id, mine);
    api.similarArtists(id, mine.signal).then(({ artists }) => {
      remember(artists);
      related.set(id, artists);
      if (liked[id]) showRelated(id);
    }, () => {}).finally(() => relatedRequests.delete(id));
  }
  function showRelated(id: ArtistId): void {
    const searching = artistSearch.value.trim() !== '';
    const view = searching ? searchView : listView;
    const before = view.order;
    // Kept in the list as well, for when the search is cleared.
    for (const each of new Set([view, listView])) place(each, id);
    if (step !== 2 || mode !== 'ask' || !artistBubbles.isConnected) return;
    const old = new Set(before.map((a) => a.id));
    const focused = artistBubbles.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const near = new Set(related.get(id)!.map((a) => a.id));
    const came = view.order.filter((a, i) => near.has(a.id) && before[i]?.id !== a.id && (!old.has(a.id) || before.findIndex((b) => b.id === a.id) > i));
    if (!came.length) return;
    moved = new Set(view.order.filter((a, i) => before[i]?.id !== a.id).map((a) => a.id));
    quietUntil = Date.now() + MOVED_QUIET_MS;
    drawArtists();
    const names_ = new Set(came.map((a) => a.id));
    for (const el of artistBubbles.children as HTMLCollectionOf<HTMLElement>) setAttrs(el, { 'data-new': names_.has(el.dataset.key!) });
    relatedSpoken.textContent = RELATED_TEXTS.shown(names.get(id) ?? '', came.length);
    // The keyboard stays with the artist it was on.
    if (focused) ([...artistBubbles.children] as HTMLElement[]).find((el) => el.dataset.key === focused)?.focus({ preventScroll: true });
  }

  function drawArtists(): void {
    const searching = artistSearch.value.trim() !== '';
    const count = Object.keys(liked).length;
    artistCount.textContent = count ? `${count}팀 골랐어요 (최대 ${MAX_ARTISTS}팀)` : `최대 ${MAX_ARTISTS}팀`;
    // Searching shows what the search found, the chosen artists still on top of nothing; otherwise the list for the genres.
    const results = searching ? (found.remote ?? found.local) : list;
    const waiting = searching ? results === null : listState === 'loading';
    const broken = !searching && listState === 'failed';
    failed.hidden = !broken;
    noArtist.hidden = true;
    more.hidden = true;
    if (waiting || broken || !results) {
      artistBubbles.setAttribute('aria-busy', String(waiting));
      artistBubbles.replaceChildren(...(waiting ? skeletons() : []));
      if (waiting) artistCount.textContent = '가수를 불러오고 있어요';
      return;
    }
    artistBubbles.removeAttribute('aria-busy');
    // The grey circles are not buttons: syncRows must not reuse them.
    if (artistBubbles.querySelector('.skeleton')) artistBubbles.replaceChildren();
    // At first only artists of the chosen genres; the others come with 더 보기.
    const fits = (own: readonly GenreId[]) => own.some((id) => genres[id]);
    const showAll = searching || limit > PAGE || !results.some((a) => fits(a.genres));
    // Chosen artists stay in sight, wherever they are in the order, also when the list does not have them.
    const chosen = searching ? [] : Object.keys(liked).filter((id) => !results.some((a) => a.id === id)).map((id): ArtistBrief => ({ id, name: names.get(id) ?? id, genres: [] }));
    const wanted = results.filter((a, i) => (i < limit && (showAll || i < fitting || fits(a.genres))) || (!searching && liked[a.id]));
    const view = searching ? searchView : listView;
    if (view.of !== results) {
      view.of = results;
      view.order = [...chosen, ...wanted];
      if (searching) for (const id of pressedInSearch) place(view, id);
    } else {
      const there = new Set(view.order.map((a) => a.id));
      // Chosen in the search: to the front, with the related artists beside it.
      const found_ = searching ? [] : [...chosen, ...wanted.filter((a) => liked[a.id])].filter((a) => !there.has(a.id));
      found_.forEach((a) => there.add(a.id));
      view.order = [...found_, ...view.order, ...wanted.filter((a) => !there.has(a.id))];
      for (const { id } of found_) place(view, id);
    }
    const shown = view.order;
    syncRows(artistBubbles, shown, newBubble, (el, { id, name }) => {
      if (el.dataset.key !== id) el.removeAttribute('data-new');
      fillBubble(el, id, name, liked[id] ?? 0, liked[id] ? MARKS[liked[id]] : '');
    });
    noArtist.textContent = searching && searchWaiting ? '찾고 있어요' : '찾는 가수가 없어요. 고르지 않고 넘어가도 돼요.';
    noArtist.hidden = shown.length > 0;
    const there = new Set(shown.map((a) => a.id));
    more.hidden = results.every((a) => there.has(a.id));
  }

  // ---- Step 4: eras -------------------------------------------------------

  const eraBubbles = bubbles('시대', (key) => {
    erasChosen = true;
    eras = ERAS.map((era) => era.id).filter((id) => (id === key) !== eras.includes(id));
    drawEras();
  });
  function drawEras(): void {
    syncRows(eraBubbles, ERAS, newBubble, (el, { id, label }) => fillBubble(el, id, label, eras.includes(id) ? 1 : 0, eras.includes(id) ? '✓\ufe0e 골랐어요' : ''));
  }

  // ---- Frame --------------------------------------------------------------

  const me = svg('svg', { class: 'signup-me', 'aria-hidden': 'true', viewBox: '0 0 56 56', width: 56, height: 56 });
  const title = h('h1', { tabindex: -1 });
  const lead = h('p', { class: 'lead' });
  const content = h('div', { class: 'signup-content' });
  const column = h('div', { class: 'signup-column' }, me, title, lead, content);
  const body = h('div', { class: 'signup-body' }, column);
  const back = h('button', { type: 'button', class: 'quiet' }, '뒤로');
  const cancel = h('button', { type: 'button', class: 'quiet', hidden: isNew }, '취소');
  const progress = h('div', { class: 'progress', role: 'progressbar', 'aria-label': '진행', 'aria-valuemin': 1, 'aria-valuemax': TITLES.length }, ...TITLES.map(() => h('i')));
  const message = h('p', { class: 'signup-message', role: 'alert' });
  const next = h('button', { type: 'button', class: 'primary' });
  // On a phone the small genres lie below the big ones, where they are easily missed. For the eyes only: a screen reader comes to them anyway.
  const jump = h('button', { type: 'button', class: 'small-jump', tabindex: -1, 'aria-hidden': 'true', hidden: true }, SMALL_TEXTS.jump);
  jump.addEventListener('click', () => {
    smallFold.open = true;
    smallFold.scrollIntoView?.({ block: 'start', behavior: isStill() ? 'auto' : 'smooth' });
    drawJump();
  });
  let foldSeen = true;
  const watcher = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
    foldSeen = entries.at(-1)!.isIntersecting;
    drawJump();
  // A rim of it at the lower edge does not count as seen.
  }, { root: body, rootMargin: '0px 0px -40px 0px' }) : null;
  watcher?.observe(smallFold);
  /** Only until the choice has been seen or used. */
  function drawJump(): void {
    jump.hidden = step !== 1 || mode !== 'ask' || foldSeen || smallFold.hidden || smallFold.open || small.length > 0;
  }
  const el = h('section', { class: 'signup', role: 'dialog', 'aria-label': isNew ? '가입' : '취향 다시 고르기' },
    h('div', { class: 'signup-top' }, back, progress, cancel), body, h('div', { class: 'signup-bottom' }, jump, message, next));

  /** The small graph on the first screen; null on every other one. */
  let hero: Hero | null = null;
  function dropHero(): void {
    hero?.stop();
    hero?.el.replaceWith(me);
    hero = null;
  }

  /** The circle that will stand in the middle of the graph; on the first screen it is part of the small graph. */
  function drawMe(): void {
    const name = cleanName(nameInput.value) || '나';
    if (step === 0) {
      if (!hero) me.replaceWith((hero = createHero()).el);
      return hero.setName(name);
    }
    dropHero();
    const radius = 28;
    const { size, lines } = fitName(name, radius * 1.6, [0.5, 0.44, 0.38, 0.34].map((share) => Math.round(share * radius)));
    const top = radius + size * 0.36 - ((lines.length - 1) * size * 1.15) / 2;
    me.replaceChildren(
      svg('circle', { class: 'signup-circle', cx: radius, cy: radius, r: radius }),
      ...lines.map((line, i) => {
        const text = svg('text', { x: radius, y: (top + i * size * 1.15).toFixed(1), 'font-size': size });
        text.textContent = line;
        return text;
      }));
  }

  // ---- Motion: only classes that are taken away again, so the normal style is always the end.

  let motionTimer: ReturnType<typeof setTimeout> | undefined;
  function endMotion(): void {
    clearTimeout(motionTimer);
    el.classList.remove('entering');
    column.removeAttribute('data-from');
  }
  function playEntrance(): void {
    if (entered || !isNew || step !== 0 || isStill()) return;
    entered = true;
    el.classList.add('entering');
    motionTimer = setTimeout(endMotion, ENTER_MS);
    hero?.enter();
  }
  /** Any key or press shows the finished screen at once. */
  function skipEntrance(e: Event): void {
    if (!el.classList.contains('entering')) return;
    endMotion();
    // A new graph is a finished one. Not under the finger that is taking hold of it.
    if (!hero || hero.el.contains(e.target as Node)) return;
    dropHero();
    drawMe();
  }
  for (const type of ['keydown', 'pointerdown', 'input']) el.addEventListener(type, skipEntrance, true);
  function slide(from: 'next' | 'back'): void {
    endMotion();
    if (isStill()) return;
    // Reading the width starts the animation anew when one is still running.
    void column.offsetWidth;
    column.setAttribute('data-from', from);
    motionTimer = setTimeout(endMotion, STEP_MS);
  }

  function say(text: string): void {
    message.textContent = text;
  }

  function show(from: 'next' | 'back' | null): void {
    stopHints();
    mode = 'ask';
    next.hidden = false;
    cancel.hidden = isNew;
    title.textContent = TITLES[step]!;
    if (step === 3 && !erasChosen) eras = erasForBirthYear(readBirthYear(birthInput.value) ?? null);
    lead.replaceChildren(...[
      [],
      ['하나 이상 골라 주세요.', LEVELS],
      [api.similarArtists ? `고르지 않아도 돼요. ${RELATED_TEXTS.lead}` : '고르지 않아도 돼요.', LEVELS],
      eraLead(),
    ][step]!.map((line) => h('span', {}, line)));
    drawMe();
    if (step === 1) drawGenres();
    if (step === 2) {
      loadArtists();
      drawArtists();
    }
    if (step === 3) drawEras();
    content.replaceChildren(...[
      [...(note ? [h('p', { class: 'signup-note' }, note)] : []), about],
      [genreBubbles, smallFold],
      [h('div', { class: 'artist-tools' }, artistSearch, artistCount), relatedSpoken, artistBubbles, failed, noArtist, more],
      [eraBubbles],
    ][step]!);
    drawJump();
    say('');
    setAttrs(back, { 'data-gone': step === 0 });
    back.disabled = step === 0;
    next.textContent = step < 3 ? '계속' : isNew ? '가입하고 그래프 보기' : '취향 저장';
    [...progress.children].forEach((part, i) => setAttrs(part, { 'data-done': i <= step }));
    setAttrs(progress, { 'aria-valuenow': step + 1, 'aria-valuetext': `${TITLES.length}단계 중 ${step + 1}단계` });
    body.scrollTop = 0;
    if (!from) return;
    slide(from);
    (step === 0 ? nameInput : title).focus({ preventScroll: true });
  }

  function eraLead(): string[] {
    const effect = '고른 장르 안에서 그 시대 노래를 앞에 둬요.';
    if (erasChosen || !eras.length) return ['고르지 않아도 돼요.', effect];
    return [`${birthInput.value.trim()}년생이라 10대 때인 ${asObject(eras.map(eraLabel).join(', '))} 미리 골라 뒀어요.`, `바꿔도 돼요. ${effect}`];
  }

  let hintTimer: ReturnType<typeof setInterval> | null = null;
  function stopHints(): void {
    if (hintTimer !== null) clearInterval(hintTimer);
    hintTimer = null;
  }
  /** The sentences are for the eyes (aria-hidden); the one calm sentence for the ears is a separate, still text. */
  function hints(): HTMLElement[] {
    let at = 0;
    const text = h('p', { class: 'waiting-hint', 'aria-hidden': 'true' }, Object.keys(liked).length ? WAITING_HINTS[0]! : WAITING_GENRES);
    hintTimer = setInterval(() => {
      if (at >= WAITING_HINTS.length - 1) return stopHints();
      text.textContent = WAITING_HINTS[++at]!;
    }, HINT_MS);
    return [text, h('p', { class: 'sr-only', role: 'status' }, WAITING_SPOKEN)];
  }

  /** The graph is being made (or could not be made): the questions step aside. */
  function showWaiting(lead_: string, retry: (() => void) | null): void {
    stopHints();
    endMotion();
    mode = retry ? 'fail' : 'wait';
    title.textContent = WAITING_TITLE;
    lead.replaceChildren(h('span', {}, lead_));
    drawMe();
    const again = h('button', { type: 'button', class: 'secondary' }, '다시 시도');
    if (retry) again.addEventListener('click', retry);
    content.replaceChildren(retry
      ? h('div', { class: 'waiting-fail', role: 'alert' }, again, h('p', { class: 'note' }, '뒤로를 누르면 답을 고칠 수 있어요.'))
      : h('div', { class: 'waiting' }, h('div', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), ...hints()));
    say('');
    next.hidden = true;
    drawJump();
    cancel.hidden = isNew || !retry;
    setAttrs(back, { 'data-gone': !retry });
    back.disabled = !retry;
    body.scrollTop = 0;
    if (retry) again.focus({ preventScroll: true });
    else title.focus({ preventScroll: true });
  }

  function goOn(): void {
    if (mode !== 'ask') return;
    if (step === 0 && !showProblems(true)) return (nameProblem(nameInput.value) ? nameInput : birthInput).focus();
    if (step === 1 && !Object.keys(genres).length) return say('장르를 하나 이상 골라 주세요.');
    if (step < 3) {
      step++;
      return show('next');
    }
    onDone({
      name: cleanName(nameInput.value), birthYear: readBirthYear(birthInput.value) ?? null, genres, artists: liked,
      artistNames: Object.fromEntries(Object.keys(liked).map((id) => [id, names.get(id) ?? id])), eras,
      ...(small.length ? { small } : {}),
      // Choosing the taste again keeps the music platform.
      platform: profile?.platform ?? DEFAULT_PLATFORM,
    });
  }

  // The next screen has its button in the same place, so the second half of a double click must not count for it.
  next.addEventListener('click', (e) => { if (e.detail <= 1) goOn(); });
  next.addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); });
  back.addEventListener('click', (e) => {
    if (e.detail > 1) return;
    if (mode === 'fail') {
      // Back to the last question; what the server was asked for is forgotten.
      onEdit();
      return show('back');
    }
    if (mode !== 'ask' || step === 0) return;
    step--;
    show('back');
  });
  cancel.addEventListener('click', onCancel);
  for (const input of [nameInput, birthInput]) {
    input.addEventListener('keydown', (e) => {
      // While Hangul is being composed, Enter belongs to the input method (Safari reports it only as key code 229).
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.repeat) return;
      e.preventDefault();
      goOn();
    });
  }
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !isNew && mode !== 'wait' && !e.isComposing && e.keyCode !== 229) onCancel();
  });

  show(null);
  playEntrance();
  return {
    el,
    focus: () => (step === 0 ? nameInput : title).focus({ preventScroll: true }),
    circle: () => hero?.circle() ?? me.querySelector('circle')!,
    /** The screen goes away: nothing may go on running. */
    stop: () => { stopHints(); endMotion(); hero?.stop(); watcher?.disconnect(); relatedRequests.forEach((request) => request.abort()); },
    /** Shows that the graph is being made. */
    wait: () => showWaiting('고른 취향 주변의 노래를 찾고 있어요.', null),
    /** Shows why it could not be made, with a way to try again. */
    fail: (message: string, retry: () => void) => showWaiting(message, retry),
  };
}
