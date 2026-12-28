/**
 * '음악 플랫폼 연동' (docs/impl/D-platform-connect.md). Only ListenBrainz works: its public listens are imported
 * with a user name, no key. The other platforms are plain grey list items with the reason they are not available yet.
 * Nothing is sent before 들은 기록 가져오기 is pressed.
 */
import './connect.css';
import { isAbort, toApiError } from '../api/client';
import type { ImportRequest, ImportResponse, SongBrief } from '../api/types';
import { h } from './dom';
import { cleanUser, linkFrom, userProblem, type Link } from './listens';

export interface Platform {
  id: 'listenbrainz' | 'apple-music' | 'spotify' | 'youtube-music' | 'melon' | 'genie' | 'flo' | 'bugs' | 'deezer' | 'lastfm';
  name: string;
  /** One or two letters on a plain circle. No logos or brand colours. */
  mark: string;
  /** Why it cannot be connected yet; empty for ListenBrainz. */
  why: string;
}

export const PLATFORMS: readonly Platform[] = [
  { id: 'listenbrainz', name: 'ListenBrainz', mark: 'LB', why: '' },
  { id: 'apple-music', name: 'Apple Music', mark: 'A', why: '유료 개발자 계정 필요' },
  { id: 'spotify', name: 'Spotify', mark: 'S', why: 'Premium·앱 심사 필요' },
  { id: 'youtube-music', name: 'YouTube Music', mark: 'Y', why: '공식 API 없음' },
  { id: 'melon', name: '멜론', mark: '멜', why: '공개 API 없음' },
  { id: 'genie', name: '지니', mark: '지', why: '공개 API 없음' },
  { id: 'flo', name: 'FLO', mark: 'F', why: '공개 API 없음' },
  { id: 'bugs', name: '벅스', mark: '벅', why: '공개 API 없음' },
  { id: 'deezer', name: 'Deezer', mark: 'D', why: 'API 이용 막힘' },
  { id: 'lastfm', name: 'Last.fm', mark: 'L', why: '유료 Pro 계정 필요' },
];

export const CONNECT_TEXTS = {
  title: '음악 플랫폼 연동',
  note: '다른 서비스에서 들은 기록을 가져와 추천에 반영해요. 지금은 ListenBrainz만 연결할 수 있어요.',
  listLabel: '연동할 플랫폼',
  soon: '준비 중',
  unsupported: '이 서버에서는 쓸 수 없어요',
  off: '연결 안 됨',
  on: '연결됨',
  about: 'ListenBrainz에 공개된 최근 들은 기록 300번에서 노래를 찾아, 최근 것부터 최대 100번을 가져와요. 사용자 이름은 ListenBrainz에만 전달되고, 가져온 기록은 이 브라우저에만 저장돼요. ListenBrainz에는 아무것도 올리지 않아요. 연결한 동안 리캡은 ListenBrainz에 기록된 것으로 만들어요.',
  label: 'ListenBrainz 사용자 이름',
  import: '들은 기록 가져오기',
  working: 'ListenBrainz에서 들은 기록을 받고 노래를 찾고 있어요.',
  workingLong: '조금 더 걸리고 있어요. 30초 안에 끝나요.',
  progress: '가져오는 중',
  cancel: '취소',
  cancelled: '가져오기를 취소했어요.',
  userLabel: '연결한 사용자: ',
  when: (ms: number) => `마지막으로 가져온 때: ${new Date(ms).toLocaleString('ko-KR', { dateStyle: 'long', timeStyle: 'short' })}`,
  again: '다시 가져오기',
  disconnect: '연동 해제',
  confirm: (n: number) => `연동을 해제하면 사용자 이름, 가져온 기록 ${n}번, 받아 둔 리캡이 지워져요. 직접 들은 기록은 그대로예요.`,
  confirmNo: '취소',
  confirmYes: '해제',
  disconnected: 'ListenBrainz 연동을 해제했어요. 가져온 기록을 지웠어요.',
  close: '닫기',
};

/** What the last import found, in a sentence (4.6 of the spec). */
export function resultMessage(link: Link): string {
  if (link.importedAt === null) return '가져온 기록이 없어요.';
  const { found, missed, scanned, degraded } = link;
  const base = scanned === 0 ? '가져올 들은 기록이 없어요.'
    : found === 0 ? `가져온 노래가 없어요. ${missed}곡은 찾지 못했어요.`
    : missed === 0 ? `${found}곡 가져왔어요.`
    : `${found}곡 가져왔어요, ${missed}곡은 찾지 못했어요.`;
  return degraded ? `${base} 일부는 지금 확인하지 못했어요. 나중에 다시 가져오면 더 찾을 수 있어요.` : base;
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
  link: () => Link | null;
  onImported: (link: Link, songs: SongBrief[]) => void;
  onDisconnect: () => void;
}

/** Escape, 닫기 and a press on the backdrop close it (and cancel an import that runs); the focus goes back to `returnTo`. */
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
    h('progress', { 'aria-label': T.progress }), progressText, cancel);

  const section = h('section', { id: 'connect-lb', class: 'connect-lb', hidden: true, 'aria-labelledby': 'connect-lb-title' },
    h('h3', { id: 'connect-lb-title' }, lb.name), form, status, progress);

  // --- tiles
  const state = h('span', { class: 'platform-state' }, T.off);
  const tile = h('button', { type: 'button', class: 'platform platform-option', 'aria-expanded': 'false', 'aria-controls': 'connect-lb' },
    h('span', { class: 'platform-mark', 'aria-hidden': 'true' }, lb.mark),
    h('span', { class: 'platform-name' }, lb.name),
    state);
  const tiles = PLATFORMS.map((p) => (p.id === 'listenbrainz'
    ? (supported ? h('li', {}, tile) : soonTile(p, T.unsupported))
    : soonTile(p, p.why)));
  const list = h('ul', { class: 'platforms', 'aria-label': T.listLabel }, ...tiles);

  const live = h('p', { id: 'connect-live', class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const done = h('button', { type: 'button', class: 'secondary' }, T.close);
  const el = h('dialog', { class: 'dialog connect', 'aria-labelledby': 'connect-title', 'aria-describedby': 'connect-text' },
    h('h2', { id: 'connect-title' }, T.title),
    h('p', { id: 'connect-text', class: 'connect-note' }, T.note),
    list, section, live,
    h('div', { class: 'dialog-buttons connect-buttons' }, done));

  // --- state
  let importing: AbortController | null = null;
  let longTimer: ReturnType<typeof setTimeout> | null = null;
  const isOpen = () => el.hasAttribute('open');

  function say(text: string): void {
    live.textContent = live.textContent === text ? `${text}\u00a0` : text;
  }

  function showProblem(target: HTMLElement, text: string): void {
    target.textContent = text;
    if (target === problem) input.setAttribute('aria-invalid', 'true');
  }
  function clearProblems(): void {
    problem.textContent = '';
    againProblem.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  function render(): void {
    const current = options.link();
    state.textContent = current ? T.on : T.off;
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
    progress.hidden = importing === null;
  }

  function toggleSection(open: boolean): void {
    section.hidden = !open;
    tile.setAttribute('aria-expanded', String(open));
  }

  function setBusy(busy: boolean): void {
    importButton.disabled = busy;
    again.disabled = busy;
    disconnect.disabled = busy;
    confirmNo.disabled = busy;
    confirmYes.disabled = busy;
    input.readOnly = busy;
  }

  function endImport(): void {
    if (longTimer !== null) clearTimeout(longTimer);
    longTimer = null;
    importing = null;
    setBusy(false);
    progress.hidden = true;
  }

  const focusMain = () => (options.link() ? again : input).focus();

  async function start(name: string, from: 'form' | 'status'): Promise<void> {
    if (!options.importListens || importing) return;
    const mine = new AbortController();
    importing = mine;
    clearProblems();
    setBusy(true);
    progress.hidden = false;
    progressText.textContent = T.working;
    longTimer = setTimeout(() => { progressText.textContent = T.workingLong; }, 8000);
    cancel.focus();
    try {
      const response = await options.importListens({ platform: 'listenbrainz', user: name }, mine.signal);
      if (importing !== mine) return;
      endImport();
      const next = linkFrom(name, response, Date.now());
      options.onImported(next, response.songs);
      render();
      say(resultMessage(next));
      again.focus();
    } catch (error) {
      if (importing !== mine || mine.signal.aborted || isAbort(error)) return;
      endImport();
      render();
      const message = toApiError(error).message;
      if (from === 'form') {
        showProblem(problem, message);
        input.focus();
      } else {
        againProblem.textContent = message;
        again.focus();
      }
    }
  }

  function cancelImport(announce: boolean): void {
    if (!importing) return;
    importing.abort();
    endImport();
    render();
    if (announce) {
      say(T.cancelled);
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
    if (importing) cancelImport(false);
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
    if (refocus) options.returnTo()?.focus();
  };

  // --- events
  done.addEventListener('click', () => close());
  tile.addEventListener('click', () => {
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
      const controls = [...el.querySelectorAll<HTMLElement>('button, input')]
        .filter((c) => !(c as HTMLButtonElement).disabled && !c.closest('[hidden]'));
      if (!controls.length) return;
      const at = controls.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? controls.length - 1 : at - 1) : (at < 0 || at === controls.length - 1 ? 0 : at + 1);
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
    /** `refocus` false when the page behind goes away (the profile was deleted). Cancels an import that is running. */
    close,
    open(): void {
      if (isOpen()) return;
      render();
      toggleSection(supported && options.link() !== null);
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      (supported ? tile : done).focus();
    },
    /** Shows the stored link again when the dialog is open and no import runs (after 기록 지우기, another tab, ...). */
    refresh(): void {
      if (!isOpen() || importing) return;
      render();
    },
  };
}
