import type { CoListen, Tag } from '../src/core/types';

export interface ApiTag { tag: string; count: number; genre_mbid?: string }
export interface ApiMetadata {
  recording: { name: string; first_release_date?: string; length?: number; rels?: unknown[] };
  artist: { name: string; artists: { artist_mbid: string; name: string; area?: string }[] };
  tag: { recording?: ApiTag[]; artist?: ApiTag[]; release_group?: ApiTag[] };
  release?: { name?: string; year?: number; caa_release_mbid?: string; caa_id?: number; release_group_mbid?: string };
}
export interface SimilarRow { id: string; score: number }

export const MAX_PER_ARTIST: number;
export const MAX_TAGS: number;
export function plain(text: string): string;
export function plainTitle(title: string): string;
export function mainArtist(credit: string): string;
export function regionOf(meta: ApiMetadata): 'KR' | 'OTHER';
export function growSelection(options: {
  seeds: string[];
  reserved?: string[];
  banned?: Set<string>;
  size: number;
  similar(id: string): Promise<SimilarRow[]>;
  metadata(ids: string[]): Promise<Map<string, ApiMetadata | null>>;
  onPick?(pick: { id: string; meta: ApiMetadata; count: number }): void;
}): Promise<string[]>;
export function chooseTags(metadataById: Map<string, ApiMetadata>): Map<string, Tag[]>;
export function collectEdges(ids: string[], similar: (id: string) => Promise<SimilarRow[]>): Promise<CoListen[]>;
