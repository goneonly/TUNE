/** Draws the genre areas (core/groups.ts) behind the graph, the switch below it and the part of the legend. Decoration only. */
import './groups.css';
import { GENRES, type GenreId } from '../core/genres';
import { genreGroups, mainGenres, type GenreGroup } from '../core/groups';
import { ME, type Song } from '../core/types';
import { h, svg } from './dom';
import type { Scene } from './select';
import { areaAt, sameArea } from './area-press';
import { FONT_FAMILY, measureWith } from './text';

/** fill: the area and the swatch. text: the name (4.5:1 on white). No red: it stays for the recommendations. */
export const GROUP_COLORS: Record<GenreId, { fill: string; text: string }> = {
  kpop: { fill: '#0072B2', text: '#006299' },
  pop: { fill: '#E05AA8', text: '#9D3F76' },
  rock: { fill: '#8C5A2B', text: '#815328' },
  alternative: { fill: '#7B4FC9', text: '#6F47B5' },
  hiphop: { fill: '#E3C200', text: '#7B6900' },
  rnb: { fill: '#E06A00', text: '#9D4A00' },
  electronic: { fill: '#00A6B8', text: '#006E79' },
  jazz: { fill: '#2B3A8C', text: '#2B3A8C' },
  country: { fill: '#8A9A2B', text: '#616C1E' },
  metal: { fill: '#4A4F57', text: '#4A4F57' },
  reggae: { fill: '#2E9E4F', text: '#217239' },
  ballad: { fill: '#7FC4F0', text: '#476E86' },
};

export const GROUP_TEXTS = {
  toggle: '장르 영역',
  toggleTitle: '같은 장르 노래가 모인 곳을 옅은 색으로 보여 줘요',
  legendTitle: '장르 영역',
  legendNote: '같은 장르 노래가 3곡 이상 모인 곳을 옅은 색으로 칠하고 장르 이름을 적어요. 영역의 빈 곳이나 이름을 누르면 그 장르를 추천해요. 그래프 아래 장르 영역 버튼으로 끄고 켜요.',
};

export const GROUPS_KEY = 'tune:groups';
const LABEL_FONT = `600 11px ${FONT_FAMILY}`;
/** The label's baseline lies this far below the top of its area. */
const LABEL_DROP = 14;
const LABEL_HEIGHT = 13;
const LABEL_GAP = 4;

type StorageSource = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** True unless switched off before. A browser that refuses storage gets the default (on). */
export function readGroupsOn(source: StorageSource): boolean {
  try {
    return source().getItem(GROUPS_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeGroupsOn(source: StorageSource, on: boolean): void {
  try {
    if (on) source().removeItem(GROUPS_KEY);
    else source().setItem(GROUPS_KEY, 'off');
  } catch { /* a screen setting only: nothing to do */ }
}

/** The groups of the songs drawn in a scene (ME left out), with the main genres of the pool. */
export function groupsOfScene(scene: Scene, songs: ReadonlyMap<string, Song>): GenreGroup[] {
  const genres = mainGenres(songs);
  const points = scene.nodes.filter((n) => n.id !== ME).map((n) => ({ id: n.id, x: n.x, y: n.y, genre: genres.get(n.id) ?? null }));
  return genreGroups(points, scene);
}

const clamp = (x: number, low: number, high: number) => Math.min(Math.max(x, low), Math.max(low, high));
const labelOf = (id: GenreId) => GENRES.find((g) => g.id === id)!.label;

export function createGroupLayer() {
  const areas = svg('g');
  const names = svg('g');
  const el = svg('g', { class: 'genre-groups', 'aria-hidden': 'true', 'pointer-events': 'none' });
  el.append(areas, names);
  let placed: { el: SVGTextElement; x: number; y: number; w: number; group: GenreGroup }[] = [];
  let drawn: readonly GenreGroup[] = [];
  /** The area under the mouse (area-press.ts). */
  let marked: GenreGroup | null = null;
  let lastK = Number.NaN;
  let lastTransform = '';

  const writeNames = (k: number) => {
    const scale = (1 / k).toFixed(4);
    for (const n of placed) n.el.setAttribute('transform', `translate(${n.x.toFixed(1)},${n.y.toFixed(1)}) scale(${scale})`);
  };

  return {
    el,
    /** Draws these groups for a view of this size; [] removes them all. */
    set(groups: readonly GenreGroup[], view: { width: number; height: number }): void {
      drawn = groups;
      marked = null;
      areas.replaceChildren(...groups.map((g) => {
        const group = svg('g', { class: 'genre-group', 'data-genre': g.genre, fill: GROUP_COLORS[g.genre].fill });
        group.append(...g.circles.map((c) => svg('circle', { cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: c.r.toFixed(1) })));
        return group;
      }));

      const measure = measureWith(LABEL_FONT);
      const boxes: { left: number; right: number; top: number; bottom: number }[] = [];
      placed = [];
      for (const g of groups) {
        const text = labelOf(g.genre);
        const w = measure(text);
        const x = clamp(g.top.x, w / 2 + 4, view.width - w / 2 - 4);
        const y = clamp(g.top.y + LABEL_DROP, LABEL_HEIGHT + 2, view.height - 4);
        const box = { left: x - w / 2, right: x + w / 2, top: y - LABEL_HEIGHT + 2, bottom: y + 2 };
        const clash = boxes.some((b) => box.left < b.right + LABEL_GAP && box.right > b.left - LABEL_GAP
          && box.top < b.bottom + LABEL_GAP && box.bottom > b.top - LABEL_GAP);
        if (clash) continue;
        boxes.push(box);
        const label = svg('text', { class: 'genre-label', 'data-genre': g.genre, fill: GROUP_COLORS[g.genre].text });
        label.textContent = text;
        placed.push({ el: label, x, y, w, group: g });
      }
      names.replaceChildren(...placed.map((n) => n.el));
      lastK = Number.NaN;
    },
    /** Follows the zoom: the whole layer moves, the names keep their size. */
    follow({ x, y, k }: { x: number; y: number; k: number }): void {
      const transform = `translate(${x.toFixed(2)},${y.toFixed(2)}) scale(${k.toFixed(4)})`;
      if (transform !== lastTransform) {
        lastTransform = transform;
        el.setAttribute('transform', transform);
      }
      if (k !== lastK) {
        lastK = k;
        writeNames(k);
      }
    },
    /** The area whose name is at a place on the screen; the names keep their size at every zoom. */
    named(sx: number, sy: number, { x, y, k }: { x: number; y: number; k: number }): GenreGroup | null {
      return placed.find((n) => Math.abs(sx - (x + k * n.x)) <= n.w / 2 + LABEL_GAP
        && sy >= y + k * n.y - LABEL_HEIGHT && sy <= y + k * n.y + LABEL_GAP)?.group ?? null;
    },
    /** The area at a place of the scene. */
    at: (place: { x: number; y: number }) => areaAt(drawn, place),
    /** The area of a genre with the most of these songs. */
    of: (genre: GenreId, ids: readonly string[]) => sameArea(drawn, genre, ids),
    /** Marks the area under the mouse. */
    mark(group: GenreGroup | null): void {
      if (group === marked) return;
      marked = group;
      [...areas.children].forEach((area, i) => area.toggleAttribute('data-hover', drawn[i] === group));
      for (const n of placed) n.el.toggleAttribute('data-hover', n.group === group);
    },
    /** Hidden at once while the songs move to a new scene. */
    hide(): void {
      el.setAttribute('data-moving', '');
    },
    /** Fades back in (CSS). */
    show(): void {
      el.removeAttribute('data-moving');
    },
  };
}

export function createGroupToggle(on: boolean, onChange: (on: boolean) => void): HTMLButtonElement {
  const button = h('button', { type: 'button', class: 'quiet group-toggle', 'aria-pressed': String(on), title: GROUP_TEXTS.toggleTitle }, GROUP_TEXTS.toggle);
  button.addEventListener('click', () => {
    const next = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(next));
    onChange(next);
  });
  return button;
}

export function createGroupLegend(): HTMLElement {
  return h('div', { class: 'legend-groups' },
    h('p', { class: 'legend-groups-title' }, GROUP_TEXTS.legendTitle),
    h('ul', { class: 'legend-genres' }, ...GENRES.map(({ id, label }) => {
      const swatch = h('i', { class: 'key-genre' });
      swatch.style.background = GROUP_COLORS[id].fill;
      return h('li', {}, swatch, h('span', {}, label));
    })),
    h('p', { class: 'note' }, GROUP_TEXTS.legendNote));
}
