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
const VOWELS = ['aou', 'ae', 'aou', 'ae', 'eoua', 'ea', 'eoua', 'ea', 'oua', 'oua', 'oae', 'oe', 'oua', 'uo', 'oua', 'uoe', 'uie', 'uo', '', 'uie', 'iey'];

interface Sound { /** Consonant class, or '' for a vowel. */ c: string; /** Letters the vowel may be written with. */ v: string }

/** Sounds of a text in Hangul; null when it is anything else. */
function hangulSounds(text: string): Sound[] | null {
  if (!HANGUL.test(text)) return null;
  const out: Sound[] = [];
  for (const letter of text) {
    const code = letter.charCodeAt(0) - 0xac00;
    for (const c of LEADS[Math.floor(code / 588)]!) out.push({ c, v: '' });
    const v = VOWELS[Math.floor(code / 28) % 21]!;
    // ㅡ only carries a consonant ("스" in "스타").
    if (v) out.push({ c: '', v });
    for (const c of ENDS[code % 28]!) out.push({ c, v: '' });
  }
  return out;
}

/** Sounds of an English spelling, roughly: silent letters go, letter pairs with one sound become one. */
function latinSounds(text: string): Sound[] {
  const spelled = text.toLowerCase().normalize('NFD').replace(/[^a-z ]+/g, '')
    .split(' ').map((word) => word
      .replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/[ts]ion/g, 'sn').replace(/ture$/, 'cer').replace(/igh/g, 'i').replace(/ough|augh/g, 'o')
      .replace(/ph/g, 'f').replace(/tch/g, 'ch').replace(/ck/g, 'k').replace(/rh/g, 'r').replace(/^wh/, 'w').replace(/th/g, 's')
      .replace(/([bcdfgklmnprstvz])e(s?)$/, '$1$2').replace(/c(?=[eiy])/g, 's').replace(/g(?=e)/g, 'j')
      .replace(/x/g, 'ks').replace(/(?<=[aeiou])r(?![aeiouy])/g, '').replace(/(?<=[aeiou])[wh](?![aeiouy])/g, '')).join('');
  const out: Sound[] = [];
  const CLASS: Record<string, string> = { b: 'P', p: 'P', f: 'P', v: 'P', d: 'T', t: 'T', g: 'K', k: 'K', c: 'K', q: 'K', s: 'S', z: 'J', j: 'J', m: 'M', n: 'N', l: 'L', r: 'L', h: 'H' };
  for (let i = 0; i < spelled.length; i++) {
    const letter = spelled[i]!;
    const two = spelled.slice(i, i + 2);
    if (two === 'ch') { out.push({ c: 'J', v: '' }); i++; continue; }
    if (two === 'sh') { out.push({ c: 'S', v: '' }); i++; continue; }
    const c = CLASS[letter];
    if (c) out.push({ c, v: '' });
    else out.push({ c: '', v: letter === 'w' ? 'uo' : letter === 'y' ? 'iey' : letter });
  }
  return out;
}

/** Doubled consonants are one, and so is a row of vowels that say the same. */
const tidy = (sounds: readonly Sound[]) => sounds.filter((s, i) => {
  const before = sounds[i - 1];
  return !before || s.c === '' || s.c !== before.c;
});

const CLOSE = new Set(['SJ', 'JS', 'ST', 'TS', 'JT', 'TJ', 'KJ', 'JK']);

/** Cost of turning one row of sounds into the other, by the usual edit distance: consonants weigh more than vowels. */
function difference(a: readonly Sound[], b: readonly Sound[]): number {
  const drop = (s: Sound) => (s.c === '' ? 0.3 : s.c === 'H' ? 0.6 : 1);
  const swap = (x: Sound, y: Sound) => {
    if (x.c === '' && y.c === '') return [...x.v].some((v) => y.v.includes(v)) ? 0 : 0.5;
    if (x.c === '' || y.c === '') return 1.3;
    return x.c === y.c ? 0 : CLOSE.has(x.c + y.c) ? 0.4 : 1;
  };
  let row = [0];
  for (const y of b) row.push(row.at(-1)! + drop(y));
  for (const x of a) {
    const next = [row[0]! + drop(x)];
    b.forEach((y, j) => next.push(Math.min(row[j + 1]! + drop(x), next[j]! + drop(y), row[j]! + swap(x, y))));
    row = next;
  }
  return row.at(-1)!;
}

/**
 * Shares of the sounds that may differ. A title typed with its artist has only that artist's songs to be mistaken for;
 * a title alone has all of them, and a short one more than a long one (from LONG letters on).
 */
export const SOUND_WITH_ARTIST = 0.2;
export const SOUND_ALONE = 0.08;
export const SOUND_ALONE_LONG = 0.16;
export const LONG = 5;

/** Compares titles with one text in Hangul: how much of the sounds differs, 0 (none) .. 1; null when the text is not all Hangul or too short. */
export function soundsLike(typed: string): ((title: string) => number) | null {
  const heard = hangulSounds(typed.replace(/\s+/g, ''));
  if (!heard) return null;
  const a = tidy(heard);
  const consonants = a.filter((s) => s.c !== '').length;
  if (consonants < 2) return null;
  return (title) => {
    if (!LATIN.test(title.toLowerCase())) return 1;
    const b = tidy(latinSounds(title));
    const others = b.filter((s) => s.c !== '').length;
    if (Math.abs(others - consonants) > 2) return 1;
    return Math.min(1, difference(a, b) / Math.max(a.length, b.length));
  };
}
