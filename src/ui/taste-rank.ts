/**
 * '내 음악 취향' below the cards of '최종 선택': the genres of my taste ranked by share (core/shares.ts).
 * The calculation is in core; this only shows it. Percentages come from percents(), so the rows sum to 100.
 */
import './taste-rank.css';
import { GENRES } from '../core/genres';
import type { GenreShare } from '../core/shares';
import { h } from './dom';
import { percents } from './text';

export const TASTE_RANK_TEXTS = {
  title: '내 음악 취향',
  note: '가입할 때 고른 장르와 들은 노래를 합친 비율이에요.',
  rest: '그 밖',
  rank: (n: number) => `${n}위`,
};

/** At most this many rows; with more genres the last row sums up the rest. */
export const MAX_ROWS = 8;

export interface TasteRow { rank: number | null; label: string; share: number; percent: string }

const labelOf = (id: string) => GENRES.find((g) => g.id === id)?.label ?? id;

/** The rows to show: the genres in order, the tail summed into '그 밖' (rank null) when there are more than MAX_ROWS. */
export function tasteRows(shares: readonly GenreShare[]): TasteRow[] {
  const listed = shares.length > MAX_ROWS ? shares.slice(0, MAX_ROWS - 1) : [...shares];
  const rows: Omit<TasteRow, 'percent'>[] = listed.map((g, i) => ({ rank: i + 1, label: labelOf(g.genre), share: g.share }));
  if (shares.length > MAX_ROWS) {
    rows.push({ rank: null, label: TASTE_RANK_TEXTS.rest, share: shares.slice(MAX_ROWS - 1).reduce((s, g) => s + g.share, 0) });
  }
  const shown = percents(rows.map((r) => r.share));
  return rows.map((r, i) => ({ ...r, percent: shown[i]! }));
}

/** '42%' -> '42퍼센트', '1% 미만' -> '1퍼센트 미만'. */
const spoken = (percent: string) => percent.replace('%', '퍼센트');

export function createTasteRank() {
  const list = h('ol', { class: 'tr-list', 'aria-labelledby': 'taste-rank-title' });
  const el = h('section', { class: 'taste-rank', 'aria-labelledby': 'taste-rank-title', hidden: true },
    h('h3', { id: 'taste-rank-title', class: 'tr-title' }, TASTE_RANK_TEXTS.title),
    list,
    h('p', { class: 'tr-note' }, TASTE_RANK_TEXTS.note));
  let signature = '';

  return {
    el,
    /** Shares in order (genreShares). Empty hides the section. */
    update(shares: readonly GenreShare[]): void {
      const rows = tasteRows(shares);
      const sig = JSON.stringify(rows);
      if (sig === signature) return;
      signature = sig;
      el.hidden = rows.length === 0;
      list.replaceChildren(...rows.map((row) => {
        const rank = row.rank === null ? '' : TASTE_RANK_TEXTS.rank(row.rank);
        const fill = h('span', { class: 'tr-fill' });
        fill.style.width = `${Math.max(0, Math.min(100, row.share * 100)).toFixed(2)}%`;
        return h('li', { class: row.rank === 1 ? 'tr-row tr-first' : row.rank === null ? 'tr-row tr-rest' : 'tr-row' },
          h('span', { class: 'sr-only' }, [rank, row.label, spoken(row.percent)].filter(Boolean).join(' ')),
          h('span', { class: 'tr-line', 'aria-hidden': 'true' },
            h('span', { class: 'tr-rank' }, rank),
            h('span', { class: 'tr-name' }, row.label),
            h('span', { class: 'tr-pct' }, row.percent)),
          h('span', { class: 'tr-bar', 'aria-hidden': 'true' }, fill));
      }));
    },
  };
}
