/** Holds the state and connects storage, sign-up, calculation, graph, panel and search. The songs come from the server (design doc 7). */
import { isAbort, toApiError } from '../api/client';
import type { Api, ApiError, PoolResponse, SongBrief } from '../api/types';
import {
  CATEGORY_ENOUGH, CATEGORY_LEAST, countOfGenre, createRecommender, genreShares, hasFeedback, listenRecap, moveSong, removeSong, restoreSong, topCategories, withGenreSongs,
} from '../core/index';
import { DEFAULT_SETTINGS, MAX_FEEDBACK, ME, NO_FEEDBACK, type Feedback, type GenreId, type Recommender, type Result, type Song } from '../core/types';
import { coverSrc, type KnownSong } from './art';
import { createFinalPick } from './carousel';
import { CATEGORY_TEXTS, createCategoryBar } from './category';
import { createConnectDialog } from './connect';
import { h, setAttrs } from './dom';
import { emptied, listensOf, type Link } from './listens';
import { mainGenres, type GenreGroup } from '../core/groups';
import { genreText } from '../core/small-genres';
import { createLogo } from './logo';
import { createGroupLegend, createGroupToggle, groupsOfScene, readGroupsOn, writeGroupsOn } from './groups';
import { createDeleteDialog, createMenu } from './menu';
import { createPanel, type Formula, type Page } from './panel';
import { createPlayBar, liftAbove, PLAYBAR_TEXTS, type PlayBar } from './playbar';
import { createRecapView, RECAP_TEXTS } from './recap';
import { effectOf } from './preview-effect';
import { createRewind, REWIND_TEXTS } from './rewind';
import { clearRecaps } from './recap-store';
import { createPlatformRecap } from './platform-recap';
import { createPlatformDialog, currentPlatform, PLATFORM_MENU_TEXT, platformMessage, showPlatformInMenu } from './platform-menu';
import { PREVIEW_TEXTS, type PreviewNow } from './preview';
import { genreLabel, reasonText, tasteOf, type Profile } from './profile';
import { createSearch } from './search';
import { buildScene, type Scene } from './select';
import { createSignup } from './signup';
import { createStartup } from './startup';
import { appendListen, erase, LEGACY_KEYS, load, save, STORAGE_KEY, type LoadStatus } from './storage';
import { artistLabel, UNKNOWN_ARTIST } from './text';
import { createTree, type KeepView, type Look, type Motion } from './tree';

const UNDO_MS = 5000;
/** In narrow windows the page scrolls, so the graph cannot take its height from the window. */
const STACKED_HEIGHT = 620;
/** On a very narrow phone it gets higher, so that all songs still have room. In square pixels. */
const STACKED_AREA = 240_000;
const NARROW = '(max-width: 899px)';
/** How long my circle takes from the sign-up screen into the middle of the graph. */
const FLIGHT_MS = 450;
/** A page that is still here this long after it seemed to be left was not left. */
const LEAVING_MS = 3000;
/**
 * After the last press the app waits this long before it asks for a new pool, so that several songs pressed in a row
 * become one request and the graph does not move under the hand.
 */
export const PRESS_QUIET_MS = 500;
/** The notice that songs are being looked for appears only when it takes longer than this, and says so when it takes much longer. */
export const WORKING_DELAY_MS = 300;
export const WORKING_LONG_MS = 8000;
/** After signing up the chosen artists get this long to be found; the server is asked again this often. */
export const ARTISTS_WAIT_MS = 20_000;
export const ARTISTS_POLL_MS = 3000;

const quoted = (titles: string[]) => titles.map((title) => `'${title}'`).join(', ');

export const TEXTS = {
  /** The newest song by name; `others`: how many more were pressed. */
  working: (title: string, others = 0) => `'${title}'${others ? ` 외 ${others}곡` : ''} 주변의 노래를 찾고 있어요`,
  workingAgain: '주변의 노래를 다시 찾고 있어요',
  workingLong: '조금 더 걸리고 있어요',
  keptPool: '새 노래를 불러오지 못해 지금 있는 노래로 추천했어요.',
  /** No particle after the title: it may be Latin, and the verb ending does not depend on the last sound. */
  songFailed: (title: string) => `'${title}' 노래를 불러오지 못해서 기록하지 않았어요.`,
  /** When several were pressed: which ones were not recorded, and what happened to the others. */
  songsFailed: (titles: string[], kept: number) =>
    `노래 ${titles.length}곡을 불러오지 못해서 기록하지 않았어요: ${quoted(titles)}.${kept ? ` 나머지 ${kept}곡은 지금 있는 노래로 추천했어요.` : ''}`,
  noInfoOf: (titles: string[]) => `정보가 없어 추천에 쓸 수 없는 노래 ${titles.length}곡은 기록하지 않았어요: ${quoted(titles)}.`,
  noLinksOf: (titles: string[]) => `아직 이어지는 데이터가 없는 노래가 ${titles.length}곡 있어요: ${quoted(titles)}. 다른 노래를 더 들으면 추천에 반영돼요.`,
  recordedMore: (count: number) => `누른 노래 ${count}곡의 추천을 함께 찾아요.`,
  noInfo: '이 노래는 정보가 없어 추천에 쓸 수 없어요.',
  noLinks: '이 노래는 아직 이어지는 데이터가 없어요. 다른 노래를 더 들으면 추천에 반영돼요.',
  retry: '다시 시도',
  close: '닫기',
  artistsNotFound: (names: string[]) => `${names.map((name) => `'${name}'`).join(', ')}의 노래를 찾지 못했어요.`,
  badAnswer: '서버의 답을 이해하지 못했어요. 화면을 새로고침해 보세요.',
  removed: (title: string) => `'${title}' 추천에서 뺐어요.`,
  undo: '되돌리기',
  restored: (title: string) => `'${title}' 다시 추천에 넣었어요.`,
  moved: (title: string, rank: number) => `'${title}' 지금 ${rank}위예요.`,
  movedOut: (title: string) => `'${title}' 추천 5곡에서 밀려났어요.`,
  cleared: '기록을 지웠어요.',
  clearedAll: '기록과 추천 조정을 지웠어요.',
};

/** A message at the bottom with one button. */
function createNotice(className: string, hide: () => void) {
  const text = h('span');
  const button = h('button', { type: 'button' });
  const el = h('div', { class: className, hidden: true }, text, button);
  let action: (() => void) | null = null;
  button.addEventListener('click', () => {
    const run = action;
    hide();
    run?.();
  });
  return {
    el, button,
    show(message: string, label: string, onAction: (() => void) | null = null): void {
      text.textContent = message;
      button.textContent = label;
      action = onAction;
      el.hidden = false;
    },
    close(): boolean {
      const had = el.contains(document.activeElement);
      el.hidden = true;
      action = null;
      return had;
    },
    get text(): string {
      return text.textContent ?? '';
    },
  };
}

/** The small message above the graph while songs are looked for. It stays away when the answer is quick. onText: what it says now, null for nothing. */
function createWorking(onText: (text: string | null) => void) {
  const text = h('span');
  const el = h('div', { class: 'working', role: 'status', hidden: true }, h('i', { 'aria-hidden': 'true' }), text);
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let longTimer: ReturnType<typeof setTimeout> | undefined;
  let message = '';
  let long = false;
  let running = false;
  const write = () => {
    text.textContent = long ? TEXTS.workingLong : message;
    onText(text.textContent);
  };
  /** A new message is a new search: only from then on does it count as taking long. */
  const change = (next: string) => {
    message = next;
    long = false;
    clearTimeout(longTimer);
    longTimer = setTimeout(() => { long = true; write(); }, WORKING_LONG_MS);
    if (!el.hidden) write();
  };
  return {
    el,
    begin(next: string): void {
      if (running && next === message) return;
      change(next);
      if (running) return;
      running = true;
      showTimer = setTimeout(() => { write(); el.hidden = false; }, WORKING_DELAY_MS);
    },
    /** Other words for what is already shown; does not start anything. */
    update(next: string): void {
      if (running && next !== message) change(next);
    },
    end(): void {
      clearTimeout(showTimer);
      clearTimeout(longTimer);
      running = false;
      el.hidden = true;
      onText(null);
    },
  };
}

/** A song that was pressed. wasRemoved: it had been taken out of the recommendations; the press undid that. */
interface Press { id: string; wasRemoved: boolean }

type Outcome = { kind: 'ok'; pool: PoolResponse } | { kind: 'failed'; error: ApiError } | { kind: 'stale' };

export function startApp(root: HTMLElement, api: Api): void {
  /** The calculation over the latest pool; null until the first one has come. */
  let recommender: Recommender | null = null;
  /** '추천 카테고리': the genre whose five songs are shown; null for 종합. Not saved. */
  let category: GenreId | null = null;
  /** The category was chosen by a press on its genre area: the view lies on that area and goes along with the next choice. */
  let byArea = false;
  /** The calculation over the latest pool with more songs of a genre, for the genres the server was asked about. */
  const views = new Map<GenreId, Recommender>();
  /** What the shown results are calculated with. 종합 always uses the pool as it came. */
  const engine = (): Recommender | null => (category && views.get(category)) || recommender;
  /** The main genre of every song that can be drawn: those of the pool and those of the pool of the chosen category. */
  const genresNow = () => new Map([recommender, engine()].flatMap((from) => (from ? [...mainGenres(from.songs)] : [])));
  /** Every song seen so far, never forgotten: the names of songs that are fading out come from here. */
  const known = new Map<string, KnownSong>();
  const song = (id: string): KnownSong => known.get(id) ?? { id, title: '알 수 없는 노래', artist: UNKNOWN_ARTIST };
  /** Songs are kept with the artist as it is shown. */
  // The cover, the album and the length come along when the screen knows them (art.ts); a pool's song has them all.
  const remember = ({ id, title, artist, cover, album, releaseDate, lengthMs }: KnownSong) =>
    known.set(id, { id, title, artist: artistLabel(artist), ...(cover ? { cover } : {}), album, releaseDate, lengthMs });
  /** "팝 · 댄스 팝" for a song of the pool; null when its genre is unknown. */
  const genreOf = (id: string) => {
    const found = engine()?.songs.get(id) ?? recommender?.songs.get(id);
    return found ? genreText(found.tags, genresNow().get(id)) : null;
  };
  const songName = (id: string) => `${song(id).title}, ${song(id).artist}`;
  const storage = () => window.localStorage;

  const loaded = load(storage);
  let { profile, settings, feedback } = loaded;
  /**
   * The listens pressed here are kept in two parts, and everything else is derived from them:
   * `base` are the ones a pool has answered for, `pending` the ones pressed since, in the order of the presses.
   * Saved and sent is recorded() = base + pending; the results are calculated from basis() = base only.
   * A press adds to `pending`; settle() moves all of them to `base` at once, or drops them.
   */
  let base = loaded.history;
  let pending: Press[] = [];
  const recorded = () => pending.reduce((all, { id }) => appendListen(all, id), base);
  /** The connected platform and its imported listens (docs/impl/D-platform-connect.md); null when not connected. */
  let link: Link | null = loaded.link ?? null;
  /** Every listen that counts: the imported ones (oldest first), then the ones pressed here. At most 100. */
  const counted = () => listensOf(recorded(), link);
  /** The listens that the shown results are calculated for. A new listen counts only when its pool has come. */
  const basis = () => listensOf(base, link);
  let canSave = loaded.status !== 'blocked';
  let compare = false;
  let formula: Formula = 'new';
  let page: Page = 'list';
  let selected: string | null = null;
  let results: { new: Result; old: Result | null } | null = null;
  let degraded = false;
  /** Songs of the listened ids and of the latest pool, for '리캡' (a new map per pool, so caches keyed by the map stay right). */
  let heardSongs = new Map<string, Song>();
  let groupsOn = readGroupsOn(storage);
  /** The scene the graph was last drawn with, so that the genre areas can be switched without drawing again. */
  let lastScene: Scene | null = null;

  // ---- Page -------------------------------------------------------------

  const notice = createNotice('notice', hideNotice);
  /** Failures of the server (design doc 7.3). Apart from the other notice, so that the undo of the history stays reachable. */
  const problem = createNotice('notice problem', hideProblem);
  const notices = h('div', { class: 'notices' }, notice.el, problem.el);
  const live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const working = createWorking((text) => panel.looking(lookingFor === null ? null : text));
  const startup = createStartup(() => void boot('none', null));
  const legend = createLegend();
  const bar = createCategoryBar((genre) => chooseCategory(genre));
  const groupToggle = createGroupToggle(groupsOn, (on) => {
    groupsOn = on;
    writeGroupsOn(storage, on);
    showGroups();
  });

  /** 취향 되감기 (rewind.ts): how the graph and the five were after fewer listens. Only a view. */
  const rewind = createRewind({
    describe(n) {
      const id = basis()[n - 1]!;
      return { text: REWIND_TEXTS.step(n, song(id).title, song(id).artist), missing: !engine()?.songs.has(id) };
    },
    onOpen: openRewind,
    onNothing: () => showNotice(REWIND_TEXTS.none, TEXTS.close),
    onStep: () => {
      recalculate();
      render('adjust', 'zoom');
    },
    onRest: () => announce(summary()),
    onClose: closeRewind,
  });
  /** The listens that the shown results are calculated for: those of basis(), or while rewinding only the first of them. */
  const seen = () => (rewind.on ? basis().slice(0, rewind.at) : basis());

  const tree = createTree({
    onArea: pressArea,
    effect(id) {
      // Not while an answer is on its way: the five are about to change anyway. The old formula is not asked.
      const from = engine();
      if (!profile || !results || !from || owed || rewind.on || formula !== 'new') return null;
      const next = from.recommend(profile, listensOf(appendListen(base, id), link), settings, restoreSong(feedback, id), ...(category ? [category] : []));
      return effectOf(results.new.recommendations, next.recommendations);
    },
    song, onPress, onResize, isNarrow, genre: genreOf,
    name: () => profile?.name ?? '',
    reason: (id) => {
      const mine = shown()?.tasteSongs.find((s) => s.id === id);
      return mine ? reasonText(mine) : null;
    },
  });
  tree.el.append(working.el);
  /** '최종 선택': the new formula's recommendations as cards that open on the chosen platform (carousel.ts). */
  const finalPick = createFinalPick({ platform: () => currentPlatform(profile) });
  tree.el.append(finalPick.button);
  /** The play bar (playbar.ts). Made after the panel, whose preview player it shows; null without previews. */
  let playBar: PlayBar | null = null;
  /** The song whose start was last announced, so that the ticks of the same preview are not announced again. */
  let announcedPreview: string | null = null;
  /**
   * The covers that were on the screen when the rewind began. It asks for no others: it sends nothing, not even to this computer's server.
   * The pictures themselves are kept, because a browser that has let go of one asks for it again.
   */
  let covered = new Map<string, HTMLImageElement>();
  const panel = createPanel({
    song: (id) => (rewind.on && !covered.has(id) ? { ...song(id), cover: false } : song(id)), genre: genreOf, categories: bar.el,
    onSelect(id, from) {
      if (rewind.on) return;
      if (from !== formula) showFormula(from, id);
      else showDetails(id);
      tree.reveal(id);
      tree.flow(id);
      panel.focus();
    },
    onBack() {
      const last = page === 'song' ? selected : null;
      showList();
      panel.focus(last ?? undefined);
    },
    onMe: () => {
      if (rewind.on) return;
      showMe();
      panel.focus();
    },
    onRetake: retake,
    onFormula: (next) => showFormula(next),
    onCompare(on) {
      if (rewind.on) return;
      compare = on;
      if (!on) formula = 'new';
      page = 'list';
      selected = null;
      recalculate();
      render(on ? null : 'adjust');
      panel.focus();
      announce(on ? '두 공식의 추천을 나란히 보여줘요.' : '비교를 닫았어요.');
    },
    onListen(id) {
      listen(id);
      panel.focus();
    },
    onSetting(key, value) {
      if (rewind.on) return;
      settings = { ...settings, [key]: value };
      persist();
      recalculate();
      render('adjust', true);
    },
    onSettingDone: () => announce(summary()),
    onMove: moveRec,
    onRemove: removeRec,
    // The 10-second preview (design doc 13). Pressing play is not a listen: nothing here touches the history.
    preview: api.preview ? (id, signal) => api.preview!(id, signal) : undefined,
    onPreview: (now) => { paintBar(now); tree.sound(now); },
    onPreviewMessage: (text) => playBar?.message(text),
  });
  const search = createSearch({
    api,
    noteFor: (id) => {
      const heard = counted();
      return isRecommended(id) ? '추천 중' : id === heard.at(-1) ? '방금 들은 곡' : heard.includes(id) ? '들음' : '';
    },
    onPick(brief) {
      backToNow();
      if (!known.has(brief.id)) remember(brief);
      if (isRecommended(brief.id)) {
        showDetails(brief.id);
        tree.reveal(brief.id);
      } else listen(brief.id);
    },
  });
  const menu = createMenu([
    { text: '내 취향 보기', onPick: () => { backToNow(); showMe(); bringPanel(); panel.focus(); } },
    { text: '연동하기', onPick: () => connect.open() },
    { text: PLATFORM_MENU_TEXT, onPick: () => platforms.open() },
    { text: RECAP_TEXTS.menu, onPick: () => recapView.open() },
    { text: '취향 다시 고르기', onPick: retake },
    { text: '기록 지우기', onPick: clearHistory },
    { text: '프로필 삭제', onPick: () => dialog.open(), danger: true },
  ], {
    // Where the data comes from: the licences ask for it to be shown (README, 데이터와 라이선스).
    text: '자세히',
    lines: [
      '함께 들은 데이터: ListenBrainz', '태그: MusicBrainz (CC BY-NC-SA 3.0)', '앨범 표지: Cover Art Archive',
      ...(api.preview ? [PREVIEW_TEXTS.credit] : []),
    ],
  });
  const dialog = createDeleteDialog(deleteProfile);
  const connect = createConnectDialog({
    returnTo: () => menu.toggle,
    importListens: api.importListens ? (request, signal) => api.importListens!(request, signal) : undefined,
    link: () => link,
    onImported: (next, songs) => changeLink(next, songs),
    onDisconnect: () => changeLink(null),
  });
  /** While a platform is connected the recap is only about what that platform reports (docs/impl/v2/2-platform-recap.md). */
  const platformRecap = api.platformRecap ? createPlatformRecap({
    account: () => (link ? { platform: link.platform, user: link.user, name: 'ListenBrainz' } : null),
    ask: (request, signal) => api.platformRecap!(request, signal),
    storage,
    onChange: () => recapView.refresh(),
  }) : undefined;
  const recapView = createRecapView({ read: () => listenRecap(counted(), heardSongs), returnTo: () => menu.toggle, platform: platformRecap });
  /** What the platform reported goes with the connection, with the listens and with the profile. */
  function forgetPlatformRecap(): void {
    clearRecaps(storage);
    platformRecap?.forget();
  }
  const platforms = createPlatformDialog({
    current: () => currentPlatform(profile),
    onChoose(id) {
      if (!profile) return;
      profile = { ...profile, platform: id };
      persist();
      showPlatformInMenu(menu.el, id);
      announce(platformMessage(id));
    },
    returnTo: () => menu.toggle,
  });

  /** The logo brings the graph back to the first view. It changes nothing else. */
  const brand = h('button', { type: 'button', 'aria-label': 'TUNE, 그래프를 가운데로' }, createLogo(), 'TUNE');
  brand.addEventListener('click', () => {
    if (app.inert) return;
    tree.goHome();
    // On a phone the graph may have scrolled away.
    if (isNarrow() && window.scrollY > 0) window.scrollTo({ top: 0, behavior: isStill() ? 'auto' : 'smooth' });
  });
  /** The row below the graph; the rewind stands in its place. */
  const belowTree = h('div', { class: 'below-tree' },
    h('p', { class: 'rule' }, '회색·흰색 노래는 누르면 들은 곡으로 기록하고, 빨간 노래는 추천된 까닭을 보여줘요.'),
    legend, groupToggle, rewind.button, tree.controls);
  const treeArea = h('section', { class: 'tree-area', 'aria-label': '추천 그래프' }, tree.el, belowTree, rewind.el);
  const app = h('div', { class: 'app', hidden: true },
    h('header', {}, h('h1', { class: 'brand', title: 'Taste Understanding through Neural Engineering' }, brand), search, menu.el),
    h('main', {},
      treeArea,
      panel.el),
    dialog.el, connect.el, platforms.el, recapView.el, finalPick.el);
  /** The play bar at the bottom shows and controls the 10-second preview (backlog 7). Without previews there is none. */
  if (panel.player) {
    playBar = createPlayBar({ onToggle: toggleBar, onPrevious: () => stepPreview(-1), onNext: () => stepPreview(1) });
    app.append(playBar.el);
    liftAbove(playBar.el, notices);
  }
  root.replaceChildren(app, startup.el, notices, live);

  // ---- Asking the server for a pool ---------------------------------------

  /** Number of the latest request; the answer of any other is ignored. */
  let run = 0;
  let request: AbortController | null = null;
  /** The quiet time after a press; at its end refresh() asks. Only listen() starts it, and whatever cancels or replaces the request ends it. */
  let quiet: ReturnType<typeof setTimeout> | undefined;
  /** The pool on the screen is not the one for the present state: a new one is being asked for, or has to be. */
  let owed = false;
  /** The genre of the request that is on its way, and whether that request is only about more songs of the genre. */
  let askedGenre: GenreId | null = null;
  let lookingFor: GenreId | null = null;
  /** While the first pool of a screen (start, sign-up) is waited for: asks for it again. That screen then does the rest. */
  let opening: (() => void) | null = null;

  /** Nothing is on its way after this: no quiet time, no request, and a late answer is ignored. */
  function cancelPool(): void {
    clearTimeout(quiet);
    run++;
    request?.abort();
    request = null;
    lookingFor = null;
  }

  /** Asks for a pool for the profile and the history as they are now. An earlier request is cancelled. */
  async function requestPool(): Promise<Outcome> {
    cancelPool();
    const mine = new AbortController();
    request = mine;
    const number = run;
    askedGenre = category;
    try {
      const removed = feedback.removed.slice(-MAX_FEEDBACK);
      const pool = await api.pool({
        taste: tasteOf(profile!), history: counted(), ...(removed.length > 0 ? { removed } : {}), ...(category ? { genre: category } : {}),
      }, mine.signal);
      return number === run ? { kind: 'ok', pool } : { kind: 'stale' };
    } catch (error) {
      return number !== run || isAbort(error) || leaving ? { kind: 'stale' } : { kind: 'failed', error: toApiError(error) };
    } finally {
      if (request === mine) request = null;
    }
  }

  /**
   * The page is being left or reloaded: the browser breaks off the open request, and that looks like a failed one.
   * It must not take the pressed songs back, they are saved. If the page stays after all, it asks again.
   */
  let leaving: ReturnType<typeof setTimeout> | null = null;
  function stays(): void {
    if (!leaving) return;
    clearTimeout(leaving);
    leaving = null;
    if (owed && !request) void refresh('zoom');
  }
  for (const type of ['beforeunload', 'pagehide']) {
    window.addEventListener(type, () => {
      if (leaving) clearTimeout(leaving);
      leaving = setTimeout(stays, LEAVING_MS);
    });
  }
  window.addEventListener('pageshow', stays);

  const datasetOf = (pool: PoolResponse) => ({ nodes: pool.songs, edges: pool.edges, listenCounts: pool.listenCounts, relations: pool.relations });

  /** Makes the pool the one that everything is calculated from. False when it cannot be used. */
  function install(pool: PoolResponse): boolean {
    let next: Recommender;
    let view: Recommender | null;
    try {
      next = createRecommender(datasetOf(pool));
      view = genreView(pool);
    } catch {
      return false;
    }
    pool.songs.forEach(remember);
    heardSongs = new Map([...[...heardSongs].filter(([id]) => counted().includes(id)), ...pool.songs.map((s) => [s.id, s] as const)]);
    recommender = next;
    degraded = pool.degraded;
    views.clear();
    keepView(pool, view ?? next);
    return true;
  }

  /** The calculation over a pool with the songs that came for its genre; null when none came. */
  const genreView = (pool: PoolResponse) => (pool.genre?.songs.length ? createRecommender(withGenreSongs(datasetOf(pool), pool.genre)) : null);

  /** From now on `view` answers for the genre of this pool, and all its songs are known by name (the pool may be a newer one than that of 종합). */
  function keepView(pool: PoolResponse, view: Recommender): void {
    if (!pool.genre) return;
    [...pool.songs, ...pool.genre.songs].forEach(remember);
    if (pool.genre.songs.length) heardSongs = new Map([...heardSongs, ...pool.genre.songs.map((s) => [s.id, s] as const)]);
    views.set(pool.genre.id, view);
  }

  /** The first pool, at the start and after another tab signed up. */
  async function boot(motion: Motion, start: DOMRect | null): Promise<void> {
    app.hidden = true;
    startup.loading();
    opening = () => void boot(motion, start);
    const out = await requestPool();
    if (out.kind === 'stale') return;
    if (out.kind === 'failed' || !install(out.pool)) {
      startup.failed(out.kind === 'failed' ? out.error : { code: 'bad_response', message: TEXTS.badAnswer });
      return;
    }
    startup.hide();
    opening = null;
    settle((id) => out.pool.missing.includes(id));
    enter(motion, start);
    // Nothing is focused on a reload: a ring and a tooltip nobody asked for would be there at once. Tab reaches the graph.
  }

  /** Marks the pressed songs, all of them, and the list that is about to change. */
  function showPending(): void {
    tree.pending(new Set(pending.map(({ id }) => id)));
    panel.busy(owed || lookingFor !== null);
  }

  function workingText(): string {
    const newest = pending.at(-1);
    return newest ? TEXTS.working(song(newest.id).title, pending.length - 1) : TEXTS.workingAgain;
  }

  /** Ends the waiting for all pressed songs together: those that `isGone` are taken back out, the others stay. */
  function settle(isGone: (id: string) => boolean): { kept: string[]; gone: string[] } {
    const gone = pending.filter(({ id }) => isGone(id));
    const kept = pending.filter(({ id }) => !isGone(id));
    base = kept.reduce((all, { id }) => appendListen(all, id), base);
    for (const { id, wasRemoved } of gone) if (wasRemoved) feedback = removeSong(feedback, id);
    pending = [];
    owed = false;
    if (gone.length) persist();
    working.end();
    showPending();
    const ids = (list: Press[]) => [...new Set(list.map(({ id }) => id))];
    return { kept: ids(kept), gone: ids(gone) };
  }

  /**
   * Asks at once for the pool of the present state, whatever was on its way, and applies the answer once for everything
   * pressed until then. A press meanwhile cancels it (listen), so an answer that is used always covers all of `pending`.
   * keepView: the zoom after an answer that is not about pressed songs.
   */
  async function refresh(keepView: KeepView = false): Promise<void> {
    if (!profile) return;
    owed = true;
    problem.close();
    if (opening) return opening();
    if (!recommender) return;
    showPending();
    working.begin(workingText());
    const out = await requestPool();
    if (out.kind === 'stale') return;
    if (out.kind === 'failed') return refreshFailed(out.error, keepView);
    if (!install(out.pool)) return refreshFailed({ code: 'bad_response', message: TEXTS.badAnswer }, keepView);
    leaveRewind();
    const { kept, gone } = settle((id) => out.pool.missing.includes(id));
    const several = kept.length + gone.length > 1;
    recalculate();
    if (!kept.length && !gone.length) {
      render('adjust', keepView);
      announce(`추천을 새로 찾았어요. ${summary()}`);
      return;
    }
    render('listen', 'zoom');
    announce(summary());
    const { links } = recommender;
    const lonely = kept.filter((id) => !links.some((l) => l.a === id || l.b === id));
    if (lonely.length) {
      const text = several ? TEXTS.noLinksOf(titles(lonely)) : TEXTS.noLinks;
      // An undo that is still offered must stay reachable.
      if (!undo) notice.show(text, TEXTS.close);
      announce(text);
    }
    if (gone.length) showProblem(several ? TEXTS.noInfoOf(titles(gone)) : TEXTS.noInfo, null);
  }

  /** No new pool: pressed songs that the present pool has count with it, the others are taken back. */
  function refreshFailed(error: ApiError, keepView: KeepView): void {
    backToNow();
    const { kept, gone } = settle((id) => !recommender!.songs.has(id) && !engine()!.songs.has(id));
    if (kept.length || gone.length) {
      recalculate();
      render(kept.length ? 'listen' : 'adjust', 'zoom');
    }
    if (!gone.length) return showProblem(TEXTS.keptPool, () => void refresh(kept.length ? 'zoom' : keepView));
    const text = kept.length || gone.length > 1 ? TEXTS.songsFailed(titles(gone), kept.length)
      : error.code === 'no_songs' ? error.message : TEXTS.songFailed(titles(gone)[0]!);
    // The kept ones are recorded already: asking again covers them too.
    showProblem(text, () => {
      if (!profile || !recommender) return;
      gone.forEach(record);
      page = 'list';
      selected = null;
      persist();
      render(null);
      void refresh('zoom');
    });
  }

  const titles = (ids: string[]) => ids.map((id) => song(id).title);

  // ---- 추천 카테고리 (docs/impl/v2/1-category-recs.md) -------------------------

  /** Everything follows the choice at once: the five, the red songs and lines, the reasons, the cards and the play bar. */
  function chooseCategory(next: GenreId | null, area: readonly string[] | null = null): void {
    if (!profile || !recommender || rewind.on) return;
    // The view lies on the area of the genre before: it goes on to the next one, or back to the first view.
    const moves = area !== null || (next === null ? byArea : tree.area() !== null);
    if (next === category) {
      if (next === null && byArea) tree.goHome();
      if (next === null) byArea = false;
      return;
    }
    category = next;
    byArea = next !== null && (byArea || area !== null);
    panel.hold();
    resetView();
    problem.close();
    recalculate();
    render('adjust', true);
    if (moves && !(next && tree.showArea(next, area ?? []))) {
      tree.goHome();
      showFive();
    } else if (next === null && tree.isFitted()) tree.goHome();
    announce(`${CATEGORY_TEXTS.shown(next && genreLabel(next))} ${summary()}`);
    askGenre();
  }

  /** The songs of a genre can all lie beyond the first view: it moves to where they are. A view that the person chose stays. */
  function showFive(): void {
    if (category && results && !rewind.on) tree.showSongs(results.new.recommendations.map((r) => r.id));
  }

  /** 장르 영역 누르기 (area-press.ts): the area fills the view and its genre is chosen; pressed again, back to 종합 and the first view. */
  function pressArea({ genre, ids }: GenreGroup): void {
    if (!profile || !recommender || rewind.on) return;
    if (compare) {
      // The comparison knows no categories: only the view changes.
      byArea = tree.area() !== genre;
      if (byArea) tree.showArea(genre, ids);
      else tree.goHome();
    } else if (genre === category) {
      byArea = true;
      chooseCategory(null);
    } else chooseCategory(genre, ids);
  }

  // ---- 취향 되감기 (rewind.ts) ------------------------------------------------

  function openRewind(): void {
    const listens = basis();
    const from = engine();
    if (!profile || !results || !from || !listens.length) return;
    const other = compare || formula !== 'new';
    covered = new Map();
    for (const row of panel.el.querySelectorAll<HTMLElement>('.recommendations > .recs .rec-row')) {
      const img = row.querySelector<HTMLImageElement>('.cover-art');
      if (img && img.naturalWidth > 0) covered.set(row.dataset.id!, img);
    }
    resetView();
    rewind.open(listens.length, new Set(listens.filter((id) => !from.songs.has(id))).size, belowTree.offsetHeight);
    showRewind(true);
    if (other) recalculate();
    render(other ? 'adjust' : null, 'zoom');
    rewind.focus();
    announce(REWIND_TEXTS.opened);
  }

  function showRewind(on: boolean): void {
    belowTree.hidden = on;
    treeArea.classList.toggle('rewinding', on);
    tree.lock(on);
    bar.lock(on);
    finalPick.button.inert = on;
  }

  /** Ends the rewind without drawing: for whoever calculates and draws right after. False when there was none. */
  function leaveRewind(): boolean {
    if (!rewind.on) return false;
    const had = rewind.close();
    showRewind(false);
    if (had) rewind.button.focus({ preventScroll: true });
    return true;
  }

  /** Ends the rewind and shows the present again; nothing without one. */
  function backToNow(): void {
    if (!leaveRewind()) return;
    recalculate();
    render('adjust', 'zoom');
  }

  function closeRewind(): void {
    backToNow();
    rewind.button.focus({ preventScroll: true });
    announce(`${REWIND_TEXTS.closed} ${summary()}`);
  }

  /**
   * Asks for more songs of the chosen genre when fewer than `least` are left to recommend: at the choice when the present pool has few,
   * and later only when there are not even five any more. What was asked for another genre stops.
   */
  function askGenre(least = category && views.has(category) ? CATEGORY_LEAST : CATEGORY_ENOUGH): void {
    if (lookingFor) {
      cancelPool();
      working.end();
      showPending();
    }
    if (!profile || !recommender || opening) return;
    // A new pool is owed anyway. It brings the genre along: a request that does not know it yet is replaced, the quiet time goes on.
    if (owed) {
      if (request && category && askedGenre !== category) void refresh(true);
      return;
    }
    if (category && countOfGenre(engine()!.songs, category, new Set([...basis(), ...feedback.removed])) < least) void lookForGenre(category);
  }

  /** The answer brings a whole pool too, but only the genre takes it: 종합 stays as it was. */
  async function lookForGenre(genre: GenreId): Promise<void> {
    const answer = requestPool();
    lookingFor = genre;
    showPending();
    working.begin(CATEGORY_TEXTS.looking(genreLabel(genre)));
    const out = await answer;
    if (out.kind === 'stale') return;
    lookingFor = null;
    working.end();
    showPending();
    if (out.kind === 'ok') backToNow();
    try {
      if (out.kind === 'ok') keepView(out.pool, genreView(out.pool) ?? recommender!);
    } catch {
      out.kind = 'failed';
    }
    if (out.kind !== 'ok') return showProblem(CATEGORY_TEXTS.failed(genreLabel(genre)), () => askGenre());
    recalculate();
    render('adjust', true);
    announce(summary());
  }

  // ---- Sign-up ----------------------------------------------------------

  let signup: { view: ReturnType<typeof createSignup>; isNew: boolean } | null = null;
  /** Counts the sign-ups, so that waiting for the artists of one that was left stops. */
  let signupRun = 0;

  function openSignup(from: Profile | null, note?: string): void {
    signup?.view.stop();
    signup?.view.el.remove();
    opening = null;
    let committed = false;
    const view = createSignup({
      api, profile: from, note,
      onDone(next) {
        committed = true;
        profile = next;
        persist();
        const start = from === null ? view.circle().getBoundingClientRect() : null;
        void finishSignup(view, from === null, start);
      },
      onEdit() {
        signupRun++;
        opening = null;
        cancelPool();
      },
      onCancel() {
        // A taste that was chosen again but did not arrive is not kept.
        if (committed) {
          profile = from;
          persist();
        }
        cancelPool();
        closeSignup();
        menu.toggle.focus();
        // What was on its way for the graph behind the questions was cancelled too.
        if (owed) void refresh('zoom');
        else {
          working.end();
          showPending();
          askGenre();
        }
      },
    });
    signup = { view, isNew: from === null };
    // Nothing behind the questions can be reached meanwhile.
    app.inert = true;
    root.append(view.el);
    // The notices stand in the page, below the top bar: in the corner they would cover its text.
    view.el.children[0]!.after(notices);
    view.focus();
  }

  /** After the last question: waits for the first pool (and for the songs of the chosen artists), then shows the graph. */
  async function finishSignup(view: ReturnType<typeof createSignup>, isNew: boolean, start: DOMRect | null): Promise<void> {
    const number = ++signupRun;
    const began = Date.now();
    opening = () => void finishSignup(view, isNew, start);
    view.wait();
    for (;;) {
      const out = await requestPool();
      if (out.kind === 'stale' || number !== signupRun) return;
      if (out.kind === 'failed') return view.fail(out.error.message, () => void finishSignup(view, isNew, start));
      if (out.pool.pendingArtists.length && Date.now() - began < ARTISTS_WAIT_MS) {
        await new Promise((resolve) => setTimeout(resolve, ARTISTS_POLL_MS));
        if (number !== signupRun) return;
        continue;
      }
      if (!install(out.pool)) return view.fail(TEXTS.badAnswer, () => void finishSignup(view, isNew, start));
      const lost = out.pool.pendingArtists.map((id) => profile?.artistNames[id]).filter((name): name is string => !!name);
      const { kept, gone } = settle((id) => out.pool.missing.includes(id));
      closeSignup();
      // An earlier failure is over: this pool is the new one.
      problem.close();
      enter('grow', start);
      if (isNew) tree.focus(true);
      else menu.toggle.focus();
      if (lost.length) showNotice(TEXTS.artistsNotFound(lost), TEXTS.close);
      if (gone.length) showProblem(kept.length + gone.length > 1 ? TEXTS.noInfoOf(titles(gone)) : TEXTS.noInfo, null);
      return;
    }
  }

  function closeSignup(): void {
    signupRun++;
    opening = null;
    const el = signup?.view.el;
    signup?.view.stop();
    root.insertBefore(notices, live);
    signup = null;
    app.inert = false;
    if (!el) return;
    if (isStill() || app.hidden) el.remove();
    else {
      el.inert = true;
      el.classList.add('leaving');
      setTimeout(() => el.remove(), FLIGHT_MS);
    }
  }

  /** Shows the graph of the current profile. After signing up, my circle moves from `start` into the middle and the branches grow out of it. */
  function enter(motion: Motion, start: DOMRect | null = null): void {
    app.hidden = false;
    category = null;
    resetView();
    recalculate();
    render(motion);
    announce(`${profile!.name}의 그래프예요. ${summary()}`);
    const goal = tree.myPlace();
    if (!start || !goal || isStill() || !start.width) return;
    const flying = h('div', { class: 'flying', 'aria-hidden': 'true' });
    Object.assign(flying.style, { width: `${goal.size}px`, height: `${goal.size}px`, left: `${goal.x - goal.size / 2}px`, top: `${goal.y - goal.size / 2}px` });
    root.append(flying);
    const from = `translate(${start.x + start.width / 2 - goal.x}px, ${start.y + start.height / 2 - goal.y}px) scale(${start.width / goal.size})`;
    const flight = flying.animate([{ transform: from }, { transform: 'none' }], { duration: FLIGHT_MS, easing: 'cubic-bezier(.3, 0, .2, 1)' });
    const land = () => flying.remove();
    flight.onfinish = flight.oncancel = land;
  }

  function retake(): void {
    backToNow();
    openSignup(profile);
  }

  function deleteProfile(): void {
    const erased = erase(storage);
    forget();
    if (!erased) showBlocked();
  }

  /** Back to the very beginning, here or because another tab deleted the profile. */
  function forget(): void {
    leaveRewind();
    cancelPool();
    base = [];
    pending = [];
    owed = false;
    working.end();
    showPending();
    hideNotice();
    problem.close();
    startup.hide();
    menu.close();
    dialog.close();
    connect.close(false);
    platforms.close(false);
    recapView.close(false);
    finalPick.update([]);
    finalPick.updateTaste([]);
    panel.player?.stop();
    profile = null;
    link = null;
    forgetPlatformRecap();
    feedback = NO_FEEDBACK;
    settings = { ...DEFAULT_SETTINGS };
    results = null;
    recommender = null;
    category = null;
    views.clear();
    heardSongs = new Map();
    lastScene = null;
    degraded = false;
    app.hidden = true;
    openSignup(null);
    announce('프로필을 삭제했어요.');
  }

  // ---- Actions ----------------------------------------------------------

  function onPress(id: string, look: Look): void {
    if (rewind.on) return;
    if (id === ME) {
      showMe();
      bringPanel();
    } else if (look === 'rec' && isRecommended(id)) {
      showDetails(id);
      tree.flow(id);
      bringPanel();
    } else listen(id);
  }

  /** Adds a press to the listens. False when it changes nothing: the song is the latest one (pressed or imported), or is waiting for its pool already. */
  function record(id: string): boolean {
    if (counted().at(-1) === id || pending.some((p) => p.id === id)) return false;
    pending = [...pending, { id, wasRemoved: feedback.removed.includes(id) }];
    // Listening to a song that was taken out of the recommendations is a change of mind.
    feedback = restoreSong(feedback, id);
    return true;
  }

  /**
   * Records the listen at once; the recommendations change when the songs around it have come (design doc 7.2).
   * Several presses in a row become one request: each one starts the quiet time again.
   */
  function listen(id: string): void {
    if (!profile || !recommender || !record(id)) return;
    cancelPool();
    owed = true;
    page = 'list';
    selected = null;
    problem.close();
    if (!undo) hideNotice();
    persist();
    render(null);
    showPending();
    working.update(workingText());
    announce(`들은 곡으로 기록했어요: ${songName(id)}.${pending.length > 1 ? ` ${TEXTS.recordedMore(pending.length)}` : ''}`);
    quiet = setTimeout(() => void refresh(), PRESS_QUIET_MS);
  }

  function showDetails(id: string): void {
    page = 'song';
    selected = id;
    render(null);
    const rank = shown()?.recommendations.find((r) => r.id === id)?.rank;
    announce(`${rank}위 점수 내역을 보여줘요: ${songName(id)}`);
  }

  function showList(): void {
    page = 'list';
    selected = null;
    render(null);
  }

  function showMe(): void {
    page = 'me';
    selected = null;
    render(null);
    announce('내 취향 요약을 보여줘요.');
  }

  function showFormula(next: Formula, id: string | null = null): void {
    formula = next;
    selected = id;
    page = id === null ? 'list' : 'song';
    render('adjust');
    announce(`${next === 'new' ? '새 공식' : '옛 공식'} 그래프를 보여줘요. ${summary()}`);
  }

  /** In narrow windows the panel is below the graph: scroll so far that what was asked for can be read. */
  function bringPanel(): void {
    if (!isNarrow()) return;
    const top = panel.el.getBoundingClientRect().top - window.innerHeight * 0.4;
    if (top > 0) window.scrollBy({ top, behavior: isStill() ? 'auto' : 'smooth' });
  }

  let undo: { timer: ReturnType<typeof setTimeout> } | null = null;

  /** A notice with 되돌리기 that goes away after five seconds. */
  function offerUndo(message: string, onUndo: () => void): void {
    if (undo) clearTimeout(undo.timer);
    undo = { timer: setTimeout(hideNotice, UNDO_MS) };
    showNotice(message, TEXTS.undo, onUndo);
  }

  /** Clears the listens and the adjustments of the recommendations together: both are a fresh start. */
  function clearHistory(): void {
    backToNow();
    const adjusted = hasFeedback(feedback);
    const imported = (link?.listens.length ?? 0) > 0;
    if (!recorded().length && !adjusted && !imported) return showNotice('지울 기록이 없어요.', '닫기');
    const before = { base, pending, feedback, link };
    feedback = NO_FEEDBACK;
    // The connection stays; only its imported listens go, like the listens pressed here.
    if (link) link = emptied(link);
    forgetPlatformRecap();
    setHistory([], []);
    offerUndo(adjusted ? TEXTS.clearedAll : TEXTS.cleared, () => {
      // Songs picked and adjustments made after the reset stay, on top of the restored ones.
      feedback = {
        removed: [...before.feedback.removed, ...feedback.removed.filter((id) => !before.feedback.removed.includes(id))],
        moves: [...before.feedback.moves, ...feedback.moves],
      };
      // The imported listens come back only while the same account is still connected.
      if (link && before.link && link.platform === before.link.platform && link.user === before.link.user) link = before.link;
      // Songs that were still waiting when the history was cleared wait again, and all later ones with them: their order stays.
      if (before.pending.length) setHistory(before.base, [...before.pending, ...base.map((id) => ({ id, wasRemoved: false })), ...pending]);
      else setHistory(base.reduce(appendListen, before.base), pending);
      announce(`기록을 되돌렸어요. ${summary()}`);
    });
    announce(`${adjusted ? TEXTS.clearedAll : TEXTS.cleared} 5초 안에 되돌릴 수 있어요.`);
  }

  // ---- Adjusting the recommendations (live catalog docs 14) ----------------

  /** Saves the new adjustments and shows the five again at once: no new pool is needed. */
  function adjust(next: Feedback): void {
    leaveRewind();
    feedback = next;
    persist();
    recalculate();
    render('adjust', true);
  }

  function moveRec(id: string, step: -1 | 1): void {
    if (rewind.on) return;
    const order = results?.new.recommendations.map((r) => r.id) ?? [];
    // The latest listen is kept with the move: until the next listen the two songs keep the ranks given here.
    const next = moveSong(feedback, order, id, step, Date.now(), basis().at(-1) ?? null, category);
    if (next === feedback) return;
    adjust(next);
    const rank = results?.new.recommendations.find((r) => r.id === id)?.rank;
    announce(rank ? TEXTS.moved(song(id).title, rank) : TEXTS.movedOut(song(id).title));
    panel.focusTool(id, step < 0 ? 'up' : 'down', order.indexOf(id));
  }

  function removeRec(id: string): void {
    if (rewind.on) return;
    const order = results?.new.recommendations.map((r) => r.id) ?? [];
    const next = removeSong(feedback, id);
    if (next === feedback) return;
    const [from, before] = [recommender, new Map(views)];
    adjust(next);
    panel.focusTool(id, 'remove', order.indexOf(id));
    // Several songs taken out of one genre: the server has more of it.
    askGenre(CATEGORY_LEAST);
    offerUndo(TEXTS.removed(song(id).title), () => {
      // Songs of a genre that were asked for meanwhile came without this one: what was there before has it.
      if (recommender === from) {
        for (const [genre, view] of views) {
          if (view.songs.has(id)) continue;
          const earlier = before.get(genre);
          if (earlier?.songs.has(id)) views.set(genre, earlier);
          else views.delete(genre);
        }
      }
      adjust(restoreSong(feedback, id));
      askGenre();
      panel.focusTool(id, 'remove');
      announce(`${TEXTS.restored(song(id).title)} ${summary()}`);
    });
    announce(`${TEXTS.removed(song(id).title)} 5초 안에 되돌릴 수 있어요. ${summary()}`);
  }

  function setHistory(nextBase: string[], nextPending: Press[]): void {
    leaveRewind();
    base = nextBase;
    pending = nextPending;
    resetView();
    persist();
    recalculate();
    render('adjust');
    void refresh();
  }

  /** After an import or a disconnect: the listens that count changed, so the results and the pool follow. */
  function changeLink(next: Link | null, songs: SongBrief[] = []): void {
    backToNow();
    for (const brief of songs) if (!known.has(brief.id)) remember(brief);
    const before = JSON.stringify(counted());
    if (link?.user !== next?.user) forgetPlatformRecap();
    link = next;
    persist();
    if (!profile || !recommender) return;
    if (JSON.stringify(counted()) === before) {
      render(null);
      return;
    }
    // Songs that are still waiting go on waiting; the new request covers them.
    resetView();
    recalculate();
    render('adjust');
    void refresh();
  }

  function resetView(): void {
    compare = false;
    formula = 'new';
    page = 'list';
    selected = null;
  }

  // ---- Calculation and drawing ------------------------------------------

  function shown(): Result | null {
    return results && (results[formula] ?? results.new);
  }

  function isRecommended(id: string): boolean {
    return shown()?.recommendations.some((r) => r.id === id) ?? false;
  }

  function recalculate(): void {
    const from = engine();
    if (!profile || !recommender || !from) return;
    results = { new: from.recommend(profile, seen(), settings, feedback, ...(category ? [category] : [])), old: compare ? recommender.recommendOld(seen(), feedback) : null };
    // Counted like the genres of the recap. Songs that still wait for their pool count when it has come, like everywhere else.
    bar.update(topCategories(listenRecap(basis(), heardSongs).genres.map((g) => g.key as GenreId), profile.genres, category), category);
    // The details always belong to a song that is red right now.
    if (selected !== null && !isRecommended(selected)) {
      selected = null;
      page = 'list';
    }
  }

  let drawnSize = '';

  /** motion null: the graph itself did not change. keepView: what happens to the zoom (tree.ts); 'zoom' for a listen. */
  function render(motion: Motion | null, keepView: KeepView = false): void {
    if (!profile || !results) return;
    menu.update(profile.name, counted().length);
    connect.refresh();
    showPlatformInMenu(menu.el, profile.platform);
    panel.update({
      page, profile, history: seen(), compare, formula, results, selected, settings, degraded, category: category && genreLabel(category),
      rewound: rewind.on ? REWIND_TEXTS.panel(rewind.at) : null,
    });
    rewind.available(basis().length > 0);
    bar.reveal(category);
    tree.select(selected);
    // The cards stay those of now; their button rests while rewinding.
    if (!rewind.on) finalPick.update(results.new.recommendations.map((r) => engine()?.songs.get(r.id)).filter((s): s is NonNullable<typeof s> => !!s), category && genreLabel(category));
    // '내 음악 취향' below the cards: the same weights as the new formula (core/shares.ts).
    if (recommender && !rewind.on) finalPick.updateTaste(genreShares(profile, recommender.songs, basis(), settings, results.new.tasteWeight));
    paintBar(panel.player?.now ?? null);
    recapView.refresh();
    if (motion === null) return;
    if (keepView === false) byArea = false;
    const size = viewport();
    drawnSize = `${size.width}x${size.height}`;
    // Songs of one genre lie together as far as the lines allow, whether or not the genre areas are switched on.
    lastScene = buildScene(shown()!, seen(), size, genresNow());
    tree.update(lastScene, motion, keepView);
    showGroups();
    if (keepView === true) tree.refitArea();
    showFive();
  }

  /** The genre areas behind the songs of the drawn scene (groups.ts); none when switched off. */
  function showGroups(): void {
    const from = engine();
    tree.setGroups(groupsOn && lastScene && from ? groupsOfScene(lastScene, from.songs) : []);
  }

  function isNarrow(): boolean {
    return typeof matchMedia === 'function' && matchMedia(NARROW).matches;
  }

  function viewport(): { width: number; height: number } {
    const width = tree.el.clientWidth || 904;
    return { width, height: isNarrow() ? Math.max(STACKED_HEIGHT, Math.round(STACKED_AREA / width)) : tree.el.clientHeight || 687 };
  }

  function onResize(): void {
    if (app.hidden) return;
    const { width, height } = viewport();
    if (`${width}x${height}` === drawnSize) return;
    render('none');
  }

  // ---- The play bar (backlog 7) -------------------------------------------

  /** The new formula's five in the order of the list: ▶ of the empty bar plays the first, the arrows move along them. */
  function previewOrder(): string[] {
    return results?.new.recommendations.map((r) => r.id) ?? [];
  }

  function paintBar(now: PreviewNow | null): void {
    if (!playBar) return;
    const order = previewOrder();
    const at = now ? order.indexOf(now.id) : -1;
    const known = now ? song(now.id) : null;
    playBar.update({
      track: known ? { title: known.title, artist: known.artist, art: known.cover ? coverSrc(known.id, 250) : null } : null,
      state: now?.state ?? 'empty',
      seconds: now?.seconds ?? 0,
      first: order[0] ? song(order[0]).title : null,
      canPrevious: at > 0,
      canNext: at >= 0 && at < order.length - 1,
    });
    if (!now) announcedPreview = null;
    else if (now.state === 'playing' && announcedPreview !== now.id && known) {
      announcedPreview = now.id;
      announce(PLAYBAR_TEXTS.nowPlaying(known.title, known.artist));
    }
  }

  /** ■ while something plays; ▶ on the empty bar plays the first recommendation. */
  function toggleBar(): void {
    const player = panel.player;
    if (!player) return;
    if (player.now) player.stop();
    else {
      const first = previewOrder()[0];
      if (first) player.toggle(first);
    }
  }

  /** The preview of the song before or after the one playing, in the list. */
  function stepPreview(step: -1 | 1): void {
    const player = panel.player;
    const now = player?.now;
    if (!player || !now) return;
    const order = previewOrder();
    const at = order.indexOf(now.id);
    const to = order[at + step];
    if (at >= 0 && to) player.toggle(to);
  }

  // ---- Messages and saving ----------------------------------------------

  function summary(): string {
    const recs = shown()?.recommendations ?? [];
    return recs.length ? `${category ? `${genreLabel(category)} ` : ''}추천 ${recs.length}곡: ${recs.map((r) => `${r.rank}위 ${song(r.id).title}`).join(', ')}` : '추천할 곡이 없어요.';
  }

  function announce(message: string): void {
    // A trailing space makes screen readers repeat a message that did not change.
    live.textContent = live.textContent === message ? `${message}\u00a0` : message;
  }

  function showNotice(message: string, action: string, onAction: (() => void) | null = null): void {
    notice.show(message, action, onAction);
    announce(message);
  }

  /** A failure with a way to try again (or just to close it). */
  function showProblem(message: string, onRetry: (() => void) | null): void {
    problem.show(message, onRetry ? TEXTS.retry : TEXTS.close, onRetry);
    announce(message);
  }

  function hideNotice(): void {
    if (undo) clearTimeout(undo.timer);
    undo = null;
    // On a phone the menu is at the top of the page: the page stays where the person is.
    if (notice.close() && !app.hidden) menu.toggle.focus({ preventScroll: true });
  }

  function hideProblem(): void {
    if (problem.close() && !app.hidden) menu.toggle.focus({ preventScroll: true });
  }

  function persist(): void {
    const saved = save(storage, { profile, history: recorded(), settings, feedback, link });
    if (!saved && canSave) showBlocked();
    canSave = saved;
  }

  // Every tab saves the whole state, so a tab left behind would erase what another one recorded.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY && !LEGACY_KEYS.includes(e.key ?? '') && e.key !== null) return;
    const latest = load(storage);
    if (latest.status !== 'ok') return;
    if (!latest.profile) {
      if (profile) forget();
      return;
    }
    const isFirst = profile === null;
    const changed = isFirst || JSON.stringify([tasteOf(profile!), counted()]) !== JSON.stringify([tasteOf(latest.profile), listensOf(latest.history, latest.link)]);
    ({ profile, settings, feedback } = latest);
    if (link?.user !== latest.link?.user) platformRecap?.forget();
    link = latest.link ?? null;
    adoptHistory(latest.history);
    if (isFirst) {
      closeSignup();
      void boot('none', null);
      return;
    }
    leaveRewind();
    // Questions that are open here stay open; their answers replace only the profile.
    recalculate();
    render('adjust');
    if (changed) void refresh();
    else showPending();
  });

  /**
   * Takes over the listens of another tab. What this tab still waits for goes on waiting as long as it is in there,
   * and so does everything after it; a song that is not there any more was cleared or taken back.
   */
  function adoptHistory(history: string[]): void {
    const mine = recorded();
    const settled = mine.slice(0, Math.max(0, mine.length - pending.length));
    const times = (list: string[], id: string) => list.filter((other) => other === id).length;
    // An earlier listen to the same song is not the one that waits.
    const places = pending.filter(({ id }) => times(history, id) > times(settled, id)).map(({ id }) => history.lastIndexOf(id));
    const from = Math.min(history.length, ...places);
    const waiting = pending;
    base = history.slice(0, from);
    pending = history.slice(from).map((id) => waiting.find((p) => p.id === id) ?? { id, wasRemoved: false });
  }

  function showBlocked(): void {
    showNotice('이 브라우저에서는 저장할 수 없어요. 새로고침하면 처음부터 시작해요.', '닫기');
  }

  const MESSAGES: Partial<Record<LoadStatus, string>> = {
    damaged: '저장된 기록을 읽지 못해 새로 시작했어요.',
    'no-profile': '저장된 취향을 읽지 못했어요. 들은 기록은 그대로예요.',
  };
  if (profile) {
    if (loaded.migrated) persist();
    void boot('none', null);
  } else openSignup(null, base.length ? `전에 들은 기록 ${base.length}개를 이어서 쓸게요. 이름과 취향만 알려 주세요.` : undefined);
  if (loaded.status === 'blocked') showBlocked();
  const message = MESSAGES[loaded.status];
  if (message) {
    if (profile) persist();
    showNotice(message, '닫기');
  }
}

const isStill = () => document.hidden || typeof Element.prototype.animate !== 'function'
  || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** What the shapes and lines mean, and how to move around. Shown on demand. */
function createLegend(): HTMLElement {
  const toggle = h('button', { type: 'button', class: 'quiet', 'aria-expanded': 'false', 'aria-controls': 'legend' }, '표시 설명');
  const popup = h('div', { id: 'legend', class: 'popover legend', hidden: true },
    h('ul', {}, ...([
      ['key-me', '나. 누르면 내 취향 요약'], ['key-rec', '추천 곡과 순위'], ['key-taste', '가입할 때 고른 취향에 맞는 곡. 다른 표시와 겹치면 빨간 테두리가 둘러져요'],
      ['key-latest', '방금 들은 곡'], ['key-heard', '전에 들은 곡'], ['key-song', '아직 듣지 않은 곡. 취향에 가까운 곡일수록 크고 가까이 있어요'],
      ['key-listen', '나와 들은 곡 사이. 최근에 들을수록 굵어요'], ['key-path', '추천 곡까지 가장 강한 연결'], ['key-line', '그 밖의 연결'],
      ['key-dashed', '함께 들은 데이터가 없어 곡 정보나 가수 관계로 연결'],
      ['key-come', '노래에 마우스를 잠시 두면: 그 노래를 들었을 때 새로 추천될 곡과 순위 (예상)'],
    ] as const).map(([key, text]) => h('li', {}, h('i', { class: key }, key === 'key-rec' || key === 'key-come' ? '1' : ''), h('span', {}, text)))),
    createGroupLegend(),
    h('p', { class: 'note' }, '확대: 휠이나 두 손가락, +와 − 버튼. 확대하면 노래 제목이 나와요.'),
    h('p', { class: 'note' }, '키보드: Tab으로 그래프에 들어가 방향키로 움직이고 Enter로 눌러요.'));
  const el = h('div', { class: 'legend-box' }, toggle, popup);
  const show = (on: boolean) => {
    popup.hidden = !on;
    setAttrs(toggle, { 'aria-expanded': String(on) });
  };
  toggle.addEventListener('click', () => show(popup.hasAttribute('hidden')));
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || popup.hidden) return;
    show(false);
    toggle.focus();
  });
  window.addEventListener('pointerdown', (e) => {
    if (!el.contains(e.target as Node)) show(false);
  });
  return el;
}
