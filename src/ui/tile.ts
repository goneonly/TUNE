/**
 * The colour tile of a song: a plain gradient made from its id. It does not pretend to be cover art; when the song has
 * a real album cover (`cover: true`), art.ts lays it on top and the gradient stays underneath as the fallback.
 */
import { addCover } from './art';
import { h } from './dom';

export function hueOf(id: string): number {
  let hash = 2166136261;
  for (const ch of id) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return Math.round(((hash >>> 8) % 1000) * 0.36);
}

export function tile(id: string, cover = false): HTMLElement {
  const hue = hueOf(id);
  const el = h('span', { class: 'tile', 'aria-hidden': 'true' });
  el.style.setProperty('--from', `hsl(${hue} 62% 74%)`);
  el.style.setProperty('--to', `hsl(${(hue + 38) % 360} 48% 52%)`);
  return addCover(el, { id, cover }, 250);
}
