/**
 * Where a song opens when its card is pressed: the music platform chosen in the profile menu.
 * Only YouTube works for now; the others are shown greyed out (docs/backlog.md).
 * The link is built from the title and the main artist only, and opens only when the user presses a card.
 */
export type PlatformId = 'youtube' | 'apple-music' | 'spotify' | 'youtube-music' | 'melon' | 'genie' | 'flo' | 'bugs';

export interface MusicPlatform {
  id: PlatformId;
  name: string;
  /** 1-2 letters for the placeholder icon. No brand logos. */
  mark: string;
  /** False: shown greyed out and cannot be chosen yet. */
  available: boolean;
}

export const MUSIC_PLATFORMS: readonly MusicPlatform[] = [
  { id: 'youtube', name: 'YouTube', mark: 'YT', available: true },
  { id: 'apple-music', name: 'Apple Music', mark: 'AM', available: false },
  { id: 'spotify', name: 'Spotify', mark: 'S', available: false },
  { id: 'youtube-music', name: 'YouTube Music', mark: 'YM', available: false },
  { id: 'melon', name: '멜론', mark: '멜', available: false },
  { id: 'genie', name: '지니', mark: '지', available: false },
  { id: 'flo', name: 'FLO', mark: 'F', available: false },
  { id: 'bugs', name: '벅스', mark: '벅', available: false },
];

export const DEFAULT_PLATFORM: PlatformId = 'youtube';

/** A stored value that is not an available platform falls back to the default. */
export function cleanPlatform(value: unknown): PlatformId {
  const found = MUSIC_PLATFORMS.find((p) => p.id === value);
  return found?.available ? found.id : DEFAULT_PLATFORM;
}

/** The page that plays or finds the song on the platform, or null when the platform is not available. */
export function songUrl(song: { title: string; artist: string }, platform: PlatformId): string | null {
  if (platform !== 'youtube') return null;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song.artist} ${song.title}`)}`;
}
