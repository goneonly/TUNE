import type { ApiMetadata, SimilarRow } from './select.mjs';

export interface FoundSong { id: string; title: string; artist: string }

export const ALGORITHM: string;
export function writeAtomically(path: string, text: string): Promise<void>;
export function createClient(cacheDir: string): {
  lookup(artist: string, title: string): Promise<FoundSong | null>;
  lookupAll(pairs: readonly (readonly [string, string])[]): Promise<(FoundSong | null)[]>;
  tagged(tag: string, page?: number): Promise<(FoundSong & { share: number })[]>;
  popularity(ids: readonly string[]): Promise<Map<string, number>>;
  search(query: string): Promise<FoundSong[]>;
  similar(id: string): Promise<SimilarRow[]>;
  metadata(ids: string[]): Promise<Map<string, ApiMetadata | null>>;
  requestCount(): number;
};
