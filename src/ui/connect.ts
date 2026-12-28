/**
 * '음악 플랫폼 연동' (docs/impl/D-platform-connect.md, docs/impl/v3/a-history-file.md). The public listens of ListenBrainz
 * are imported with a user name, no key. Spotify, YouTube Music and Apple Music give their history as a file, which is
 * read in this browser. The other platforms are plain grey list items with the reason they are not available yet.
 * Nothing is sent before 들은 기록 가져오기 is pressed or a file is chosen.
 */
import './connect.css';
import { isAbort, toApiError } from '../api/client';
import type { ImportRequest, ImportResponse, MatchRequest, MatchResponse, NamedTrack, SongBrief } from '../api/types';
import { h } from './dom';
import { HistoryFileError, readHistory, type FileService, type HistoryRead } from './history-file';
import { cleanUser, fileLinkFrom, linkFrom, userProblem, type Link } from './listens';

export interface Platform {
  id: 'listenbrainz' | 'apple-music' | 'spotify' | 'youtube-music' | 'melon' | 'genie' | 'flo' | 'bugs' | 'deezer' | 'lastfm';
  name: string;
  /** One or two letters on a plain circle. No logos or brand colours. */
  mark: string;
  /** Why it cannot be connected directly yet; empty for ListenBrainz. */
  why: string;
  /** Its history can be brought as a file that the person downloads there. */
  file?: true;
}

export const PLATFORMS: readonly Platform[] = [
  { id: 'listenbrainz', name: 'ListenBrainz', mark: 'LB', why: '' },
  { id: 'apple-music', name: 'Apple Music', mark: 'A', why: '유료 개발자 계정 필요', file: true },
  { id: 'spotify', name: 'Spotify', mark: 'S', why: 'Premium·앱 심사 필요', file: true },
  { id: 'youtube-music', name: 'YouTube Music', mark: 'Y', why: '공식 API 없음', file: true },
  { id: 'melon', name: '멜론', mark: '멜', why: '공개 API 없음' },
  { id: 'genie', name: '지니', mark: '지', why: '공개 API 없음' },
  { id: 'flo', name: 'FLO', mark: 'F', why: '공개 API 없음' },
  { id: 'bugs', name: '벅스', mark: '벅', why: '공개 API 없음' },
  { id: 'deezer', name: 'Deezer', mark: 'D', why: 'API 이용 막힘' },
  { id: 'lastfm', name: 'Last.fm', mark: 'L', why: '유료 Pro 계정 필요' },
];

export const CONNECT_TEXTS = {
  title: '음악 플랫폼 연동',
  note: '다른 서비스에서 들은 기록을 가져와 추천에 반영해요. ListenBrainz는 사용자 이름으로, Spotify·YouTube Music·Apple Music은 내려받은 파일로 가져와요.',
  listLabel: '연동할 플랫폼',
  soon: '준비 중',
  unsupported: '이 서버에서는 쓸 수 없어요',
  off: '연결 안 됨',
  on: '연결됨',
  about: 'ListenBrainz에 공개된 최근 들은 기록 300번에서 노래를 찾아, 최근 것부터 최대 100번을 가져와요. 사용자 이름은 ListenBrainz에만 전달되고, 가져온 기록은 이 브라우저에만 저장돼요. ListenBrainz에는 아무것도 올리지 않아요. 찾은 노래의 번호는 여기서 누른 노래처럼 추천을 받을 때 들은 순서대로 TUNE 서버로 보내요. 연결한 동안 리캡은 ListenBrainz에 기록된 것으로 만들어요.',
  label: 'ListenBrainz 사용자 이름',
  import: '들은 기록 가져오기',
  working: 'ListenBrainz에서 들은 기록을 받고 노래를 찾고 있어요.',
  workingLong: '조금 더 걸리고 있어요. 30초 안에 끝나요.',
  progress: '가져오는 중',
  cancel: '취소',
  cancelled: '가져오기를 취소했어요.',
  goesOn: '창을 닫아도 계속 가져와요.',
  behind: '기록을 계속 가져오고 있어요. 끝나면 알려 드릴게요.',
  kept: '전에 가져온 기록은 그대로예요.',
  userLabel: '연결한 사용자: ',
  when: (ms: number) => `마지막으로 가져온 때: ${new Date(ms).toLocaleString('ko-KR', { dateStyle: 'long', timeStyle: 'short' })}`,
  again: '다시 가져오기',
  disconnect: '연동 해제',
  confirm: (n: number) => `연동을 해제하면 사용자 이름, 가져온 기록 ${n}번, 받아 둔 리캡이 지워져요. 직접 들은 기록은 그대로예요.`,
  confirmNo: '취소',
  confirmYes: '해제',
  disconnected: 'ListenBrainz 연동을 해제했어요. 가져온 기록을 지웠어요.',
  close: '닫기',
  file: '파일로 가져오기',
  fileOn: '가져왔어요',
};

/** `...` in a step is where the link stands. */
interface Guide { name: string; page: string; url: string; steps: readonly string[]; wait: string }
const LAST_STEP = '받은 zip 파일을 풀지 말고 그대로 아래에서 골라요.';
export const GUIDES: Record<FileService, Guide> = {
  spotify: {
    name: 'Spotify', page: 'Spotify 개인정보 페이지', url: 'https://www.spotify.com/account/privacy/',
    steps: ['...에서 내 데이터를 요청해요. ‘계정 데이터’(최근 1년)면 충분해요.', '준비됐다는 메일이 오면 파일을 내려받아요.', LAST_STEP],
    wait: '받기까지 며칠 걸려요. ‘전체 스트리밍 기록’은 30일까지 걸릴 수 있어요.',
  },
  'youtube-music': {
    name: 'YouTube Music', page: 'Google 테이크아웃', url: 'https://takeout.google.com/',
    steps: ['...에서 모두 선택 해제한 뒤 ‘YouTube 및 YouTube Music’만 골라요.', '‘여러 형식’을 눌러 기록을 HTML에서 JSON으로 바꾸고 내보내요.', LAST_STEP],
    wait: '보통 몇 분에서 몇 시간 안에 메일이 와요.',
  },
  'apple-music': {
    name: 'Apple Music', page: 'Apple 데이터 및 개인정보 보호', url: 'https://privacy.apple.com/',
    steps: ['...에서 ‘데이터 사본 요청’을 누르고 Apple 미디어 서비스 정보를 골라요.', '준비됐다는 메일이 오면 파일을 내려받아요.', LAST_STEP],
    wait: '받기까지 7일쯤 걸릴 수 있어요.',
  },
  listenbrainz: {
    name: 'ListenBrainz', page: 'ListenBrainz 내보내기', url: 'https://listenbrainz.org/settings/export/',
    steps: ['...에서 기록을 내보내요.', LAST_STEP], wait: '',
  },
};

export const FILE_TEXTS = {
  title: (name: string) => `${name} 기록 파일`,
  privacy: '파일은 이 브라우저 안에서만 읽어요. 최근 노래 최대 300곡의 제목과 가수만 TUNE 서버로 보내 찾고, 없으면 ListenBrainz에 물어봐요. 이 목록은 저장하지 않아요. 그 뒤 추천을 받을 때는 여기서 누른 노래처럼, 찾은 노래의 번호를 들은 순서대로 보내요. 들은 시각은 보내지 않아요.',
  choose: '파일 고르기',
  other: '다른 파일 고르기',
  drop: '파일을 이 창에 끌어다 놓아도 돼요. 여러 개도 괜찮아요.',
  newTab: ' (새 탭에서 열려요)',
  /** from: null when what was there has gone meanwhile. */
  replace: (from: Link | null, to: string) => `${!from ? '가져온 기록을' : from.platform === 'file' ? `${servicesOf(from.services)} 기록 ${from.found}곡을`
    : from.found ? `ListenBrainz 연결과 기록 ${from.found}곡을` : 'ListenBrainz 연결을'} ${to} 기록으로 바꿀까요? 직접 들은 기록은 그대로예요.`,
  replaceNo: '그대로 두기',
  replaceYes: '바꾸기',
  reading: '파일을 읽고 있어요.',
  finding: '노래를 찾고 있어요.',
  findingLong: '조금 더 걸리고 있어요. 30초 안에 끝나요.',
  confirm: (n: number) => `연동을 해제하면 파일에서 가져온 기록 ${n}번이 지워져요. 직접 들은 기록은 그대로예요.`,
  disconnected: '파일에서 가져온 기록을 지웠어요.',
  failed: (n: number) => `파일 ${n}개는 읽지 못했어요.`,
  none: (missed: number) => `파일은 읽었지만 ${missed}곡을 모두 찾지 못했어요.`,
  noneNow: '지금은 노래를 찾지 못했어요. 잠시 뒤에 다시 시도해 주세요.',
  retry: '다시 시도',
  missed: (n: number) => `찾지 못한 노래 ${n}곡 보기`,
};

const servicesOf = (services: readonly FileService[] = []) => services.map((id) => GUIDES[id].name).join('·') || '파일';

/** What the last import found, in a sentence (4.6 of the spec). */
export function resultMessage(link: Link): string {
  if (link.importedAt === null) return '가져온 기록이 없어요.';
  const { found, missed, scanned, degraded, listens } = link;
  // Both numbers: the menu counts listens, and a song is often among them more than once.
  const got = `들은 기록 ${listens.length}번(서로 다른 노래 ${found}곡)을 가져왔어요.`;
  const base = scanned === 0 ? '가져올 들은 기록이 없어요.'
    : found === 0 ? `가져온 노래가 없어요. ${missed}곡은 찾지 못했어요.`
    : missed === 0 ? got
    : `${got} ${missed}곡은 찾지 못했어요.`;
  const left = link.nameless ? ` 가수 이름이 없는 ${link.nameless}곡은 뺐어요.` : '';
  return degraded ? `${base}${left} 일부는 지금 확인하지 못했어요. 나중에 다시 가져오면 더 찾을 수 있어요.` : base + left;
}

/** A tile that does nothing yet: a plain list item, no Tab stop. A screen reader reads "Apple Music 준비 중 유료 개발자 계정 필요". */
function soonTile({ name, mark }: Platform, why: string): HTMLLIElement {
  return h('li', { class: 'platform', 'aria-disabled': 'true' },
    h('span', { class: 'platform-mark', 'aria-hidden': 'true' }, mark),
    h('span', { class: 'platform-name' }, name),
    h('span', { class: 'platform-soon' }, CONNECT_TEXTS.soon),
    h('span', { class: 'platform-why' }, why));
}

export interface ConnectOptions {
  returnTo: () => HTMLElement | null;
  importListens?: (request: ImportRequest, signal: AbortSignal) => Promise<ImportResponse>;
  /** Finds the songs of a history file; without it no files are offered. */
  matchTracks?: (request: MatchRequest, signal: AbortSignal) => Promise<MatchResponse>;
  link: () => Link | null;
  onImported: (link: Link, songs: SongBrief[]) => void;
  onDisconnect: () => void;
  /** Tells how an import goes or ended while the window is closed. `goesOn`: true until `settled` or the next message. */
  notify: (message: string, goesOn: boolean) => void;
  /** An import behind the closed window waits for an answer, which opening the window gives. */
  ask: (message: string) => void;
  /** What `ask` or a message that goes on said is over. */
  settled: () => void;
}

/**
 * Escape, 닫기 and a press on the backdrop close it; the focus goes back to `returnTo`. An import that runs goes on behind
 * the closed window and tells its result with `notify`: only 취소 and `reset` stop it.
 */
export function createConnectDialog(options: ConnectOptions) {
  const T = CONNECT_TEXTS;
  const lb = PLATFORMS[0]!;
  const supported = !!options.importListens;

  // --- ListenBrainz section
  const input = h('input', {
    id: 'connect-lb-user', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 64,
    'aria-describedby': 'connect-lb-about connect-lb-problem',
  });
  const problem = h('p', { id: 'connect-lb-problem', class: 'field-error', role: 'alert' });
  const importButton = h('button', { type: 'button', class: 'primary' }, T.import);
  const form = h('div', { class: 'connect-form' },
    h('p', { id: 'connect-lb-about', class: 'field-note' }, T.about),
    h('div', { class: 'field' }, h('label', { for: 'connect-lb-user' }, T.label), input, problem),
    h('div', { class: 'connect-actions' }, importButton));

  const userName = h('strong');
  const user = h('p', { class: 'connect-user' }, T.userLabel, userName);
  const result = h('p', { class: 'connect-result' });
  const when = h('p', { class: 'connect-when field-note' });
  const againProblem = h('p', { id: 'connect-lb-again-problem', class: 'field-error', role: 'alert' });
  const again = h('button', { type: 'button', class: 'secondary' }, T.again);
  const disconnect = h('button', { type: 'button', class: 'secondary connect-danger' }, T.disconnect);
  const confirmText = h('p', { class: 'connect-confirm-text' });
  const confirmNo = h('button', { type: 'button', class: 'secondary' }, T.confirmNo);
  const confirmYes = h('button', { type: 'button', class: 'primary' }, T.confirmYes);
  const confirm = h('div', { class: 'connect-confirm', hidden: true }, confirmText, confirmNo, confirmYes);
  const status = h('div', { class: 'connect-status', hidden: true },
    user, result, when, againProblem, h('div', { class: 'connect-actions' }, again, disconnect), confirm);

  const progressText = h('p', { class: 'connect-progress-text' }, T.working);
  const cancel = h('button', { type: 'button', class: 'secondary' }, T.cancel);
  const progress = h('div', { class: 'connect-progress', hidden: true },
    h('progress', { 'aria-label': T.progress }), h('div', { class: 'connect-progress-words' }, progressText, h('p', {}, T.goesOn)), cancel);

  const lbTitle = h('h3', { id: 'connect-lb-title', tabindex: -1 }, lb.name);
  const section = h('section', { id: 'connect-lb', class: 'connect-lb', hidden: true, 'aria-labelledby': 'connect-lb-title' },
    lbTitle, form, status, progress);

  // --- history files: one section, whose guide follows the pressed tile
  const withFiles = !!options.matchTracks;
  const fileTitle = h('h3', { id: 'connect-file-title', tabindex: -1 });
  const steps = h('ol', { class: 'connect-steps' });
  const waitNote = h('p', { class: 'field-note' });
  const guide = h('div', { class: 'connect-guide' }, steps, waitNote);
  const fileResult = h('p', { class: 'connect-result' });
  const fileWhen = h('p', { class: 'connect-when field-note' });
  const filePrivacy = h('p', { id: 'connect-file-privacy', class: 'field-note' }, FILE_TEXTS.privacy);
  const picker = h('input', { type: 'file', multiple: true, hidden: true });
  const choose = h('button', { type: 'button', class: 'primary', 'aria-describedby': 'connect-file-privacy' }, FILE_TEXTS.choose);
  const fileDisconnect = h('button', { type: 'button', class: 'secondary connect-danger' }, T.disconnect);
  const retry = h('button', { type: 'button', class: 'secondary', hidden: true }, FILE_TEXTS.retry);
  const fileProblem = h('p', { class: 'field-error', role: 'alert' });
  const dropNote = h('p', { class: 'field-note connect-drop' }, FILE_TEXTS.drop);
  const fileConfirmText = h('p', { class: 'connect-confirm-text' });
  const fileConfirmNo = h('button', { type: 'button', class: 'secondary' }, T.confirmNo);
  const fileConfirmYes = h('button', { type: 'button', class: 'primary' }, T.confirmYes);
  const fileConfirm = h('div', { class: 'connect-confirm', hidden: true }, fileConfirmText, fileConfirmNo, fileConfirmYes);
  const fileProgressText = h('p', { class: 'connect-progress-text' });
  const fileBar = h('progress', { 'aria-label': T.progress, max: 1 });
  const fileCancel = h('button', { type: 'button', class: 'secondary' }, T.cancel);
  const fileProgress = h('div', { class: 'connect-progress', hidden: true }, fileBar,
    h('div', { class: 'connect-progress-words' }, fileProgressText, h('p', {}, T.goesOn)), fileCancel);
  /** The songs that were not found, closed at first. Only here, as long as the window shows this result. */
  const missedTitle = h('summary');
  const missedList = h('ul');
  const missedBox = h('details', { class: 'connect-missed', hidden: true }, missedTitle, missedList);
  const fileActions = h('div', { class: 'connect-actions' }, choose, retry, fileDisconnect);
  const fileSection = h('section', { id: 'connect-file', class: 'connect-lb connect-file', hidden: true, 'aria-labelledby': 'connect-file-title' },
    fileTitle, fileResult, fileWhen, guide, fileActions, fileConfirm, fileProgress, fileProblem, missedBox, dropNote, filePrivacy, picker);

  /** Asks, once there is something to import, before it takes the place of what is there; stands below the buttons of the section that asks. */
  const replaceText = h('p', { class: 'connect-confirm-text' });
  const replaceNo = h('button', { type: 'button', class: 'secondary' }, FILE_TEXTS.replaceNo);
  const replaceYes = h('button', { type: 'button', class: 'primary' }, FILE_TEXTS.replaceYes);
  const replace = h('div', { class: 'connect-confirm connect-replace', hidden: true }, replaceText, replaceNo, replaceYes);

  // --- tiles
  const state = h('span', { class: 'platform-state' }, T.off);
  const tile = h('button', { type: 'button', class: 'platform platform-option', 'aria-expanded': 'false', 'aria-controls': 'connect-lb' },
    h('span', { class: 'platform-mark', 'aria-hidden': 'true' }, lb.mark),
    h('span', { class: 'platform-name' }, lb.name),
    state);
  const fileTiles = new Map<FileService, { button: HTMLButtonElement; state: HTMLElement }>();
  function fileTile({ id, name, mark }: Platform): HTMLLIElement {
    const mine = h('span', { class: 'platform-state' }, T.file);
    const button = h('button', { type: 'button', class: 'platform platform-option', 'aria-expanded': 'false', 'aria-controls': 'connect-file' },
      h('span', { class: 'platform-mark', 'aria-hidden': 'true' }, mark), h('span', { class: 'platform-name' }, name), mine);
    fileTiles.set(id as FileService, { button, state: mine });
    button.addEventListener('click', () => pressFileTile(id as FileService));
    return h('li', {}, button);
  }
  const tiles = PLATFORMS.map((p) => (p.id === 'listenbrainz'
    ? (supported ? h('li', {}, tile) : soonTile(p, T.unsupported))
    : p.file && withFiles ? fileTile(p) : soonTile(p, p.why)));
  const list = h('ul', { class: 'platforms', 'aria-label': T.listLabel }, ...tiles);

  const live = h('p', { id: 'connect-live', class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const done = h('button', { type: 'button', class: 'secondary' }, T.close);
  const el = h('dialog', { class: 'dialog connect', 'aria-labelledby': 'connect-title', 'aria-describedby': 'connect-text' },
    h('h2', { id: 'connect-title' }, T.title),
    h('p', { id: 'connect-text', class: 'connect-note' }, T.note),
    list, section, fileSection, live,
    h('div', { class: 'dialog-buttons connect-buttons' }, done));

  // --- state
  let importing: AbortController | null = null;
  /** The service whose file section is open or was open last. */
  let service: FileService = 'spotify';
  /** What was read when finding its songs failed, for 다시 시도. Goes with the window. */
  let unmatched: HistoryRead | null = null;
  /** What goes on when the replacement is agreed to. */
  let agreed: (() => void) | null = null;
  /** What takes the place, for the question. */
  let replacing = '';
  let failedFiles = 0;
  /** The section whose import runs. */
  let busyIn: HTMLElement | null = null;
  /** The section with a result that came while the window was closed. */
  let unseen: HTMLElement | null = null;
  let longTimer: ReturnType<typeof setTimeout> | null = null;
  const isOpen = () => el.hasAttribute('open');

  function say(text: string): void {
    live.textContent = live.textContent === text ? `${text}\u00a0` : text;
  }

  function showProblem(target: HTMLElement, text: string): void {
    target.textContent = text;
    if (target === problem) input.setAttribute('aria-invalid', 'true');
  }
  /** A failure keeps what was imported before, and says so when there is something. */
  const withKept = (text: string) => (options.link()?.listens.length ? `${text} ${T.kept}` : text);

  function showMissed(tracks: readonly NamedTrack[]): void {
    missedBox.hidden = tracks.length === 0;
    missedBox.open = false;
    missedTitle.textContent = FILE_TEXTS.missed(tracks.length);
    missedList.replaceChildren(...tracks.map(({ title, artist }) => h('li', {}, `${title} – ${artist}`)));
  }

  function clearProblems(): void {
    showMissed([]);
    fileProblem.textContent = '';
    unmatched = null;
    retry.hidden = true;
    problem.textContent = '';
    againProblem.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  function render(): void {
    const stored = options.link();
    renderFile(stored?.platform === 'file' ? stored : null);
    const current = stored?.platform === 'file' ? null : stored;
    state.textContent = current ? T.on : stored?.services?.includes('listenbrainz') ? T.fileOn : T.off;
    form.hidden = current !== null;
    status.hidden = current === null;
    if (current) {
      userName.textContent = current.user;
      result.textContent = resultMessage(current);
      when.hidden = current.importedAt === null;
      when.textContent = current.importedAt === null ? '' : T.when(current.importedAt);
      confirmText.textContent = T.confirm(current.listens.length);
    }
    confirm.hidden = true;
    progress.hidden = importing === null || !busyWith(section);
  }
  const busyWith = (where: HTMLElement) => importing !== null && busyIn === where;

  function renderFile(link: Link | null): void {
    for (const [id, { state: mine }] of fileTiles) mine.textContent = link?.services?.includes(id) ? T.fileOn : T.file;
    const { name, page, url, steps: lines, wait } = GUIDES[service];
    // A file whose kind is not known any more (stored by a later version) shows up in every section.
    const here = link && (!link.services?.length || link.services.includes(service)) ? link : null;
    fileTitle.textContent = FILE_TEXTS.title(name);
    guide.hidden = here !== null;
    // Left alone while the service stays: the focus may be on its link.
    if (steps.dataset.service !== service) steps.replaceChildren(...lines.map((line) => {
      const [before, after] = line.split('...');
      return after === undefined ? h('li', {}, line) : h('li', {}, before,
        h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, page, h('span', { class: 'sr-only' }, FILE_TEXTS.newTab)), after);
    }));
    steps.dataset.service = service;
    waitNote.textContent = wait;
    waitNote.hidden = wait === '';
    fileResult.hidden = fileWhen.hidden = fileDisconnect.hidden = here === null;
    choose.textContent = here ? FILE_TEXTS.other : FILE_TEXTS.choose;
    choose.className = here ? 'secondary' : 'primary';
    if (here) {
      fileResult.textContent = [resultMessage(here), failedFiles ? FILE_TEXTS.failed(failedFiles) : ''].filter(Boolean).join(' ');
      fileWhen.textContent = T.when(here.importedAt!);
      fileConfirmText.textContent = FILE_TEXTS.confirm(here.listens.length);
    }
    fileConfirm.hidden = true;
    fileProgress.hidden = !busyWith(fileSection);
  }

  /** Only one section is open at a time. */
  function toggleSection(open: boolean): void {
    if (open) toggleFile(false);
    section.hidden = !open;
    tile.setAttribute('aria-expanded', String(open));
  }

  function toggleFile(open: boolean): void {
    if (open) toggleSection(false);
    fileSection.hidden = !open;
    for (const [id, { button }] of fileTiles) button.setAttribute('aria-expanded', String(open && id === service));
  }

  function pressFileTile(id: FileService): void {
    // What runs keeps its section: its progress and 취소 stay in sight.
    if (importing) { showRunning(); return; }
    if (!fileSection.hidden && service === id) { toggleFile(false); return; }
    service = id;
    failedFiles = 0;
    clearProblems();
    render();
    toggleFile(true);
    // The heading, so that Tab goes on with the link to the service and then 파일 고르기.
    fileTitle.focus({ preventScroll: true });
    fileSection.scrollIntoView?.({ block: 'nearest' });
  }

  /** Goes on at once when nothing would be lost. Until the answer the import counts as running. */
  function askReplace(where: HTMLElement, to: string, go: () => void): void {
    if (!options.link()) { go(); return; }
    agreed = go;
    replacing = to;
    if (longTimer !== null) clearTimeout(longTimer);
    progress.hidden = fileProgress.hidden = true;
    replaceText.textContent = FILE_TEXTS.replace(options.link(), to);
    if (where === fileSection) fileActions.after(replace);
    else where.append(replace);
    replace.hidden = false;
    if (isOpen()) showRunning();
    else options.ask(replaceText.textContent);
  }
  function dismissReplace(): void {
    replace.hidden = true;
    agreed = null;
    options.settled();
  }

  /** To the question or the 취소 of the import that runs. */
  function showRunning(): void {
    const button = agreed ? replaceNo : busyIn === fileSection ? fileCancel : cancel;
    button.focus({ preventScroll: true });
    button.parentElement!.scrollIntoView?.({ block: 'nearest' });
  }

  /** The end of an import: said here, or by the app when the window is closed. */
  function tell(where: HTMLElement, text: string, focus: HTMLElement): void {
    if (isOpen()) {
      say(text);
      focus.focus({ preventScroll: true });
      return;
    }
    unseen = where;
    options.notify(text, false);
  }

  function setBusy(busy: boolean): void {
    importButton.disabled = busy;
    again.disabled = busy;
    disconnect.disabled = busy;
    confirmNo.disabled = busy;
    confirmYes.disabled = busy;
    input.readOnly = busy;
    for (const button of [choose, retry, fileDisconnect, fileConfirmNo, fileConfirmYes]) button.disabled = busy;
  }

  function endImport(): void {
    if (longTimer !== null) clearTimeout(longTimer);
    longTimer = null;
    importing = null;
    setBusy(false);
    progress.hidden = true;
    fileProgress.hidden = true;
    dismissReplace();
  }

  const focusMain = () => (!fileSection.hidden ? choose : options.link() && options.link()!.platform !== 'file' ? again : input).focus();

  function begin(where: HTMLElement): AbortController {
    unseen = null;
    busyIn = where;
    setBusy(true);
    return new AbortController();
  }

  /** The file is read here; only the names of its latest songs go on to the server. */
  async function startFiles(files: readonly Blob[]): Promise<void> {
    if (importing || !files.length) return;
    clearProblems();
    const mine = (importing = begin(fileSection));
    fileProgress.hidden = false;
    fileProgressText.textContent = FILE_TEXTS.reading;
    fileBar.value = 0;
    say(FILE_TEXTS.reading);
    fileCancel.focus();
    fileProgress.scrollIntoView?.({ block: 'nearest' });
    try {
      const read = await readHistory(files, { signal: mine.signal, onProgress: (share) => { if (importing === mine) fileBar.value = share; } });
      if (importing === mine) askReplace(fileSection, servicesOf(read.services), () => void findSongs(read, mine));
    } catch (error) {
      if (importing !== mine || isAbort(error)) return;
      failFile(error instanceof HistoryFileError ? error.message : toApiError(error).message);
    }
  }

  async function findSongs(read: HistoryRead, mine: AbortController): Promise<void> {
    fileProgress.hidden = false;
    fileProgressText.textContent = FILE_TEXTS.finding;
    // Without a value the bar only says that something goes on.
    fileBar.removeAttribute('value');
    say(FILE_TEXTS.finding);
    longTimer = setTimeout(() => { fileProgressText.textContent = FILE_TEXTS.findingLong; }, 8000);
    let next: ReturnType<typeof fileLinkFrom>;
    let response: MatchResponse;
    try {
      response = await options.matchTracks!({ tracks: read.tracks }, mine.signal);
      if (importing !== mine) return;
      next = fileLinkFrom(read, response, Date.now());
    } catch (error) {
      if (importing !== mine || mine.signal.aborted || isAbort(error)) return;
      failFile(toApiError(error).message, read);
      return;
    }
    const { link, missed } = next;
    if (!link.listens.length) {
      if (response.degraded) failFile(FILE_TEXTS.noneNow, read);
      else {
        failFile(FILE_TEXTS.none(missed.length));
        showMissed(missed);
      }
      return;
    }
    endImport();
    failedFiles = read.failed;
    if (!read.services.includes(service)) service = read.services[0] ?? service;
    // Only the names of the songs that are kept.
    const kept = new Set(link.listens.map((listen) => listen.id));
    options.onImported(link, response.songs.filter((song) => kept.has(song.id)));
    render();
    showMissed(missed);
    toggleFile(true);
    tell(fileSection, fileResult.textContent!, choose);
  }

  function failFile(message: string, read: HistoryRead | null = null): void {
    endImport();
    render();
    const text = withKept(message);
    fileProblem.textContent = text;
    unmatched = read;
    retry.hidden = read === null;
    if (isOpen()) (read ? retry : choose).focus();
    else tell(fileSection, text, choose);
  }

  function takeFiles(files: readonly File[]): void {
    if (!files.length || importing) return;
    void startFiles(files);
  }

  async function start(name: string, from: 'form' | 'status'): Promise<void> {
    if (!options.importListens || importing) return;
    clearProblems();
    const mine = (importing = begin(section));
    progress.hidden = false;
    progressText.textContent = T.working;
    longTimer = setTimeout(() => { progressText.textContent = T.workingLong; }, 8000);
    cancel.focus();
    try {
      const response = await options.importListens({ platform: 'listenbrainz', user: name }, mine.signal);
      if (importing !== mine) return;
      const next = linkFrom(name, response, Date.now());
      const current = options.link();
      const finish = () => {
        endImport();
        options.onImported(next, response.songs);
        render();
        tell(section, resultMessage(next), again);
      };
      if (current?.platform !== 'file') finish();
      else if (next.listens.length) askReplace(section, lb.name, finish);
      else failName(resultMessage(next), from);
    } catch (error) {
      if (importing !== mine || mine.signal.aborted || isAbort(error)) return;
      failName(toApiError(error).message, from);
    }
  }

  function failName(message: string, from: 'form' | 'status'): void {
    endImport();
    render();
    const text = withKept(message);
    showProblem(from === 'form' ? problem : againProblem, text);
    const target = from === 'form' ? input : again;
    if (isOpen()) target.focus();
    else tell(section, text, target);
  }

  function cancelImport(announce: boolean): void {
    if (!importing) return;
    importing.abort();
    endImport();
    render();
    if (announce) {
      say(withKept(T.cancelled));
      focusMain();
    }
  }

  function submit(): void {
    const text = userProblem(input.value);
    if (text) {
      showProblem(problem, text);
      input.focus();
      return;
    }
    void start(cleanUser(input.value)!, 'form');
  }

  const close = (refocus = true) => {
    if (!isOpen()) return;
    if (!importing) {
      clearProblems();
      failedFiles = 0;
    }
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
    if (refocus) options.returnTo()?.focus();
    if (agreed) options.ask(replaceText.textContent!);
    else if (importing) options.notify(T.behind, true);
  };

  // --- events
  done.addEventListener('click', () => close());
  tile.addEventListener('click', () => {
    if (busyWith(fileSection)) { showRunning(); return; }
    if (section.hidden) {
      render();
      toggleSection(true);
      focusMain();
    } else toggleSection(false);
  });
  importButton.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  });
  input.addEventListener('input', clearProblems);
  again.addEventListener('click', () => {
    clearProblems();
    const current = options.link();
    if (current) void start(current.user, 'status');
  });
  cancel.addEventListener('click', () => cancelImport(true));
  disconnect.addEventListener('click', () => {
    confirm.hidden = false;
    confirmNo.focus();
  });
  confirmNo.addEventListener('click', () => {
    confirm.hidden = true;
    disconnect.focus();
  });
  confirmYes.addEventListener('click', () => {
    options.onDisconnect();
    input.value = '';
    clearProblems();
    render();
    say(T.disconnected);
    tile.focus();
  });
  choose.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    const files = [...picker.files ?? []];
    // Forgotten at once: the same file can be chosen again, and the page does not hold on to its name.
    picker.value = '';
    takeFiles(files);
  });
  retry.addEventListener('click', () => {
    const read = unmatched;
    if (!read || importing) return;
    clearProblems();
    const mine = (importing = begin(fileSection));
    void findSongs(read, mine);
    fileCancel.focus();
  });
  fileCancel.addEventListener('click', () => cancelImport(true));
  fileDisconnect.addEventListener('click', () => {
    fileConfirm.hidden = false;
    fileConfirmNo.focus();
  });
  fileConfirmNo.addEventListener('click', () => {
    fileConfirm.hidden = true;
    fileDisconnect.focus();
  });
  fileConfirmYes.addEventListener('click', () => {
    options.onDisconnect();
    failedFiles = 0;
    clearProblems();
    render();
    say(FILE_TEXTS.disconnected);
    choose.focus();
  });
  replaceNo.addEventListener('click', () => {
    cancelImport(false);
    say(T.kept);
    focusMain();
  });
  replaceYes.addEventListener('click', () => {
    const go = agreed;
    dismissReplace();
    go?.();
  });
  // Files may also be dropped anywhere on the window; a browser would otherwise open them in place of the app.
  for (const type of ['dragover', 'drop'] as const) el.addEventListener(type, (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    el.classList.toggle('connect-dropping', type === 'dragover' && withFiles && !importing);
    if (type === 'dragover' || !withFiles || importing) return;
    if (fileSection.hidden) {
      render();
      toggleFile(true);
    }
    takeFiles([...e.dataTransfer.files]);
  });
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove('connect-dropping');
  });
  // A press on a grey tile keeps the focus where it is instead of moving it to the dialog.
  list.addEventListener('mousedown', (e) => {
    if (!(e.target as Element).closest('button')) e.preventDefault();
  });
  el.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      // The focus goes round the buttons and the field that can be used: not the hidden ones, not the disabled ones.
      e.preventDefault();
      const controls = [...el.querySelectorAll<HTMLElement>('button, input, a[href], summary')]
        .filter((c) => !(c as HTMLButtonElement).disabled && !c.closest('[hidden]'));
      if (!controls.length) return;
      const here = document.activeElement!;
      const at = controls.indexOf(here as HTMLElement);
      // From a heading: to what stands after it, or before it.
      const after = controls.findIndex((c) => here.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
      const next = at < 0 && el.contains(here) && here !== el && after >= 0 ? (e.shiftKey ? Math.max(0, after - 1) : after) : e.shiftKey ? (at <= 0 ? controls.length - 1 : at - 1) : (at < 0 || at === controls.length - 1 ? 0 : at + 1);
      controls[next]!.focus();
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
    close,
    /** The profile was deleted: nothing goes on and nothing is left. */
    reset(): void {
      cancelImport(false);
      close(false);
      clearProblems();
      failedFiles = 0;
      unseen = null;
      input.value = '';
    },
    open(): void {
      if (isOpen()) return;
      const current = options.link();
      const file = withFiles && current?.platform === 'file';
      // What runs, or what ended while the window was closed, is what the person comes for.
      const where = (importing ? busyIn : unseen) ?? (file ? fileSection : supported && current !== null ? section : null);
      const news = unseen;
      unseen = null;
      if (file && !importing && !news) service = current.services?.[0] ?? service;
      render();
      toggleFile(where === fileSection);
      toggleSection(where === section);
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      if (importing) {
        options.settled();
        showRunning();
      } else if (news) (news === section ? lbTitle : fileTitle).focus();
      else (supported ? tile : done).focus();
    },
    /** Shows the stored link again when the dialog is open and no import runs (after 기록 지우기, another tab, ...). */
    refresh(): void {
      if (agreed) replaceText.textContent = FILE_TEXTS.replace(options.link(), replacing);
      if (!isOpen() || importing) return;
      render();
    },
  };
}
