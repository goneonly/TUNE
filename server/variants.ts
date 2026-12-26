// Which songs are not "the song itself" (covers, remixes, karaoke ...) and which artist names are no artists at all
// ([unknown], Various Artists). Used by search (ranking) and the pool (candidates). Design doc 5.4 and 5.5.

const boundary = (word: string) => `(?<![\\p{L}\\p{N}])(?:${word})(?![\\p{L}\\p{N}])`;

/** Words that mark a variant wherever they stand in the title. */
const STRONG = new RegExp([
  boundary('karaoke|mash-?up|remix(?:ed)?|instrumentals?|nightcore|sped[ -]?up|speed(?:ed)?[ -]?up|slowed(?: ?(?:\\+|and|&|n) ?reverb)?|8[ -]?bit|bootleg|music box|a cappella|acapella|backing track|vs\\.?'),
  'カラオケ|リミックス|노래방|리믹스|인스트루멘탈|반주',
].join('|'), 'iu');

/** Words that mark a variant only inside brackets or after a dash ("Live and Let Die", "Cover Me" are songs). */
const WEAK = new RegExp([
  boundary('covers?|live|versions?|ver\\.?|edit|mix|remaster(?:ed)?|tribute|lullab(?:y|ies)|piano|acoustic|unplugged|demo|reprise|rework|rendition|orchestral|originally performed|made famous|in the style|performed by|medley|radio|extended|inst\\.?|session|sessions|remake|re-?record(?:ed)?|bossa|cappella|ost'),
  '커버|라이브|버전|어쿠스틱|ライブ|バージョン|カバー',
].join('|'), 'iu');

/** Words of a title that are fine even in brackets, so they are not counted. */
const HARMLESS = /^(?:remaster(?:ed)?(?: \d{4})?|\d{4} remaster(?:ed)?|ost|radio|extended|session|sessions|demo|bossa)$/iu;

const BRACKET = /[([{（【［《「『]([^)\]}）】］》」』]*)/gu;
const DASH_TAIL = /\s[-–—‐‑]\s*(.*)$|[-–—]\s+(.*)$/u;

const ARTIST_VARIANT = new RegExp(boundary('karaoke|kidz bop|lullab(?:y|ies)|tribute|renditions?|nightcore|8[ -]?bit|string quartet|music box|rockabye baby|piano tribute|instrumentals?'), 'iu');

const wordsOf = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word !== ''));

/** The part of a title inside brackets or after a dash: where "cover" or "live" tells it is not the song itself. */
function sideParts(title: string) {
  const parts: string[] = [];
  for (const match of title.matchAll(BRACKET)) parts.push(match[1]!);
  const tail = DASH_TAIL.exec(title);
  if (tail) parts.push(tail[1] ?? tail[2] ?? '');
  return parts.filter((part) => part.trim() !== '');
}

/** Does the title look like a cover, remix, mashup, karaoke, live version ...? Words the query itself holds do not count. */
export function isVariantTitle(title: string, query = ''): boolean {
  const normal = title.normalize('NFKC');
  const asked = query.normalize('NFKC').toLowerCase();
  const counts = (word: string) => !asked.includes(word.toLowerCase().replace(/\.$/, ''));
  // A title that is only the keyword ("Remix", "Live") is the name of a song.
  if (wordsOf(normal).size < 2) return false;
  for (const match of normal.matchAll(new RegExp(STRONG.source, 'giu'))) if (counts(match[0])) return true;
  for (const part of sideParts(normal)) {
    if (HARMLESS.test(part.trim())) continue;
    for (const match of part.matchAll(new RegExp(WEAK.source, 'giu'))) if (counts(match[0])) return true;
  }
  return false;
}

/** A credit such as "Karaoke Hits", "Lullaby Renditions of ...": songs of it are not the songs themselves. */
export function isVariantArtist(artist: string, query = ''): boolean {
  const match = ARTIST_VARIANT.exec(artist.normalize('NFKC'));
  return match !== null && !query.toLowerCase().includes(match[0].toLowerCase());
}

/** Title or artist credit marks the song as a variant. */
export const isVariantSong = (song: { title: string; artist: string }, query = '') =>
  isVariantTitle(song.title, query) || isVariantArtist(song.artist, query);

const BRACKETED_PLACEHOLDERS = new Set(['unknown', 'no artist', 'anonymous', 'data', 'dialogue', 'traditional', 'various artists']);
const PLAIN_PLACEHOLDERS = new Set(['various artists', 'various', 'unknown artist', 'no artist', 'v.a.', 'v.a']);

/** MusicBrainz special-purpose artists: [unknown], [no artist], Various Artists ... They are no artists to recommend or search for. */
export function isPlaceholderArtist(name: string): boolean {
  const clean = name.normalize('NFKC').trim().toLowerCase();
  const inner = /^\[\s*(.*?)\s*\]$/u.exec(clean);
  if (inner) return BRACKETED_PLACEHOLDERS.has(inner[1]!);
  return PLAIN_PLACEHOLDERS.has(clean);
}
