import type { Dataset } from '../src/core/types.ts';

/** The collected file always has its meta block. */
export type CollectedDataset = Dataset & { meta: NonNullable<Dataset['meta']> };

export const MIN_KR_SONGS: number;
export const MIN_CROSS_LINES: number;
export function validateDataset(dataset: CollectedDataset): string[];
