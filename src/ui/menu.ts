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

/** Asks before everything is deleted. Escape and 취소 change nothing. */
export function createDeleteDialog(onDelete: () => void) {
  const cancel = h('button', { type: 'button', class: 'secondary' }, '취소');
  const confirm = h('button', { type: 'button', class: 'primary' }, '삭제');
  const el = h('dialog', { class: 'dialog', 'aria-labelledby': 'delete-title', 'aria-describedby': 'delete-text' },
    h('h2', { id: 'delete-title' }, '프로필을 삭제할까요?'),
    h('p', { id: 'delete-text' }, '이름, 취향, 들은 기록(가져온 기록 포함), 연동한 사용자 이름, 계산 조절 값이 모두 지워지고 되돌릴 수 없어요.'),
    h('div', { class: 'dialog-buttons' }, cancel, confirm));
  const close = () => {
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
  };
  cancel.addEventListener('click', close);
  confirm.addEventListener('click', () => {
    close();
    onDelete();
  });
  return {
    el,
    close,
    open(): void {
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      cancel.focus();
    },
  };
}
