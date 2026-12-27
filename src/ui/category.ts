/** '추천 카테고리': the row above '추천 5곡' in the panel that decides whose five songs are shown: 종합, or one of the three most listened genres. */
import './category.css';
import type { GenreId } from '../core/types';
import { h } from './dom';
import { genreLabel } from './profile';

export const CATEGORY_TEXTS = {
  group: '추천 카테고리',
  all: '종합',
  /** What a screen reader hears after a choice; the five songs follow. */
  shown: (label: string | null) => `${label ?? '종합'} 추천을 보여줘요.`,
  /** The message above the graph while more songs of a genre are looked for. */
  looking: (label: string) => `${label} 노래를 더 찾고 있어요`,
  failed: (label: string) => `${label} 노래를 더 불러오지 못했어요. 지금 있는 노래로 추천했어요.`,
};

/** `onChoose` gets null for 종합. */
export function createCategoryBar(onChoose: (genre: GenreId | null) => void) {
  const el = h('div', { class: 'categories', role: 'group', 'aria-label': CATEGORY_TEXTS.group });
  /** One button per genre, made once: the focus stays on a genre when the order changes. */
  const buttons = new Map<GenreId | null, HTMLButtonElement>();
  const buttonOf = (genre: GenreId | null) => {
    let button = buttons.get(genre);
    if (!button) {
      button = h('button', { type: 'button', class: 'category', 'data-genre': genre ?? 'all' }, genre === null ? CATEGORY_TEXTS.all : genreLabel(genre));
      button.addEventListener('click', () => onChoose(genre));
      buttons.set(genre, button);
    }
    return button;
  };
  /** Brings a button to the middle of the row, as far as it scrolls. Only the row moves, never the page. */
  const center = (button: HTMLElement) => { el.scrollLeft = button.offsetLeft - (el.clientWidth - button.offsetWidth) / 2; };
  // Browsers leave a button that is partly in view where it is, with its focus ring cut. Not for a press: the button would slip away under the pointer.
  el.addEventListener('focusin', (e) => {
    if (e.target instanceof HTMLElement && e.target !== el && e.target.matches(':focus-visible')) center(e.target);
  });
  let drawn = '';
  /** The order and the choice that reveal() last brought into view. */
  let revealed = '';

  return {
    el,
    /** genres: the bar after 종합, most listened first. chosen: null for 종합. */
    update(genres: readonly GenreId[], chosen: GenreId | null): void {
      const items: (GenreId | null)[] = [null, ...genres];
      const order = items.join();
      if (order !== drawn) {
        const focused = document.activeElement;
        el.replaceChildren(...items.map(buttonOf));
        // Moving a button drops its focus; one that left the bar gives it to the chosen one.
        if (focused instanceof HTMLElement && focused.classList.contains('category')) (el.contains(focused) ? focused : buttonOf(chosen)).focus();
        drawn = order;
      }
      for (const genre of items) buttonOf(genre).setAttribute('aria-pressed', String(genre === chosen));
    },
    /** 취향 되감기 (rewind.ts): the choice rests, and says so. */
    lock(on: boolean): void {
      for (const button of buttons.values()) {
        if (on) button.setAttribute('aria-disabled', 'true');
        else button.removeAttribute('aria-disabled');
      }
    },
    /**
     * When the names do not fit, the row scrolls sideways: a new choice or order brings the chosen button to the middle, so its neighbours show too.
     * While the row is hidden nothing can be measured; it is done when it shows again.
     */
    reveal(chosen: GenreId | null): void {
      if (!el.clientWidth) {
        revealed = '';
        return;
      }
      const now = `${drawn}|${chosen}`;
      if (now === revealed) return;
      revealed = now;
      center(buttonOf(chosen));
    },
  };
}
