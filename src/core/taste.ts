// Sign-up taste: onboarding docs chapter 4, steps 1 - 3.
import { GENRES, MAX_ARTISTS, eraOf } from './genres.ts';
import type { GenreId } from './genres.ts';
import type { Graph } from './graph.ts';
import { byValueThenId } from './order.ts';
import { chosenSmall, SMALL_GENRES, smallShare } from './small-genres.ts';
import { cosine } from './tags.ts';
import type { TagVector } from './tags.ts';
import type { ArtistId, Song, Taste, TasteSong } from './types.ts';

const ERA_BONUS = 0.5;
const TASTE_SONGS = 12;
const PER_ARTIST = 2;
/** A genre is named for a song when it matters at least half as much as the song's best genre. */
const GENRE_CUTOFF = 0.5;
/** Below this fit a genre is too weak a reason: one stray tag must not make a pop song "jazz". */
const MIN_GENRE_FIT = 0.2;

/** Every tag of a genre counts the same. */
const GENRE_VECTORS = new Map<GenreId, TagVector>(
  GENRES.map(({ id, tags }) => [id, new Map(tags.map((tag) => [tag, 1 / Math.sqrt(tags.length)]))]));

/**
 * How much a chosen small genre adds to the taste, for a strength of 1; a tag of a big genre has about 0.3. Measured over all 61
 * (docs/impl/v3/b-small-genre-pool.md), like SMALL_BONUS.
 */
const SMALL_LIFT = 3;
/** A song whose most used tag is a chosen small genre fits 1 + this times as well: a rare tag from one person looks as strong as one from many. */
const SMALL_BONUS = 4;

/** Step 1. Follows the order of GENRES, so the order of the answers never matters. `small`: chosen small genres (small-genres.ts). */
export function tasteVector(genres: Taste['genres'], small: Taste['small'] = []): TagVector {
  const vector = new Map<string, number>();
  for (const [id, unit] of GENRE_VECTORS) {
    const strength = genres[id] ?? 0;
    if (strength > 0) for (const [tag, x] of unit) vector.set(tag, (vector.get(tag) ?? 0) + strength * x);
  }
  for (const { id, parents } of small.length ? SMALL_GENRES : []) {
    const strength = Math.max(...parents.map((big) => genres[big] ?? 0));
    if (strength > 0 && small.includes(id)) vector.set(id, (vector.get(id) ?? 0) + strength * SMALL_LIFT);
  }
  return vector;
}

export const genreFit = (id: GenreId, vector: TagVector) => cosine(GENRE_VECTORS.get(id)!, vector);

/** K-pop groups sing in Japanese too, and one person tags such a song "j-pop": among K-pop songs that rare tag would win. It stays K-pop. */
const isKpop = (vector: TagVector) => vector.has('k-pop') || vector.has('kpop');

/** Genres that a song (or an artist) belongs to, best first. An empty vector gives []. */
export function genresOf(vector: TagVector): GenreId[] {
  const fits = GENRES
    .filter(({ id }) => id !== 'jpop' || !isKpop(vector))
    .map(({ id }) => ({ id, fit: genreFit(id, vector) }))
    .filter(({ fit }) => fit > 0)
    .sort((a, b) => byValueThenId(a.fit, a.id, b.fit, b.id));
  return fits.filter(({ fit }) => fit >= GENRE_CUTOFF * fits[0]!.fit).map(({ id }) => id);
}

/** A song that counts as one of the genre for the categories: the genre is among its own, and no stray tag (MIN_GENRE_FIT). */
export const inGenre = (id: GenreId, vector: TagVector) => genresOf(vector).includes(id) && genreFit(id, vector) >= MIN_GENRE_FIT;

/**
 * Steps 2 and 3: a song for every chosen artist, then one for every chosen genre that is still missing,
 * then the best scores up to 12. The result lists songs of chosen artists first, then by score.
 */
export function pickTasteSongs(graph: Graph, songs: ReadonlyMap<string, Song>, taste: Taste): TasteSong[] {
  const wanted = tasteVector(taste.genres, taste.small);
  // Genres liked most come first, otherwise in the order of GENRES.
  const chosen = GENRES.map(({ id }) => id).filter((id) => (taste.genres[id] ?? 0) > 0)
    .sort((a, b) => taste.genres[b]! - taste.genres[a]!);
  const small = chosenSmall(taste);
  const scored = graph.ids.map((id, i) => {
    const song = songs.get(id)!;
    const artistId = song.artists[0]!.id; // the main artist: what the per-artist limit counts
    const tags = graph.vectors[i]!;
    const fit = cosine(wanted, tags);
    const era = eraOf(song.releaseDate);
    // The era only strengthens a genre match, so it is no reason on its own.
    const eraMatch = fit > 0 && era !== null && taste.eras.includes(era);
    // The strongest chosen artist among all credited ones (the first wins a tie), so IU's featured songs count too.
    let liked = 0;
    let likedArtist: { id: ArtistId; name: string } | null = null;
    for (const credit of song.artists) {
      const strength = Object.hasOwn(taste.artists, credit.id) ? taste.artists[credit.id]! : 0;
      if (strength > liked) [liked, likedArtist] = [strength, credit];
    }
    return {
      id, artistId, likedArtist, tags, liked, genres: genresOf(tags), era: eraMatch ? era : null,
      score: fit * (eraMatch ? 1 + ERA_BONUS : 1) * (1 + SMALL_BONUS * Math.max(0, ...small.map((x) => smallShare(song.tags, x)))) + liked,
    };
  }).filter((s) => s.score > 0).sort((a, b) => byValueThenId(a.score, a.id, b.score, b.id));

  const picked: typeof scored = [];
  const canTake = (s: (typeof scored)[number]) =>
    !picked.includes(s) && picked.filter((p) => p.artistId === s.artistId).length < PER_ARTIST;

  // One song for every chosen artist id, counted by the artist that makes the song liked.
  for (const s of scored) {
    if (picked.length < MAX_ARTISTS && s.liked > 0 && !picked.some((p) => p.likedArtist?.id === s.likedArtist?.id)) {
      picked.push(s);
    }
  }
  for (const id of chosen) {
    if (picked.some((p) => p.genres.includes(id))) continue;
    const [best] = scored.filter((s) => s.genres.includes(id) && canTake(s))
      .sort((a, b) => byValueThenId(genreFit(id, a.tags), a.id, genreFit(id, b.tags), b.id));
    if (best) picked.push(best);
  }
  // Rather fewer songs than one whose reason nobody would believe.
  const isTypical = (s: (typeof scored)[number]) =>
    s.liked > 0 || s.genres.some((id) => chosen.includes(id) && genreFit(id, s.tags) >= MIN_GENRE_FIT);
  for (const s of scored) if (picked.length < TASTE_SONGS && isTypical(s) && canTake(s)) picked.push(s);

  /** The song's own genres that were chosen. Can be empty for a song of a chosen artist. */
  const reasonsFor = (s: (typeof scored)[number]) => s.genres.filter((id) => chosen.includes(id));

  const total = picked.reduce((sum, s) => sum + s.score, 0);
  return picked
    .sort((a, b) => Number(b.liked > 0) - Number(a.liked > 0) || byValueThenId(a.score, a.id, b.score, b.id))
    .map((s) => ({
      id: s.id, score: s.score, share: s.score / total,
      reasons: { genres: reasonsFor(s), artist: s.likedArtist?.name ?? null, era: s.era },
    }));
}
