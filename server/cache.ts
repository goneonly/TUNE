// The size of the cache and how well it serves (design doc 4.3): hit counters, the caps, and the removal of the least
// recently used songs. Removing never breaks anything: a removed song is fetched again when it is needed.
import { CACHE } from './config.ts';
import type { Db } from './db.ts';

/** What the counters are kept for. */
export const CACHE_AREAS = ['lists', 'songs', 'listens', 'artistSongs', 'similarArtists', 'search', 'previews', 'covers'] as const;
export type CacheArea = (typeof CACHE_AREAS)[number];

/**
 * hit: fresh and stored. stale: stored but old, answered at once while a refresh runs in the background.
 * miss: not stored (or old and it had to be fetched before answering).
 */
export interface AreaCounts { hit: number; stale: number; miss: number }

export interface CacheStats {
  hit(area: CacheArea, n?: number): void;
  stale(area: CacheArea, n?: number): void;
  miss(area: CacheArea, n?: number): void;
  /** A background refresh started. */
  refresh(area: CacheArea, n?: number): void;
  read(): Record<CacheArea, AreaCounts & { refresh: number; hitRate: number | null }>;
}

export function createStats(): CacheStats {
  const counts = new Map<CacheArea, AreaCounts & { refresh: number }>(
    CACHE_AREAS.map((area) => [area, { hit: 0, stale: 0, miss: 0, refresh: 0 }]));
  const add = (key: 'hit' | 'stale' | 'miss' | 'refresh') => (area: CacheArea, n = 1) => { counts.get(area)![key] += n; };
  return {
    hit: add('hit'), stale: add('stale'), miss: add('miss'), refresh: add('refresh'),
    read() {
      const result = {} as ReturnType<CacheStats['read']>;
      for (const [area, c] of counts) {
        const asked = c.hit + c.stale + c.miss;
        // Stale answers count as hits: the caller did not wait for an outside service.
        result[area] = { ...c, hitRate: asked === 0 ? null : Math.round(((c.hit + c.stale) / asked) * 1000) / 1000 };
      }
      return result;
    },
  };
}

/** What the cover service tells about its folder (server/covers.ts). */
export interface CoverUsage { files: number; bytes: number; capBytes: number; evicted: number }

export interface CacheReport {
  db: { bytes: number; capBytes: number; evictedSongs: number; evictedArtists: number } & ReturnType<Db['counts']>;
  covers: CoverUsage | null;
  counts: ReturnType<CacheStats['read']>;
  /** When the counters started (server start), epoch ms. */
  since: number;
}

export interface CacheKeeperOptions {
  db: Db;
  stats: CacheStats;
  /** The cap of the SQLite file, in bytes (config.ts cacheLimits). */
  dbBytes: number;
  /** Songs never removed: the shipped songs and the songs that stand for a genre. */
  keep?: Iterable<string>;
  covers?: { usage(): CoverUsage; evict?(): number };
  now?: () => number;
  log?: (line: string) => void;
}

export interface CacheKeeper {
  /** Writes down the access times and removes songs while the store is over its cap. Returns how many songs went. */
  check(): number;
  report(): CacheReport;
  /** One line for the server log: sizes, counts and hit rates. */
  summary(): string;
  /** Runs check() every CACHE.checkMs. Returns a function that stops it. */
  start(intervalMs?: number): () => void;
}

const BATCH = 500;
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)}MB`;

export function createCacheKeeper({ db, stats, dbBytes, keep = [], covers, now = Date.now, log = () => {} }: CacheKeeperOptions): CacheKeeper {
  const kept = new Set(keep);
  const since = now();
  let evictedSongs = 0;
  let evictedArtists = 0;

  function check(): number {
    const at = now();
    db.flushTouches(at);
    db.purgeSearches(at - CACHE.searchKeepMs);
    let removed = 0;
    if (db.usedBytes() > dbBytes) {
      const target = dbBytes * CACHE.keepRatio;
      const before = db.usedBytes();
      for (;;) {
        const gone = db.evictSongs(BATCH, at - CACHE.recentMs, kept);
        removed += gone.songs;
        evictedSongs += gone.songs;
        evictedArtists += gone.artists;
        db.shrink();
        if (gone.songs === 0 || db.usedBytes() <= target) break;
      }
      const after = db.usedBytes();
      log(`캐시 정리: 노래 ${removed}곡을 지웠어요 (${mb(before)} → ${mb(after)}, 상한 ${mb(dbBytes)})`);
      if (after > dbBytes) log('캐시 정리: 최근에 쓴 노래와 기본 노래만 남아 상한 아래로 줄이지 못했어요.');
    }
    covers?.evict?.();
    return removed;
  }

  function report(): CacheReport {
    return {
      db: { bytes: db.usedBytes(), capBytes: dbBytes, evictedSongs, evictedArtists, ...db.counts() },
      covers: covers?.usage() ?? null,
      counts: stats.read(),
      since,
    };
  }

  function summary(): string {
    const r = report();
    const rates = CACHE_AREAS.map((area) => [area, r.counts[area].hitRate] as const).filter(([, rate]) => rate !== null)
      .map(([area, rate]) => `${area} ${Math.round(rate! * 100)}%`);
    return `캐시: DB ${mb(r.db.bytes)}/${mb(r.db.capBytes)} (노래 ${r.db.songs}곡, 유사곡 목록 ${r.db.lists}개, 가수 ${r.db.artists}명, 검색 ${r.db.searches}개)`
      + (r.covers ? `, 표지 ${r.covers.files}개 ${mb(r.covers.bytes)}/${mb(r.covers.capBytes)}` : '')
      + (rates.length > 0 ? `, 적중률 ${rates.join(' · ')}` : '');
  }

  function start(intervalMs: number = CACHE.checkMs) {
    const timer = setInterval(() => {
      try { check(); } catch (error) { log(`캐시 정리 실패: ${error instanceof Error ? error.message : 'error'}`); }
    }, intervalMs);
    timer.unref();
    return () => clearInterval(timer);
  }

  return { check, report, summary, start };
}
