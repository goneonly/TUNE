/** Text width measuring and wrapping for SVG text (SVG has no automatic line breaks). */
export type Measure = (text: string) => number;

/** The same family as in style.css: what is measured here is drawn there. */
export const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif';

const segmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' });
/** The characters as a reader counts them: an emoji or a composed letter is one. */
export const letters = (text: string): string[] => [...segmenter.segment(text)].map((s) => s.segment);

export function wrapText(
  text: string, maxWidth: number, maxLines: number, measure: Measure,
): { lines: string[]; truncated: boolean } {
  const chars = letters(text.replace(/\s+/g, ' ').trim());
  const lines: string[] = [];
  let cur: string[] = [];
  /** Width of the whole word that contains position i. */
  const wordWidth = (i: number) => {
    const end = chars.indexOf(' ', i);
    return measure(chars.slice(chars.lastIndexOf(' ', i) + 1, end < 0 ? undefined : end).join(''));
  };
  for (const [i, ch] of chars.entries()) {
    if (!cur.length && ch === ' ') continue;
    if (!cur.length || measure(cur.join('') + ch) <= maxWidth) {
      cur.push(ch);
      continue;
    }
    if (lines.length === maxLines - 1) {
      while (cur.length > 1 && measure(`${cur.join('').trimEnd()}…`) > maxWidth) cur.pop();
      lines.push(`${cur.join('').trimEnd()}…`);
      return { lines, truncated: true };
    }
    const space = cur.lastIndexOf(' ');
    if (ch === ' ') {
      lines.push(cur.join(''));
      cur = [];
    } else if (space > 0 && wordWidth(i) <= maxWidth) {
      lines.push(cur.slice(0, space).join(''));
      cur = [...cur.slice(space + 1), ch];
    } else {
      lines.push(cur.join('').trimEnd());
      cur = [ch];
    }
  }
  if (cur.length || !lines.length) lines.push(cur.join('').trimEnd());
  return { lines, truncated: false };
}

let context: CanvasRenderingContext2D | null | undefined;

export function measureWith(font: string): Measure {
  return (text) => {
    if (context === undefined) {
      // jsdom has no canvas; an estimate is good enough there.
      const canHaveCanvas = !navigator.userAgent.includes('jsdom');
      context = canHaveCanvas ? document.createElement('canvas').getContext('2d') : null;
    }
    if (!context) return [...text].reduce((sum, ch) => sum + (ch.codePointAt(0)! > 0x2e80 ? 12 : 7), 0);
    context.font = font;
    return context.measureText(text).width;
  };
}

/** Fixed decimals, but a small non-zero value never looks like zero. */
export function num(value: number, digits: number): string {
  const smallest = 10 ** -digits;
  if (value !== 0 && Math.abs(value) < smallest / 2) return value > 0 ? `<${smallest.toFixed(digits)}` : `>−${smallest.toFixed(digits)}`;
  return value.toFixed(digits).replace('-', '−');
}

/** Whole percentages of shares that sum to 1. They always add up to 100 (largest remainder method). */
export function percents(shares: readonly number[]): string[] {
  const exact = shares.map((share) => share * 100);
  const whole = exact.map((value) => Math.floor(value + 1e-9));
  const missing = Math.round(exact.reduce((sum, v) => sum + v, 0)) - whole.reduce((sum, v) => sum + v, 0);
  exact
    .map((value, i) => ({ i, rest: value - whole[i]! }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, missing)
    .forEach(({ i }) => { whole[i]! += 1; });
  return whole.map((value, i) => (value === 0 && shares[i]! > 0 ? '1% 미만' : `${value}%`));
}

/** relevance - penalty = final, rounded so that the sum also holds for the digits on screen. */
export function subtraction(relevance: number, final: number, digits = 3): { relevance: string; penalty: string; final: string } {
  const shown = (value: number) => Number(value.toFixed(digits));
  const penalty = shown(relevance) - shown(final);
  return {
    relevance: num(relevance, digits),
    penalty: num(Math.abs(penalty) < 10 ** -digits / 2 ? relevance - final : penalty, digits),
    final: num(final, digits),
  };
}

/** The word with its object particle: 재즈를, 록을, BTS를, Queen을. Latin names go by how they are usually read in Korean. */
export function asObject(word: string): string {
  const last = word.trim().at(-1) ?? '';
  const code = last.charCodeAt(0) - 0xac00;
  const closed = code >= 0 && code < 11172 ? code % 28 > 0 : /(?:[lmn179]|[ln]e|[ce]k|et|op)$/i.test(word.trim());
  return `${word}${closed ? '을' : '를'}`;
}

/** Fits a name into a circle: the largest size at which it stays on one line, then two whole words, then shortened. */
export function fitName(name: string, width: number, sizes: readonly number[]): { size: number; lines: string[] } {
  const at = (size: number) => measureWith(`600 ${size}px ${FONT_FAMILY}`);
  const whole = sizes.find((size) => at(size)(name) <= width);
  if (whole) return { size: whole, lines: [name] };
  const size = sizes.at(-1)!;
  const { lines, truncated } = wrapText(name, width, 2, at(size));
  if (!truncated && lines.join(' ') === name) return { size, lines };
  return { size, lines: wrapText(name, width, 1, at(size)).lines };
}

/** Words are never broken: smaller letters (a share of `size`) when the longest word needs them, and at the smallest it is cut with "…". */
export function fitWords(name: string, width: number, size: number): { share: number; text: string } {
  // Measured at each size: small letters are a little wider for their size.
  const at = (share: number) => measureWith(`600 ${size * share}px ${FONT_FAMILY}`);
  const parts = name.split(/(\s+|(?<=[·-]))/);
  const share = [1, 0.93, 0.87, 0.8].find((each) => parts.every((part) => at(each)(part) <= width));
  if (share) return { share, text: name };
  return { share: 0.8, text: parts.map((part) => (part.trim() ? wrapText(part, width, 1, at(0.8)).lines[0]! : part)).join('') };
}

/** What is shown as the artist of a song: songs whose artist the services do not know say so. */
export const UNKNOWN_ARTIST = '알 수 없는 가수';
export function artistLabel(artist: string): string {
  const name = artist.trim();
  return !name || /^\[unknown\]$/i.test(name) ? UNKNOWN_ARTIST : artist;
}
