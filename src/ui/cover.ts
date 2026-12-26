/**
 * The picture on top of a final-pick card: soft grey-blue with flowing white lines, made from the song id.
 * It is the same for the same song and only a little different between songs. It is no album art and does not pretend to be.
 */
import { hueOf } from './tile';

export const COVER_WIDTH = 240;
export const COVER_HEIGHT = 200;

/** A small random-looking number in [0, 1) from the id and a salt, always the same. */
function noise(id: string, salt: number): number {
  let hash = 2166136261 ^ salt;
  for (const ch of id) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507) >>> 0;
  return (hash >>> 8) / 16777216;
}

const f = (n: number) => n.toFixed(1);

/** The SVG text of the picture. */
export function coverSvg(id: string): string {
  // Grey-blue between 206° and 230°; low saturation so that it stays calm.
  const hue = 206 + (hueOf(id) % 25);
  const sat = 12 + Math.round(noise(id, 1) * 8);
  const swing = 34 + noise(id, 2) * 26;
  const fold = 0.42 + noise(id, 3) * 0.16;
  const shift = noise(id, 4) * 40 - 20;
  const W = COVER_WIDTH;
  const H = COVER_HEIGHT;
  const line = (x: number, amp: number, opacity: number, width: number) => {
    // Down and to the left, a fold to the right at `fold` of the height, then down again: like draped silk.
    // The whole line leans: it ends `lean` pixels left of where it starts.
    const lean = 55;
    const d = `M${f(x + amp * 0.3 + lean)} -12C${f(x - amp * 0.5 + lean * 0.7)} ${f(H * (fold - 0.22))} ${f(x + amp * 1.1 + lean * 0.35)} ${f(H * (fold + 0.08))} ${f(x + amp * 0.35 + lean * 0.1)} ${f(H * 0.8)}S${f(x + amp * 0.2 - lean * 0.1)} ${f(H + 12)} ${f(x + amp * 0.1 - lean * 0.2)} ${f(H + 14)}`;
    return `<path d="${d}" stroke-opacity="${opacity.toFixed(2)}" stroke-width="${width.toFixed(2)}"/>`;
  };
  const strong: string[] = [];
  const faint: string[] = [];
  const count = 20;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    // Wide apart on the left, closer and fainter towards the right.
    const x = -60 + shift + (W + 30) * Math.pow(t, 0.8);
    const amp = swing * (0.75 + t * 0.6);
    strong.push(line(x, amp, 0.85 - t * 0.5, 1.6 - t * 0.7));
    faint.push(line(x + 5 + t * 3, amp * 1.04, 0.35 - t * 0.15, 0.8));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">`
    + '<defs>'
    + `<linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="hsl(${hue} ${sat}% 80%)"/><stop offset=".5" stop-color="hsl(${hue + 4} ${sat}% 87%)"/><stop offset="1" stop-color="hsl(${hue + 8} ${sat + 6}% 92%)"/></linearGradient>`
    + '<radialGradient id="l" cx=".8" cy=".25" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
    + '<filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation=".6"/></filter>'
    + '</defs>'
    + `<rect width="${W}" height="${H}" fill="url(#g)"/>`
    + `<g fill="none" stroke="#fff" stroke-linecap="round" filter="url(#b)">${faint.join('')}</g>`
    + `<g fill="none" stroke="#fff" stroke-linecap="round">${strong.join('')}</g>`
    + `<rect width="${W}" height="${H}" fill="url(#l)"/>`
    + '</svg>';
}

/** For an <img>: the picture is drawn once and cannot clash with ids elsewhere on the page. */
export function coverUrl(id: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(coverSvg(id))}`;
}
