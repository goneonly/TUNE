/**
 * 연결 강조 (design doc 21): while the mouse rests on a song, or the keyboard focus is on it, that song, the songs joined to it and its
 * path from ME stay as they are, and everything else fades. Classes only: one attribute on the svg (`data-links`) and `lit` on the few
 * elements that stay, so nothing runs per frame. The looks are in focus-links.css; tree.ts says when (`related`).
 *
 * FOR OTHER FEATURES that show something on songs meanwhile: whatever has the class `keep-lit` does not fade. Two ways:
 *   keepLit(svg, ids)  keeps exactly these songs (circle and name) unfaded, in this scene and the next ones; keepLit(svg, []) ends it.
 *   class="keep-lit"   on a .card, .label or .edge of your own choice.
 * Elements in a layer of your own are never faded: only .card, .label, .edge and .genre-groups are.
 */
import './focus-links.css';

/** The mouse has to stay on a song this long, so that passing over songs changes nothing. */
export const LINK_REST_MS = 100;
/** As in focus-links.css. */
export const LINK_FADE_MS = 150;
export const KEEP_LIT = 'keep-lit';
const LIT = 'lit';
/** A line that stays gets this much thicker, in px. */
const STRONGER = 0.9;

export function keepLit(canvas: Element, ids: Iterable<string>): void {
  const keep = new Set(ids);
  for (const el of canvas.querySelectorAll('.card, .label[data-key]')) {
    const on = keep.has(el.getAttribute('data-key')!);
    if (el.classList.contains(KEEP_LIT) !== on) el.classList.toggle(KEEP_LIT, on);
  }
}

/** The songs that stay for `id` (itself, its neighbours in the tree, its path from ME) and the lines, by the song at their far end. */
export function relatedTo(nodes: readonly { id: string; parent: string | null }[], id: string): { songs: Set<string>; lines: Set<string> } {
  const parents = new Map(nodes.map((n) => [n.id, n.parent]));
  const songs = new Set<string>();
  const lines = new Set<string>();
  if (!parents.has(id)) return { songs, lines };
  for (let at: string | null = id; at !== null; at = parents.get(at) ?? null) {
    songs.add(at);
    if (parents.get(at) != null) lines.add(at);
  }
  for (const n of nodes) {
    if (n.parent !== id) continue;
    songs.add(n.id);
    lines.add(n.id);
  }
  return { songs, lines };
}

export interface FocusLinksOptions {
  canvas: SVGSVGElement;
  nodes: () => readonly { id: string; parent: string | null }[];
  /** The circle and the name of a song. */
  song: (id: string) => readonly Element[];
  lines: () => readonly { child: string; line: SVGElement }[];
  /** The names of the lens; they change hands, so `data-id` tells whose each one is. */
  names: readonly Element[];
}

export function createFocusLinks({ canvas, nodes, song, lines, names }: FocusLinksOptions) {
  let wanted: string | null = null;
  let shown: { id: string; songs: Set<string>; lines: Set<string> } | null = null;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let fade: ReturnType<typeof setTimeout> | undefined;
  let marked: Element[] = [];

  function unmark(): void {
    for (const el of marked) {
      el.classList.remove(LIT);
      (el as SVGElement).style.removeProperty('stroke-width');
    }
    marked = [];
  }

  function mark(): void {
    unmark();
    if (!shown) return;
    for (const id of shown.songs) marked.push(...song(id));
    for (const { child, line } of lines()) {
      if (!shown.lines.has(child)) continue;
      line.style.setProperty('stroke-width', (Number(line.getAttribute('stroke-width') ?? 1) + STRONGER).toFixed(2));
      marked.push(line);
    }
    for (const el of marked) el.classList.add(LIT);
    markNames();
  }

  function markNames(): void {
    for (const el of names) el.classList.toggle(LIT, shown?.songs.has(el.getAttribute('data-id') ?? '') ?? false);
  }

  function light(id: string): void {
    clearTimeout(fade);
    shown = { id, ...relatedTo(nodes(), id) };
    mark();
    canvas.setAttribute('data-links', 'on');
  }

  function end(): void {
    if (!shown) return;
    shown = null;
    unmark();
    markNames();
    // `off` still has the transition; without the attribute the opacity of a scene animation must not lag behind.
    canvas.setAttribute('data-links', 'off');
    fade = setTimeout(() => canvas.removeAttribute('data-links'), LINK_FADE_MS);
  }

  return {
    /** The song that is pointed at now; null for none. Cheap when it is the same as before. */
    show(id: string | null): void {
      if (id === wanted) return;
      // From one song straight to the next, the first one stays until the second has been rested on. Passing over it as well ends that.
      const passing = wanted !== null && wanted !== shown?.id;
      wanted = id;
      clearTimeout(rest);
      if (id !== null && id === shown?.id) return;
      if (id === null || passing) end();
      if (id !== null) rest = setTimeout(() => light(id), LINK_REST_MS);
    },
    /** At once and without a fade: a new scene moves everything. */
    clear(): void {
      clearTimeout(rest);
      clearTimeout(fade);
      wanted = null;
      shown = null;
      unmark();
      markNames();
      canvas.removeAttribute('data-links');
    },
    /** The widths of the lines changed (the way to the chosen song). */
    refresh(): void {
      if (shown) mark();
    },
    /** The names of the lens now belong to other songs. */
    renamed(): void {
      if (shown) markNames();
    },
  };
}
