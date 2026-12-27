/**
 * 누르기 전 미리 보기 (design doc 22): while the mouse rests on a grey song, or the keyboard focus is on it, the graph shows what the five
 * recommendations would become after listening to it. A guess of the browser with the songs that are there; nothing is recorded, saved or sent.
 * tree.ts says which song is pointed at (`aim`) and when it is over (`clear`); app.ts calculates (`compute`).
 */
import './preview-effect.css';
import { h, setAttrs, svg } from './dom';
import type { SpotOf } from './flow';
import { keepLit } from './focus-links';

/** The mouse or the focus has to stay on a song this long. */
export const EFFECT_REST_MS = 600;
/** The circles are at least this wide (radius, px), so that the rank can be read. */
const LEAST_RADIUS = 11;

export interface Effect {
  /** Songs that would newly be recommended, with their rank then. */
  come: { id: string; rank: number }[];
  /** Songs that would not be recommended any more. */
  go: string[];
  /** The same songs in another order. */
  reordered: boolean;
}

type Ranked = { id: string; rank: number };

export function effectOf(now: readonly Ranked[], next: readonly Ranked[]): Effect {
  const has = (list: readonly Ranked[], id: string) => list.some((r) => r.id === id);
  const come = next.filter((r) => !has(now, r.id)).map(({ id, rank }) => ({ id, rank }));
  const go = now.filter((r) => !has(next, r.id)).map((r) => r.id);
  return { come, go, reordered: !come.length && !go.length && next.some((r, i) => now[i]!.id !== r.id) };
}

export function effectText({ come, go, reordered }: Effect): string {
  if (come.length || go.length) return `들으면 추천 ${Math.max(come.length, go.length)}곡이 바뀌어요 (예상)`;
  return reordered ? '들으면 추천 순서만 바뀌어요 (예상)' : '추천이 그대로예요 (예상)';
}

export interface EffectPreviewOptions {
  canvas: SVGSVGElement;
  spotOf: SpotOf;
  /** Null when there is nothing to say about the song now. */
  compute: (id: string) => Effect | null;
  /** The line of the tooltip came. */
  onShow: (id: string) => void;
}

export function createEffectPreview({ canvas, spotOf, compute, onShow }: EffectPreviewOptions) {
  const el = svg('g', { class: 'effect', 'aria-hidden': 'true', 'pointer-events': 'none' });
  let wanted: string | null = null;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let shown: { id: string; text: string; circles: { id: string; el: SVGGElement; ring: SVGCircleElement }[]; marked: Element[] } | null = null;

  const cardOf = (id: string) => [...canvas.querySelectorAll('.card')].find((card) => card.getAttribute('data-key') === id);

  function clear(): void {
    clearTimeout(rest);
    wanted = null;
    if (!shown) return;
    for (const card of shown.marked) for (const name of ['data-going', 'aria-description']) card.removeAttribute(name);
    shown = null;
    el.replaceChildren();
    keepLit(canvas, []);
  }

  function show(id: string): void {
    const effect = compute(id);
    if (!effect) return;
    const circles = effect.come.map(({ id: song, rank }) => {
      const ring = svg('circle', {});
      const number = svg('text', { y: 4 });
      number.textContent = String(rank);
      const group = svg('g', { class: 'effect-come', 'data-id': song });
      group.append(ring, number);
      return { id: song, el: group, ring };
    });
    el.replaceChildren(...circles.map((c) => c.el));
    const marked: Element[] = [];
    for (const song of effect.go) {
      const card = cardOf(song);
      if (!card) continue;
      card.setAttribute('data-going', '');
      marked.push(card);
    }
    const text = effectText(effect);
    const own = cardOf(id);
    if (own) {
      own.setAttribute('aria-description', text);
      marked.push(own);
    }
    shown = { id, text, circles, marked };
    keepLit(canvas, [...effect.come.map((r) => r.id), ...effect.go]);
    follow();
    onShow(id);
  }

  /** Puts the circles where their songs are drawn now. */
  function follow(): void {
    for (const { id, el: group, ring } of shown?.circles ?? []) {
      const at = spotOf(id);
      setAttrs(group, { display: at ? null : 'none', transform: at ? `translate(${at.x.toFixed(2)},${at.y.toFixed(2)})` : null });
      if (at) ring.setAttribute('r', Math.max(LEAST_RADIUS, at.r + 4).toFixed(1));
    }
  }

  return {
    /** A layer above the songs. */
    el,
    follow,
    /** The song that is pointed at and could be listened to; null for none. Cheap when it is the same as before. */
    aim(id: string | null): void {
      if (id === wanted) return;
      clear();
      wanted = id;
      if (id !== null) rest = setTimeout(() => show(id), EFFECT_REST_MS);
    },
    /** Over at once; the song has to be rested on anew. */
    clear,
    /** How many of the circles a box on the graph would hide. */
    hidden: (box: { left: number; right: number; top: number; bottom: number }): number => (shown?.circles ?? []).filter(({ id }) => {
      const at = spotOf(id);
      return at !== null && at.x > box.left - LEAST_RADIUS && at.x < box.right + LEAST_RADIUS && at.y > box.top - LEAST_RADIUS && at.y < box.bottom + LEAST_RADIUS;
    }).length,
    /** The line for the tooltip of this song, while it is shown. */
    line: (id: string): HTMLElement | null => (shown?.id === id ? h('span', { class: 'effect-line' }, shown.text) : null),
  };
}
