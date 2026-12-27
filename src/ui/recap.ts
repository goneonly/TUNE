/** '리캡': Top 10 of the listens per kind, in a dialog opened from the profile menu. The counting is in core/recap.ts. */
import './recap.css';
import { RECAP_PERIODS, type RecapPeriod } from '../api/types';
import { RECAP_KINDS, type Recap, type RecapKind } from '../core/recap';
import { h } from './dom';
import type { PlatformRecapSource, PlatformView } from './platform-recap';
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
  count: (n: number) => `${n.toLocaleString('ko-KR')}번`,
  notes: {
    artists: '함께 부른 가수도 한 번씩 셌어요.',
    songs: '',
    genres: '한 노래가 여러 장르에 걸치면 나눠서 셌어요. 장르를 모르는 노래는 뺐어요. 이름 아래는 그 안에서 많이 들은 세부 장르예요.',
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

const many = (n: number) => n.toLocaleString('ko-KR');
/** Nothing to say when (nearly) all of it is known. */
const part = (what: string, share: number) => (share > 0.995 ? '' : ` ${what} 아는 것은 들은 기록의 ${percents([share, 1 - share])[0]}예요. 나머지는 뺐어요.`);
/** While a platform is connected, the recap is only about what that platform reports. */
export const PLATFORM_RECAP_TEXTS = {
  periods: { month: '이번 달', year: '올해', all: '전체' } as Record<RecapPeriod, string>,
  group: '기간',
  lead: (name: string, period: string, listens: number) => `${name}에 기록된 들은 기록(${period}) ${many(listens)}번을 셌어요. 이 앱에서 누른 노래는 넣지 않았어요.`,
  none: (name: string, period: string) => `${name}에 기록된 들은 기록(${period})이 없어요. 다른 기간을 골라 보세요.`,
  waiting: (name: string) => `${name}에 기록된 들은 기록으로 만들어요. 이 앱에서 누른 노래는 넣지 않아요.`,
  steps: {
    stats: (name: string) => `${name}에서 통계를 받고 있어요.`,
    listens: (name: string, counted: number) => `${name}의 들은 기록을 세고 있어요.${counted ? ` 지금까지 ${many(counted)}번.` : ''}`,
    songs: () => '노래의 장르와 발매 연도를 찾고 있어요.',
  },
  /** Where the numbers come from, and what is missing. */
  source: (name: string, { source, songs, capped, updatedAt, recap }: NonNullable<PlatformView['shown']>['recap']) => (source === 'stats'
    ? `${name}가 ${date(updatedAt!)}에 계산한 통계예요.${capped ? ` 가장 많이 들은 ${many(songs)}곡까지만 셌어요.` : ''}`
    : `${name}의 들은 기록을 하나씩 셌어요.${capped ? ` 최근 ${many(recap.counted)}번까지만 셌어요.` : ''}`),
  received: (at: number) => `받은 때: ${new Date(at).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}`,
  degraded: '일부 노래의 장르와 연도는 지금 확인하지 못했어요.',
  /** Under the genres and the eras: how much of the listens they stand for. */
  genreShare: (share: number) => `한 노래가 여러 장르에 걸치면 나눠서 셌어요.${part('장르를', share)}`,
  eraShare: (share: number) => `발매 연도로 나눴어요.${part('연도를', share)}`,
  again: '새로 받기',
  retry: '다시 시도',
};
const date = (at: number) => new Date(at).toLocaleDateString('ko-KR', { dateStyle: 'long' });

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
  /** The recap of the connected platform; while it has a view, `read` is not used. */
  platform?: PlatformRecapSource;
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
  const T = PLATFORM_RECAP_TEXTS;
  const periods = RECAP_PERIODS.map((p) => h('button', { type: 'button', 'aria-pressed': 'false', 'data-period': p }, T.periods[p]));
  const periodSwitch = h('div', { class: 'rc-switch rc-periods', role: 'group', 'aria-label': T.group, hidden: true }, ...periods);
  const state = h('p', { class: 'rc-state', role: 'status', hidden: true });
  /** Right beside the reason, so that it is seen with it. */
  const retry = h('button', { type: 'button', class: 'primary rc-retry', hidden: true }, T.retry);
  const status = h('div', { class: 'rc-status', hidden: true }, state, retry);
  const source = h('p', { class: 'rc-source' });
  const again = h('button', { type: 'button', class: 'secondary rc-again', hidden: true }, T.again);
  const el = h('dialog', { class: 'dialog recap', 'aria-labelledby': 'recap-title', 'aria-describedby': 'recap-lead' },
    h('h2', { id: 'recap-title' }, RECAP_TEXTS.title),
    lead, periodSwitch, status,
    h('div', { class: 'rc-switch', role: 'group', 'aria-label': RECAP_TEXTS.group }, ...buttons),
    h('section', { class: 'rc-section', 'aria-labelledby': 'recap-list-title' }, heading, list, empty, note),
    source,
    // It stays at the lower edge while the list above it scrolls.
    h('div', { class: 'dialog-buttons rc-buttons' }, again, done));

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

  /** The list of the chosen kind, or `nothing` when it has no rows. */
  function drawList(recap: Recap | null, nothing: string, notes: string): void {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    heading.textContent = RECAP_TEXTS.heading(RECAP_TEXTS.kinds[kind]);
    const rows = recap ? recapRows(recap, kind) : [];
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0 || nothing === '';
    empty.textContent = nothing;
    list.replaceChildren(...rows.map(row));
    note.textContent = notes;
    note.hidden = rows.length === 0 || notes === '';
  }

  function draw(): void {
    const view = options.platform?.view() ?? null;
    periodSwitch.hidden = view === null;
    if (view) return drawPlatform(view);
    status.hidden = source.hidden = again.hidden = true;
    const recap = options.read();
    lead.textContent = recap.total === 0 ? RECAP_TEXTS.empty
      : recap.counted === 0 ? RECAP_TEXTS.noInfo
        : recap.counted < recap.total ? RECAP_TEXTS.partial(recap.counted, recap.total)
          : RECAP_TEXTS.lead(recap.counted);
    drawList(recap, recap.total === 0 ? RECAP_TEXTS.empty : RECAP_TEXTS.none[kind], RECAP_TEXTS.notes[kind]);
  }

  /** What the platform reported. While a newer answer is on its way the one there is stays. */
  function drawPlatform({ name, period, shown, progress, error }: PlatformView): void {
    const label = T.periods[period];
    periods.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === period)));
    const data = shown?.recap ?? null;
    const count = data?.recap.counted ?? 0;
    lead.textContent = !data ? T.waiting(name) : count === 0 ? T.none(name, label) : T.lead(name, label, count);
    const text = progress ? T.steps[progress.step](name, progress.counted) : error ?? '';
    // Set only when it changes, or a screen reader says it again with every redraw.
    if (state.textContent !== text) state.textContent = text;
    status.hidden = state.hidden = text === '';
    status.classList.toggle('rc-failed', error !== null && progress === null);
    retry.hidden = progress !== null || error === null;
    state.classList.toggle('rc-busy', progress !== null);
    const notes = data && kind === 'genres' ? T.genreShare(data.genreShare) : data && kind === 'eras' ? T.eraShare(data.eraShare) : RECAP_TEXTS.notes[kind];
    drawList(data?.recap ?? null, data && count > 0 ? RECAP_TEXTS.none[kind] : '', notes);
    source.textContent = shown ? [T.source(name, shown.recap), shown.recap.degraded ? T.degraded : '', T.received(shown.at)].filter(Boolean).join(' ') : '';
    source.hidden = !shown;
    again.hidden = progress !== null || error !== null;
  }

  function close(refocus = true): void {
    if (!isOpen()) return;
    options.platform?.stop();
    if (typeof el.close === 'function') el.close();
    else el.removeAttribute('open');
    if (refocus) options.returnTo()?.focus();
  }

  buttons.forEach((b) => b.addEventListener('click', () => {
    kind = b.dataset.kind as RecapKind;
    draw();
  }));
  periods.forEach((b) => b.addEventListener('click', () => options.platform?.open(b.dataset.period as RecapPeriod)));
  for (const button of [again, retry]) button.addEventListener('click', () => {
    // The button goes away while the platform is asked: the focus stays in the window, on the period.
    periods.find((b) => b.getAttribute('aria-pressed') === 'true')?.focus();
    options.platform?.load();
  });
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
      if (options.platform?.view()) options.platform.open();
    },
    /** `refocus` false when the page behind goes away (the profile was deleted). */
    close,
    /** Reads and redraws when open; does nothing when closed. */
    refresh(): void {
      if (isOpen()) draw();
    },
  };
}
