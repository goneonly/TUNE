import type { ApiMetadata, SimilarRow } from './select.mjs';

export interface FoundSong { id: string; title: string; artist: string }

export const ALGORITHM: string;
export function writeAtomically(path: string, text: string): Promise<void>;
export function createClient(cacheDir: string): {
  lookup(artist: string, title: string): Promise<FoundSong | null>;
  search(query: string): Promise<FoundSong[]>;
  similar(id: string): Promise<SimilarRow[]>;
  metadata(ids: string[]): Promise<Map<string, ApiMetadata | null>>;
  requestCount(): number;
};
