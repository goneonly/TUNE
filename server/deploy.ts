// What differs when the server runs on the internet instead of on one's own computer (docs/deploy.md).
// Nothing here applies to `npm run dev` and `npm start` at home: there the server answers this computer only.
import type { IncomingMessage } from 'node:http';
import { isIPv6 } from 'node:net';

export interface Site {
  /** On the internet: other people's computers may connect. */
  open: boolean;
  /** Names the site is called by (without port); empty at home. */
  hosts: ReadonlySet<string>;
  /** Address to listen on. */
  listen: string;
  /** Where the store and the covers are kept; undefined for the usual .data folder. */
  dataDir?: string;
  /** Whether songs can be played for 10 seconds. */
  previews: boolean;
}

type Env = Readonly<Record<string, string | undefined>>;
const HOST_NAME = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/**
 * PUBLIC_HOST (names, separated by commas) or Railway's own variables open the server; nothing else does.
 * On Railway without a name yet (the first start, before a domain is made) it runs and answers the health check only.
 */
export function readSite(env: Env, dev: boolean): Site {
  const names = [...(env.PUBLIC_HOST ?? '').split(','), env.RAILWAY_PUBLIC_DOMAIN ?? '']
    .map((name) => name.trim().toLowerCase()).filter((name) => HOST_NAME.test(name));
  const open = !dev && (names.length > 0 || Boolean(env.RAILWAY_PROJECT_ID));
  const dataDir = env.DATA_DIR || (open ? env.RAILWAY_VOLUME_MOUNT_PATH : undefined) || undefined;
  return {
    open, hosts: new Set(open ? names : []), listen: open ? '0.0.0.0' : '127.0.0.1', dataDir,
    // The play bar meets Apple's conditions for previews (docs/deploy.md). This turns them off without a new version, should Apple ask.
    previews: env.PREVIEWS !== 'off',
  };
}

export const HOME: Site = { open: false, hosts: new Set(), listen: '127.0.0.1', previews: true };

/** Smaller caps that fit a volume of 0.5 GB, for a site that sets none itself. */
export const SMALL_CACHE = { CACHE_DB_MB: '150', CACHE_COVERS_MB: '200' } as const;

/**
 * Who is asking, for counting only; never stored or logged. Behind Railway's proxy the connection is the proxy's,
 * and X-Real-IP has the visitor's address. One home has a whole /64 of IPv6 addresses, so those count as one.
 */
export function visitorOf(req: Pick<IncomingMessage, 'headers' | 'socket'>): string {
  const header = req.headers['x-real-ip'];
  const address = (typeof header === 'string' && header.trim() ? header.trim() : req.socket?.remoteAddress ?? '').slice(0, 64);
  if (!isIPv6(address) || address.toLowerCase().startsWith('::ffff:')) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':');
}

export type Kind = 'look' | 'ask' | 'pool' | 'likely' | 'connect' | 'recap' | 'cover';
/**
 * Requests of one visitor: so many at once (`burst`), and so many a minute in the long run. A class behind one school
 * address shares them, so they are far above what one person does; they stop a script, not a quick hand. The outside services are kept safe by the line in upstream.ts, not by these.
 */
export const VISITOR_LIMITS: Readonly<Record<Kind, { burst: number; perMinute: number }>> = {
  look: { burst: 120, perMinute: 300 }, // answered from the store: typing, artists at sign-up
  ask: { burst: 120, perMinute: 240 }, // may ask an outside service
  pool: { burst: 60, perMinute: 180 },
  likely: { burst: 20, perMinute: 30 }, // up to LIKELY_REQUESTS questions each
  connect: { burst: 10, perMinute: 10 },
  recap: { burst: 60, perMinute: 120 }, // the screen asks once a second while it waits
  cover: { burst: 600, perMinute: 1200 },
};
/** All visitors together, as a multiple of one visitor's limit: also holds when somebody makes up addresses. */
export const EVERYBODY = 10;
const MAX_VISITORS = 10_000;

export interface Limiter {
  /** 0 when the request may go on, otherwise the seconds to wait. */
  take(visitor: string, kind: Kind): number;
}

export function createLimiter(now: () => number = Date.now): Limiter {
  const buckets = new Map<string, { left: number; at: number }>();
  const look = (key: string, burst: number, perMinute: number) => {
    const t = now();
    const old = buckets.get(key);
    const left = old ? Math.min(burst, old.left + ((t - old.at) / 60_000) * perMinute) : burst;
    return { key, left, at: t, wait: left >= 1 ? 0 : Math.ceil(((1 - left) / perMinute) * 60) };
  };
  return {
    take(visitor, kind) {
      const { burst, perMinute } = VISITOR_LIMITS[kind];
      const both = [look(`${kind} ${visitor}`, burst, perMinute), look(`${kind} *`, burst * EVERYBODY, perMinute * EVERYBODY)];
      const wait = Math.max(...both.map((bucket) => bucket.wait));
      if (wait > 0) return wait;
      for (const { key, left, at } of both) {
        // Deleted first: the map stays in the order of the last use, so the longest unused go first.
        buckets.delete(key);
        buckets.set(key, { left: left - 1, at });
      }
      for (const key of buckets.keys()) {
        if (buckets.size <= MAX_VISITORS) break;
        buckets.delete(key);
      }
      return 0;
    },
  };
}

/** Work for what somebody may press next is done only while nobody else has asked for anything for this long. */
export const ALONE_MS = 10_000;

export interface Company {
  /** This visitor asks for something that may need an outside service. True when it is another one than the last time. */
  came(visitor: string): boolean;
  /** Nobody but this visitor has asked for ALONE_MS. */
  alone(visitor: string): boolean;
}

/** Who asked last, and who last before them: in memory, two addresses at most, like the limiter for counting only. */
export function createCompany(now: () => number = Date.now): Company {
  let last: { visitor: string; at: number } | undefined;
  let before: { visitor: string; at: number } | undefined;
  return {
    came(visitor) {
      const other = last !== undefined && last.visitor !== visitor;
      if (other) before = last;
      last = { visitor, at: now() };
      return other;
    },
    alone(visitor) {
      const other = last?.visitor === visitor ? before : last;
      return !other || now() - other.at >= ALONE_MS;
    },
  };
}

/** Sent with every answer of an open site. Audio comes from Apple's servers, when previews are on; everything else from here. */
export const SITE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': [
    "default-src 'self'", "img-src 'self' data:", "style-src 'self' 'unsafe-inline'", 'media-src https://*.apple.com https://*.mzstatic.com',
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  'Strict-Transport-Security': 'max-age=31536000',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
