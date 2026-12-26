/** The TUNE mark: an eighth note drawn as a small graph (note head, stem top and flag end are nodes; the flag end is red). */
const NS = 'http://www.w3.org/2000/svg';
const INK = '#1d1d1f';
const RED = '#d90f28';

export function createLogo(size = 28): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  const set = (el: Element, attrs: Record<string, string | number>) => { for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
  set(svg, { viewBox: '0 0 64 64', width: size, height: size, class: 'logo', 'aria-hidden': 'true', focusable: 'false' });
  const line = (d: string) => set(document.createElementNS(NS, 'path'), { d, stroke: INK, 'stroke-width': 5, 'stroke-linecap': 'round', fill: 'none' });
  const node = (cx: number, cy: number, r: number, fill: string) => set(document.createElementNS(NS, 'circle'), { cx, cy, r, fill });
  svg.append(line('M30 44V12'), line('M30 12L47 27'), node(21, 46, 11, INK), node(30, 12, 5.5, INK), node(48, 30, 8, RED));
  return svg;
}
