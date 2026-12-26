import { describe, expect, it } from 'vitest';
import { asObject, num, percents, subtraction, wrapText } from '../src/ui/text';

const wrap = (text: string, width: number, lines: number) => wrapText(text, width, lines, (t) => [...t].length);

describe('wrapping card titles', () => {
  it('breaks at spaces when the word fits on a line', () => {
    expect(wrap('Freddie Freeloader', 16, 2)).toEqual({ lines: ['Freddie', 'Freeloader'], truncated: false });
    expect(wrap('짧은 제목', 16, 2)).toEqual({ lines: ['짧은 제목'], truncated: false });
  });
  it('breaks inside a word only when the word is longer than a line', () => {
    expect(wrap('Supercalifragilistic', 12, 2).lines).toEqual(['Supercalifra', 'gilistic']);
  });
  it('shortens what does not fit and reports it', () => {
    const { lines, truncated } = wrap('There Is a Light That Never Goes Out', 14, 2);
    expect(truncated).toBe(true);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/…$/);
    for (const text of lines) expect(text.length).toBeLessThanOrEqual(14);
  });
  it('handles empty text and never splits an emoji', () => {
    expect(wrap('', 10, 2).lines).toEqual(['']);
    expect(wrap('👨‍👩‍👧👨‍👩‍👧', 5, 2).lines[0]).toBe('👨‍👩‍👧');
  });
});

describe('object particles', () => {
  it('follow the last sound of Korean and Latin names', () => {
    for (const word of ['록', '힙합', '팝', 'K-pop', 'Queen', 'TAEMIN', 'Adele', 'Post Malone', 'Beck', 'Red Velvet', 'LE SSERAFIM', 'fromis_9']) expect(asObject(word)).toBe(`${word}을`);
    for (const word of ['재즈', '메탈리카', 'BTS', 'IVE', 'NewJeans', 'Justice', 'BLACKPINK', 'Maroon 5', '잔나비']) expect(asObject(word)).toBe(`${word}를`);
  });
});

describe('numbers', () => {
  it('never shows a small value as zero', () => {
    expect(num(0.00001, 4)).toBe('<0.0001');
    expect(num(0, 2)).toBe('0.00');
    expect(num(-0.25, 2)).toBe('−0.25');
  });
});

describe('numbers that must agree on screen', () => {
  it('shares always add up to 100%', () => {
    expect(percents([0.475, 0.335, 0.19])).toEqual(['48%', '33%', '19%']);
    for (const shares of [[1 / 3, 1 / 3, 1 / 3], [0.335, 0.335, 0.33], [0.985, 0.015], [1], [0.255, 0.255, 0.245, 0.245]]) {
      expect(percents(shares).reduce((sum, p) => sum + parseInt(p, 10), 0)).toBe(100);
    }
  });

  it('says so when a share is too small to show', () => {
    expect(percents([0.999, 0.001])).toEqual(['100%', '1% 미만']);
  });

  it('the subtraction on screen gives the score on screen', () => {
    for (const [relevance, final] of [[0.6049, 0.4983], [0.6051, 0.4984], [0.2, -0.0334]] as const) {
      const shown = subtraction(relevance, final);
      const value = (text: string) => Number(text.replace('−', '-'));
      expect(value(shown.relevance) - value(shown.penalty)).toBeCloseTo(value(shown.final), 9);
    }
  });
});
