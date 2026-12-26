/** '리캡': Top 10 of the listens per kind, in a dialog opened from the profile menu. The counting is in core/recap.ts. */
import './recap.css';
import { RECAP_KINDS, type Recap, type RecapKind } from '../core/recap';
import { h } from './dom';
import { artistLabel, percents } from './text';

export const RECAP_TEXTS = {
  menu: '리캡 보기',
  title: '리캡',
  lead: (counted: number) => `최근 들은 기록 ${counted}번을 그대로 셌어요. 같은 곡을 연달아 들으면 한 번으로 쳐요.`,
  partial: (counted: number, total: number) => `들은 기록 ${total}번 중 노래 정보가 남아 있는 ${counted}번을 셌어요.`,
  empty: '아직 들은 노래가 없어요. 그래프에서 회색 노래를 누르면 들은 곡으로 기록돼요.',
  noInfo: '들은 노래의 정보를 아직 받지 못했어요. 잠시 뒤에 다시 열어 보세요.',
  kinds: { artists: '가수', songs: '노래', genres: '장르', eras: '시대', albums: '앨범' } as Record<RecapKind, string>,
  group: '리캡 항목',
  heading: (kind: string) => `${kind} Top 10`,
  rank: (n: number) => `${n}위`,
  count: (n: number) => `${n}번`,
  notes: {
    artists: '함께 부른 가수도 한 번씩 셌어요.',
    songs: '',
    genres: '한 노래가 여러 장르에 걸치면 나눠서 셌어요. 장르를 모르는 노래는 뺐어요.',
    eras: '발매 연도로 나눴어요. 연도를 모르는 노래는 뺐어요.',
    albums: '이름이 같아도 가수가 다르면 다른 앨범으로 셌어요.',
  } as Record<RecapKind, string>,
  none: {
    artists: '가수 정보가 있는 노래가 아직 없어요.',
    songs: '들은 노래의 정보를 아직 받지 못했어요. 잠시 뒤에 다시 열어 보세요.',
    genres: '장르를 알 수 있는 노래가 아직 없어요.',
    eras: '발매 연도를 아는 노래가 아직 없어요.',
    albums: '앨범 정보가 있는 노래가 아직 없어요.',
  } as Record<RecapKind, string>,
  close: '닫기',
};

export interface RecapViewRow { rank: number; label: string; sub: string | null; value: string; spoken: string; width: number }

/** The rows of one kind as shown. Pure; tested directly. */
export function recapRows(recap: Recap, kind: RecapKind): RecapViewRow[] {
  const rows = recap[kind];
  const shares = kind === 'genres' || kind === 'eras' ? percents(rows.map((r) => r.share)) : null;
  const top = rows[0]?.count ?? 0;
  return rows.map((r, i) => {
    const label = kind === 'artists' ? artistLabel(r.label) : r.label;
    const sub = r.sub === null ? null : artistLabel(r.sub);
    const value = shares ? shares[i]! : RECAP_TEXTS.count(r.count);
    const spoken = `${RECAP_TEXTS.rank(i + 1)} ${label}${sub ? `, ${sub}` : ''} ${value.replace('%', '퍼센트')}`;
    return { rank: i + 1, label, sub, value, spoken, width: top > 0 ? (r.count / top) * 100 : 0 };
  });
}

export interface RecapViewOptions {
  /** Counts the listens as they are now; called on every open and refresh. */
  read: () => Recap;
  /** Where the focus goes when the dialog closes. */
  returnTo: () => HTMLElement | null;
}

export function createRecapView(options: RecapViewOptions) {
  let kind: RecapKind = 'artists';
  const buttons = RECAP_KINDS.map((k) => h('button', { type: 'button', 'aria-pressed': 'false', 'data-kind': k }, RECAP_TEXTS.kinds[k]));
  const lead = h('p', { id: 'recap-lead', class: 'rc-lead' });
  const heading = h('h3', { id: 'recap-list-title', class: 'rc-heading' });
  const list = h('ol', { class: 'rc-list', 'aria-labelledby': 'recap-list-title' });
  const empty = h('p', { class: 'rc-empty', hidden: true });
  const note = h('p', { class: 'rc-note', hidden: true });
  const done = h('button', { type: 'button', class: 'secondary' }, RECAP_TEXTS.close);
  const el = h('dialog', { class: 'dialog recap', 'aria-labelledby': 'recap-title', 'aria-describedby': 'recap-lead' },
    h('h2', { id: 'recap-title' }, RECAP_TEXTS.title),
    lead,
    h('div', { class: 'rc-switch', role: 'group', 'aria-label': RECAP_TEXTS.group }, ...buttons),
    h('section', { class: 'rc-section', 'aria-labelledby': 'recap-list-title' }, heading, list, empty, note),
    h('div', { class: 'dialog-buttons rc-buttons' }, done));

  const isOpen = () => el.hasAttribute('open');

  function row(r: RecapViewRow): HTMLLIElement {
    const fill = h('span', { class: 'rc-fill' });
    fill.style.width = `${Math.max(0, Math.min(100, r.width)).toFixed(2)}%`;
    return h('li', { class: r.rank === 1 ? 'rc-row rc-first' : 'rc-row' },
      h('span', { class: 'sr-only' }, r.spoken),
      h('span', { class: 'rc-line', 'aria-hidden': 'true' },
        h('span', { class: 'rc-rank' }, RECAP_TEXTS.rank(r.rank)),
        h('span', { class: 'rc-name' }, h('span', { class: 'rc-title' }, r.label), r.sub ? h('span', { class: 'rc-sub' }, r.sub) : null),
        h('span', { class: 'rc-value' }, r.value)),
      h('span', { class: 'rc-bar', 'aria-hidden': 'true' }, fill));
  }

  function draw(): void {
    const recap = options.read();
    lead.textContent = recap.total === 0 ? RECAP_TEXTS.empty
      : recap.counted === 0 ? RECAP_TEXTS.noInfo
        : recap.counted < recap.total ? RECAP_TEXTS.partial(recap.counted, recap.total)
          : RECAP_TEXTS.lead(recap.counted);
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    heading.textContent = RECAP_TEXTS.heading(RECAP_TEXTS.kinds[kind]);
    const rows = recapRows(recap, kind);
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    empty.textContent = recap.total === 0 ? RECAP_TEXTS.empty : RECAP_TEXTS.none[kind];
    list.replaceChildren(...rows.map(row));
    note.textContent = RECAP_TEXTS.notes[kind];
    note.hidden = rows.length === 0 || RECAP_TEXTS.notes[kind] === '';
  }

  function close(refocus = true): void {
    if (!isOpen()) return;
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
    if (refocus) options.returnTo()?.focus();
  }

  buttons.forEach((b) => b.addEventListener('click', () => {
    kind = b.dataset.kind as RecapKind;
    draw();
  }));
  done.addEventListener('click', () => close());
  el.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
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
    get isOpen(): boolean {
      return isOpen();
    },
    open(): void {
      if (isOpen()) return;
      draw();
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
      buttons.find((b) => b.dataset.kind === kind)?.focus();
    },
    /** `refocus` false when the page behind goes away (the profile was deleted). */
    close,
    /** Reads and redraws when open; does nothing when closed. */
    refresh(): void {
      if (isOpen()) draw();
    },
  };
}
