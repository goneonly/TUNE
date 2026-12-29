/** The round profile button in the header with its menu, and the question before a profile is deleted. */
import { h, setAttrs } from './dom';
import { letters } from './text';

export interface MenuItem {
  text: string;
  onPick: () => void;
  danger?: boolean;
}

/** The last item: it opens a page inside the popup instead of doing something. */
export interface MenuPage {
  text: string;
  lines: readonly string[];
}

export function createMenu(items: readonly MenuItem[], more: MenuPage) {
  const initial = h('span', { 'aria-hidden': 'true' });
  const toggle = h('button', { type: 'button', class: 'avatar', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'profile-menu' }, initial);
  const name = h('strong');
  const count = h('b');
  const rows = items.map(({ text, danger }) => h('button', { type: 'button', role: 'menuitem', tabindex: -1, 'data-danger': danger }, text));
  const moreRow = h('button', { type: 'button', role: 'menuitem', tabindex: -1, class: 'menu-more', 'aria-haspopup': 'dialog' }, more.text);
  const main = h('div', { class: 'menu-main' },
    h('p', { class: 'menu-head' }, name, h('span', { class: 'count' }, '들은 기록 ', count)),
    h('div', { id: 'profile-menu', role: 'menu', 'aria-label': '프로필' }, ...rows, h('div', { role: 'separator' }), moreRow));
  rows.push(moreRow);
  const back = h('button', { type: 'button', class: 'menu-back', 'aria-label': `${more.text}, 메뉴로 돌아가기` }, more.text);
  const page = h('div', { id: 'profile-more', class: 'menu-page', role: 'dialog', 'aria-label': more.text, hidden: true },
    back, h('ul', {}, ...more.lines.map((line) => h('li', {}, line))));
  const popup = h('div', { class: 'popover menu', hidden: true }, main, page);
  const el = h('div', { class: 'profile' }, toggle, popup);

  /**
   * Shows the menu or the page over it. The hidden menu keeps its room, which gives the popup its size.
   * `focus` comes in between: were the focused button hidden first, the focus would be lost and the popup would close.
   */
  const showPage = (on: boolean, focus?: HTMLElement) => {
    if (on) page.hidden = false;
    else main.style.visibility = '';
    focus?.focus();
    if (on) main.style.visibility = 'hidden';
    else page.hidden = true;
    setAttrs(toggle, { 'aria-controls': on ? 'profile-more' : 'profile-menu' });
  };
  const open = (at = 0) => {
    showPage(false);
    popup.hidden = false;
    setAttrs(toggle, { 'aria-expanded': 'true' });
    rows.at(at)!.focus();
  };
  const close = (refocus: boolean) => {
    popup.hidden = true;
    setAttrs(toggle, { 'aria-expanded': 'false' });
    if (refocus) toggle.focus();
  };

  toggle.addEventListener('click', () => (popup.hidden ? open() : close(true)));
  toggle.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    open(e.key === 'ArrowDown' ? 0 : -1);
  });
  popup.addEventListener('keydown', (e) => {
    if (!page.hidden) {
      // The page is no menu: the arrow keys scroll it.
      if (e.key === 'Escape') close(true);
      return;
    }
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      rows.at(to % rows.length)!.focus();
    } else if (e.key === 'Escape') close(true);
  });
  // Leaving the menu closes it. A press inside keeps the focus where it is.
  popup.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('focusout', (e) => {
    if (!popup.hidden && !el.contains(e.relatedTarget as Node | null)) close(false);
  });
  window.addEventListener('pointerdown', (e) => {
    if (!popup.hidden && !el.contains(e.target as Node)) close(false);
  });
  items.forEach(({ onPick }, i) => rows[i]!.addEventListener('click', () => {
    close(true);
    onPick();
  }));
  moreRow.addEventListener('click', () => showPage(true, back));
  back.addEventListener('click', () => showPage(false, moreRow));

  return {
    el,
    toggle,
    close: () => { if (!popup.hidden) close(false); },
    update(userName: string, listens: number): void {
      initial.textContent = letters(userName)[0] ?? '';
      name.textContent = userName;
      count.textContent = String(listens);
      setAttrs(toggle, { 'aria-label': `${userName}, 프로필 메뉴`, title: '프로필 메뉴' });
    },
  };
}

/** A question before something is deleted. `key` begins the ids of its texts. Escape and 취소 change nothing. */
function createQuestion(key: string, title: string, yes: string, onYes: () => void) {
  const text = h('p', { id: `${key}-text` });
  const cancel = h('button', { type: 'button', class: 'secondary' }, '취소');
  const confirm = h('button', { type: 'button', class: 'primary' }, yes);
  const el = h('dialog', { class: 'dialog', 'aria-labelledby': `${key}-title`, 'aria-describedby': `${key}-text` },
    h('h2', { id: `${key}-title` }, title),
    text,
    h('div', { class: 'dialog-buttons' }, cancel, confirm));
  const close = () => {
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
  };
  cancel.addEventListener('click', close);
  confirm.addEventListener('click', () => {
    close();
    onYes();
  });
  return {
    el,
    close,
    open(what: string): void {
      text.textContent = what;
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      cancel.focus();
    },
  };
}

/** Asks before everything is deleted. */
export function createDeleteDialog(onDelete: () => void) {
  const { el, close, open } = createQuestion('delete', '프로필을 삭제할까요?', '삭제', onDelete);
  return {
    el, close,
    open: () => open('이름, 취향, 들은 기록(가져온 기록 포함), 연동한 사용자 이름, 계산 조절 값이 모두 지워지고 되돌릴 수 없어요.'),
  };
}

/** What 기록 지우기 would take away right now. */
export interface Clearable {
  heard: boolean; imported: boolean; adjusted: boolean;
  /** The imported listens are from a file: nothing stays connected without them. */
  file?: boolean;
}

/** Asks before the listens and the adjustments are cleared. A press beside the window is a 취소 too. */
export function createClearDialog(returnTo: () => HTMLElement, onClear: () => void) {
  const { el, close, open } = createQuestion('clear', '기록을 지울까요?', '기록 지우기', onClear);
  // The browser gives the focus back by itself, but not in every one after a press beside the window.
  el.addEventListener('close', () => returnTo().focus({ preventScroll: true }));
  let outside = false;
  const isOutside = (e: MouseEvent) => {
    const box = el.getBoundingClientRect();
    return e.target === el && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
  };
  // Pressed and let go outside: selecting text out of the window does not close it.
  el.addEventListener('pointerdown', (e) => { outside = isOutside(e); });
  el.addEventListener('click', (e) => { if (outside && isOutside(e)) close(); });
  return {
    el, close,
    open({ heard, imported, adjusted, file }: Clearable): void {
      const parts = [heard && '들은 기록', imported && (file ? '파일에서 가져온 기록' : '연동해서 가져온 기록'), adjusted && '순위 조정과 뺀 곡'].filter(Boolean);
      open(`지워지는 것: ${parts.join(', ')}. 이름, 취향, ${imported && !file ? '플랫폼 연결, ' : ''}계산 조절 값은 그대로 남아요. 지운 뒤 5초 동안 되돌릴 수 있어요.`);
    },
  };
}
