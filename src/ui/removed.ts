/** '뺀 곡 N곡' below the recommendations: the songs that were taken out with ×, and the way back for each (design doc 14). */
import type { KnownSong } from './art';
import { h, setAttrs } from './dom';
import './removed.css';
import { tile } from './tile';

export const REMOVED_TEXTS = {
  title: (count: number) => `뺀 곡 ${count}곡`,
  back: '다시 추천받기',
  backOf: (title: string) => `'${title}' 다시 추천받기`,
};

export function createRemovedSongs({ song, onBack }: { song: (id: string) => KnownSong; onBack: (id: string) => void }) {
  const title = h('summary');
  const list = h('ul');
  const el = h('details', { class: 'fold removed-songs', hidden: true }, title, list);
  let drawn = '';

  list.addEventListener('click', (e) => {
    const id = (e.target as Element).closest<HTMLElement>('.removed-back')?.dataset.id;
    if (id) onBack(id);
  });

  return {
    el,
    /** `removed` is oldest first, as it is saved. `resting`: only to look at (추천 변화 보기); nothing in it changes then. */
    update(removed: readonly string[], resting: boolean): void {
      el.inert = resting;
      if (resting) return;
      const songs = [...removed].reverse().map(song);
      // Drawn again only when something changed: this is called for every step of a slider.
      const next = JSON.stringify(songs.map(({ id, title: name, artist, cover }) => [id, name, artist, cover]));
      if (next === drawn) return;
      drawn = next;
      el.hidden = !songs.length;
      if (!songs.length) el.open = false;
      title.textContent = REMOVED_TEXTS.title(songs.length);
      const had = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.id : undefined;
      list.replaceChildren(...songs.map(({ id, title: name, artist, cover }) => {
        const back = h('button', { type: 'button', class: 'removed-back', 'data-id': id }, REMOVED_TEXTS.back);
        setAttrs(back, { 'aria-label': REMOVED_TEXTS.backOf(name) });
        return h('li', { title: `${name} — ${artist}` }, tile(id, cover),
          h('span', { class: 'names' }, h('span', { class: 'name' }, name), h('span', { class: 'artist' }, artist)), back);
      }));
      // Names that came late, or another tab: the focus stays on its song.
      if (had) this.focus(had);
    },
    /** Where the button of a song stands, 0 for the newest; -1 when it is not there. */
    indexOf: (id: string) => [...list.querySelectorAll<HTMLElement>('.removed-back')].findIndex((b) => b.dataset.id === id),
    /** Moves the focus to the button of a song, or to the one at a place (the last one when there are fewer). False when there is none. */
    focus(at: string | number): boolean {
      const buttons = [...list.querySelectorAll<HTMLElement>('.removed-back')];
      const target = typeof at === 'string' ? buttons.find((b) => b.dataset.id === at) : buttons[Math.min(at, buttons.length - 1)];
      target?.focus({ preventScroll: true });
      return !!target;
    },
  };
}
