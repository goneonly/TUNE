// Test helper: the main artists of a dataset, most songs first, then by name (the order the sign-up screen once used).
import type { Dataset } from '../src/core';

export interface MainArtist { id: string; name: string; songCount: number }

export function mainArtists(dataset: Dataset): MainArtist[] {
  const byId = new Map<string, MainArtist>();
  for (const { artists: [main] } of dataset.nodes) {
    const entry = byId.get(main!.id) ?? { ...main!, songCount: 0 };
    entry.songCount++;
    byId.set(main!.id, entry);
  }
  return [...byId.values()].sort((a, b) => b.songCount - a.songCount || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
