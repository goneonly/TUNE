// Korean spellings of foreign titles by their sound: "하입보이" is "Hype Boy", "디토" is "Ditto". Both are reduced to a row of
// sounds and compared. No list of titles is kept here, and nothing is asked for.

const HANGUL = /^[\uac00-\ud7a3]+$/;
const LATIN = /[a-z]/;

/**
 * Classes of consonants that Korean writes alike: P = b p f v, T = d t, K = g k c q, S = s sh th, J = j ch z, L = l r; M, N and H.
 * Vowels are kept as the letters an English spelling may have for them.
 */
const LEADS = ['K', 'K', 'N', 'T', 'T', 'L', 'M', 'P', 'P', 'S', 'S', '', 'J', 'J', 'J', 'K', 'T', 'P', 'H'];
const ENDS = ['', 'K', 'K', 'K', 'N', 'N', 'N', 'T', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'M', 'P', 'P', 'T', 'T', 'NK', 'T', 'T', 'K', 'T', 'P', 'T'];
/** ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅘ ㅙ ㅚ ㅛ ㅜ ㅝ ㅞ ㅟ ㅠ ㅡ ㅢ ㅣ */
const VOWELS = ['ao', 'ae', 'ao', 'ae', 'eoua', 'ea', 'eoua', 'ea', 'oua', 'oua', 'oae', 'oe', 'oua', 'uo', 'oua', 'uoea', 'uie', 'uo', '', 'uie', 'iey'];

interface Sound {
  /** Consonant classes that it may be written with, usually one; '' for a vowel. */
  c: string;
  /** Letters the vowel may be written with. */
  v: string;
  /** Korean writes it in some words only: "like" is 라이크, "live" 리브. Leaving it out costs nothing. */
  maybe: boolean;
}

/** There are few different sounds, so each exists once and the costs between them can be kept. */
const SOUNDS = new Map<string, Sound>();
function soundOf(c: string, v: string, maybe = false): Sound {
  const key = `${c}|${v}|${maybe}`;
  let sound = SOUNDS.get(key);
  if (!sound) SOUNDS.set(key, sound = { c, v, maybe });
  return sound;
}

/** Sounds of a text in Hangul; null when it is anything else. */
function hangulSounds(text: string): Sound[] | null {
  if (!HANGUL.test(text)) return null;
  const out: Sound[] = [];
  for (const letter of text) {
    const code = letter.charCodeAt(0) - 0xac00;
    for (const c of LEADS[Math.floor(code / 588)]!) out.push(soundOf(c, ''));
    const v = VOWELS[Math.floor(code / 28) % 21]!;
    // ㅡ only carries a consonant ("스" in "스타").
    if (v) out.push(soundOf('', v));
    for (const c of ENDS[code % 28]!) out.push(soundOf(c, ''));
  }
  return out;
}

/** "K" is a consonant, "S/J" one of two, "aou" a vowel; "?" after it: only in some words. */
const read = (sounds: string): Sound[] => sounds.split(' ').filter((part) => part !== '').map((part) => {
  const maybe = part.endsWith('?');
  const letters = maybe ? part.slice(0, -1) : part;
  return /^[A-Z]/.test(letters) ? soundOf(letters.replace(/\//g, ''), '', maybe) : soundOf('', letters, maybe);
});

/**
 * How English spellings sound to a Korean ear: the letters a rule can begin with, the rule and the sounds. At every place
 * of a word the first rule that fits is used. `<` and `>` stand for the beginning and the end of the word, C for any
 * consonant that can stand before a silent e.
 */
const RULES = new Map<string, [pattern: RegExp, sounds: Sound[]][]>();
for (const [letters, pattern, sounds] of [
  // Silent letters at the beginning, and words with sounds of their own.
  ['<', '<the>', 'S/T o'], ['<', '<kn', 'N'], ['<', '<gn', 'N'], ['<', '<wr', 'L'], ['<', '<ps', 'S'], ['<', '<x', 'J'], ['<', '<h(?=our|onest|onou?r|eir)', ''], ['<', '<wh(?=o)', 'H'], ['<', '<chr', 'K L'],
  // Endings.
  ['ts', '[ts]ion', 'S eoua N'], ['ct', '[ct]ious', 'S eoua S'], ['t', 'ture(?=s?>)', 'J eoua'], ['l', 'le(?=s?>)', 'L'], ['m', 'mb>', 'M'],
  ['i', 'ire(?![aeiouyrn])', 'ao iey eoua?'], ['a', 'are(?=[sd]?>)', 'ea eoua?'], ['o', 'ore(?=[sd]?>)', 'oua eoua?'], ['e', 'ere(?=s?>)', 'iey eoua?'], ['u', 'ure(?=[sd]?>)', 'uo eoua?'],
  ['o', 'our(?=s?>)', 'ou uo? eoua?'], ['o', 'ower(?=s?>)', 'ou uo? eoua?'], ['ei', '(?:ea|ee|ie)r(?![aeiouy])', 'ieya eoua?'], ['s', 'stle(?=s?>)', 'S L'], ['dt', '[dt]s>', 'S/J'],
  // A vowel before a consonant and a silent e is long.
  ['a', 'a(?=Ce[sd]?>)', 'ae iey?'], ['i', 'i(?=Ce[sd]?>)', 'ao? iey'], ['y', 'y(?=Ce[sd]?>)', 'ao? iey'], ['o', 'o(?=Ce[sd]?>)', 'ou uo?'],
  ['e', '(?<=[aeiouy].*C)e(?=s?>)', ''], ['e', '(?<=[aeiouy].*)e(?=d>)', 'e?'],
  // Pairs of letters.
  ['iu', '[iu]r(?![aeiouyr])', 'eu L?'], ['i', 'ies>', 'ao? iey S/J'],
  ['u', 'uy(?=s?>)', 'ao iey'], ['g', 'gu(?=[ei])', 'K'],
  ['ao', 'augh|ough', 'oa P?'], ['i', 'igh', 'ao? iey'], ['tc', 'tch|ch', 'J'], ['s', 'sch', 'S K'], ['s', 'sh', 'S'], ['p', 'ph', 'P'], ['t', 'th', 'S/T'], ['g', 'gh', 'K'], ['c', 'ck', 'K'], ['w', 'wh', 'H? uo?'],
  ['d', 'dg(?=e)', 'J'], ['s', 'sc(?=[eiy])', 'S'], ['c', 'c(?=[eiy])', 'S'], ['g', 'ge>', 'J'], ['g', 'g(?=[eiy])', 'J/K'], ['q', 'qu', 'K uo?'], ['x', 'x', 'K S'],
  ['ei', 'ee|ea|ie', 'iey'], ['ae', 'a[iy]|e[iy]', 'aey iey?'], ['o', 'oo', 'u'], ['o', 'ou|ow|oa', 'ou uo?'], ['a', 'au|aw', 'oa'], ['eu', 'eu|ew|ue|ui', 'uo'],
  // Letters that are not heard in some places, or only a little.
  ['r', '(?<=[aeiouy])r(?![aeiouyr])', 'L?'], ['h', '(?<=[aeiou])h(?![aeiouy])', ''], ['s', '(?<=[aeiouylrnmdbg])s(?=>|[aeiouy])', 'S/J'],
  ['w', 'w', 'uo?'], ['y', 'y(?=[aeou])', 'iey?'], ['i', 'i(?=ng)', 'iey'], ['y', '(?<![aeiouy].*)y>', 'ao iey'], ['y', 'y>', 'iey'], ['iy', 'i|y', 'ao? iey'],
  ['bpfv', '[bpfv]', 'P'], ['dt', '[dt]', 'T'], ['gkcq', '[gkcq]', 'K'], ['s', 's', 'S'], ['z', 'z', 'J'], ['j', 'j', 'J'], ['m', 'm', 'M'], ['n', 'n', 'N'], ['lr', '[lr]', 'L'], ['h', 'h', 'H'],
  ['a', 'a', 'a'], ['e', 'e', 'e'], ['o', 'o', 'o'], ['u', 'u', 'u'],
] as const) {
  const rule: [RegExp, Sound[]] = [new RegExp(pattern.replace(/C/g, '(?:[bcdfgklmnprstvz]|th)'), 'y'), read(sounds)];
  for (const letter of letters) RULES.set(letter, [...(RULES.get(letter) ?? []), rule]);
}

const WORDS: Record<string, string> = {
  mr: 'mister', mrs: 'misses', ms: 'miss', dr: 'doctor', st: 'saint', vs: 'versus', pt: 'part', '&': 'and',
  0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve',
};
const NAMES = '에이 비 시 디 이 에프 지 에이치 아이 제이 케이 엘 엠 엔 오 피 큐 아르 에스 티 유 브이 더블유 엑스 와이 제트'.split(' ');
/** A title in capitals of up to this many letters may be spelled out: 씨피알, 디엠. */
const SPELLED = 4;

function wordSounds(word: string): Sound[] {
  // Doubled consonants are heard once.
  const text = `<${word.replace(/([bcdfgklmnprstvz])\1/g, '$1')}>`;
  const out: Sound[] = [];
  for (let i = 0; i < text.length;) {
    const rule = RULES.get(text[i]!)?.find(([pattern]) => { pattern.lastIndex = i; return pattern.test(text); });
    if (rule) out.push(...rule[1]);
    i = rule ? Math.max(i + 1, rule[0].lastIndex) : i + 1;
  }
  return out;
}

/** The ways a title may be read aloud. */
function latinReadings(title: string): Sound[][] {
  const words = title.toLowerCase().normalize('NFD').replace(/&/g, ' & ').replace(/[^a-z0-9& ]+/g, '').split(' ').filter((word) => word !== '')
    .map((word) => WORDS[word] ?? word.replace(/[0-9]+/g, ''));
  const read = words.map(wordSounds);
  const readings = [read.flat()];
  // "The" is often left out.
  if (words[0] === 'the' && words.length > 1) readings.push(read.slice(1).flat());
  const letters = title.replace(/[.\s]/g, '');
  if (letters.length <= SPELLED && /^[A-Z]{2,}$/.test(letters)) readings.push(hangulSounds([...letters].map((c) => NAMES[c.charCodeAt(0) - 65]).join(''))!);
  return readings.map(tidy);
}

/** Consonants that follow each other and may sound the same are one, also from word to word: "sick girls". */
const tidy = (sounds: readonly Sound[]) => sounds.filter((s, i) => {
  const before = sounds[i - 1];
  return !before || s.c === '' || before.maybe || ![...s.c].some((c) => before.c.includes(c));
});

const CLOSE = new Set(['SJ', 'JS', 'ST', 'TS', 'JT', 'TJ', 'KJ', 'JK']);

const dropCost = (s: Sound) => (s.maybe ? 0 : s.c === '' ? 0.3 : s.c === 'H' ? 0.6 : 1);
function swapCost(x: Sound, y: Sound): number {
  if (x.c === '' && y.c === '') return [...x.v].some((v) => y.v.includes(v)) ? 0 : 0.5;
  if (x.c === '' || y.c === '') return 1.3;
  if ([...x.c].some((c) => y.c.includes(c))) return 0;
  return [...x.c].some((a) => [...y.c].some((b) => CLOSE.has(a + b))) ? 0.4 : 1;
}
const swaps = new Map<Sound, Map<Sound, number>>();
function swap(x: Sound, y: Sound): number {
  let row = swaps.get(x);
  if (!row) swaps.set(x, row = new Map());
  let cost = row.get(y);
  if (cost === undefined) row.set(y, cost = swapCost(x, y));
  return cost;
}

/** Cost of turning one row of sounds into the other, by the usual edit distance: consonants weigh more than vowels. */
function difference(a: readonly Sound[], b: readonly Sound[]): number {
  // A word that begins differently is another word.
  const lost = (list: readonly Sound[], i: number) => dropCost(list[i]!) + (i || list[i]!.maybe ? 0 : BEGINNING);
  let row = [0];
  for (let j = 0; j < b.length; j++) row.push(row[j]! + lost(b, j));
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const gone = lost(a, i);
    const next = [row[0]! + gone];
    for (let j = 0; j < b.length; j++) {
      const y = b[j]!;
      next.push(Math.min(row[j + 1]! + gone, next[j]! + lost(b, j), row[j]! + swap(x, y)));
    }
    row = next;
  }
  return row.at(-1)!;
}

const BEGINNING = 0.4;

const heardConsonants = (sounds: readonly Sound[]) => sounds.filter((s) => s.c !== '' && !s.maybe).length;
const heardAll = (sounds: readonly Sound[]) => sounds.filter((s) => !s.maybe).length;

/** Titles are compared again at every search, so their sounds are kept; so many at most. */
const KEPT_TITLES = 25_000;
const kept = new Map<string, { sounds: Sound[]; consonants: number; length: number }[]>();
function readingsOf(title: string) {
  let found = kept.get(title);
  if (!found) {
    if (kept.size >= KEPT_TITLES) kept.clear();
    found = latinReadings(title).map((sounds) => ({ sounds, consonants: heardConsonants(sounds), length: heardAll(sounds) }));
    kept.set(title, found);
  }
  return found;
}

/**
 * Shares of the sounds that may differ. A title typed with its artist has only that artist's songs to be mistaken for;
 * a title alone has all of them, and a short one more than a long one (from LONG letters on).
 */
export const SOUND_WITH_ARTIST = 0.2;
export const SOUND_ALONE = 0.05;
export const SOUND_ALONE_LONG = 0.12;
export const LONG = 5;
const OTHER_READING = 0.02;

/** Compares titles with one text in Hangul: how much of the sounds differs, 0 (none) .. 1; null when the text is not all Hangul or too short. */
export function soundsLike(typed: string): ((title: string) => number) | null {
  const heard = hangulSounds(typed.replace(/\s+/g, ''));
  if (!heard) return null;
  const a = tidy(heard);
  const consonants = heardConsonants(a);
  if (consonants < 2) return null;
  return (title) => {
    if (!LATIN.test(title.toLowerCase())) return 1;
    let least = 1;
    readingsOf(title).forEach((b, i) => {
      if (Math.abs(b.consonants - consonants) > 2) return;
      // A title read as it is written goes before one that needs another reading.
      least = Math.min(least, difference(a, b.sounds) / Math.max(a.length, b.length) + (i ? OTHER_READING : 0));
    });
    return least;
  };
}
