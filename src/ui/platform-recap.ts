/** What the recap window shows while a platform is connected: its period, its recap, and asking for a new one (docs/impl/v2/2-platform-recap.md). */
import { isAbort, toApiError } from '../api/client';
import type { Api, PlatformRecap, RecapAnswer, RecapPeriod } from '../api/types';
import { isFresh, readRecaps, writeRecap, type Account } from './recap-store';

export interface PlatformView {
  /** Name of the platform, for the texts. */
  name: string;
  period: RecapPeriod;
  /** The recap to show, null while there is none for this period; `at`: when it came. */
  shown: { at: number; recap: PlatformRecap } | null;
  /** How far the counting is, null when nothing is asked for. */
  progress: Exclude<RecapAnswer, { done: true }> | null;
  /** Why there is no newer one, to show with '다시 시도'. */
  error: string | null;
}

export interface PlatformRecapOptions {
  /** The connected account, null when there is none (or the server cannot do this): then the recap counts this app's listens. */
  account: () => (Account & { name: string }) | null;
  ask: NonNullable<Api['platformRecap']>;
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Called when the view changed. */
  onChange: () => void;
}

export function createPlatformRecap({ account, ask, storage, onChange }: PlatformRecapOptions) {
  let period: RecapPeriod = 'year';
  let progress: PlatformView['progress'] = null;
  let error: string | null = null;
  let controller: AbortController | null = null;
  /** The last answer, for a browser that refuses to store it. */
  let last: PlatformView['shown'] = null;

  const stored = () => {
    const user = account();
    return user ? readRecaps(storage, user)[period] ?? null : null;
  };

  function stop(): void {
    controller?.abort();
    controller = null;
    progress = null;
  }

  /** Asks until the recap is there: the server answers each question within about a second. */
  async function load(): Promise<void> {
    const user = account();
    if (!user) return;
    stop();
    error = null;
    const mine = (controller = new AbortController());
    progress = { done: false, step: 'stats', counted: 0 };
    onChange();
    try {
      for (;;) {
        const answer = await ask({ platform: user.platform, user: user.user, period }, mine.signal);
        if (mine !== controller) return;
        if (answer.done) {
          last = { at: Date.now(), recap: answer.recap };
          writeRecap(storage, { platform: user.platform, user: user.user }, last);
          break;
        }
        progress = answer;
        onChange();
      }
    } catch (reason) {
      if (mine !== controller || isAbort(reason)) return;
      error = toApiError(reason).message;
    }
    controller = null;
    progress = null;
    onChange();
  }

  return {
    view(): PlatformView | null {
      const user = account();
      if (!user) return null;
      const shown = stored() ?? (last?.recap.period === period ? last : null);
      return { name: user.name, period, shown, progress, error };
    },
    /** The window opened or the period changed: asks only when what is stored is missing or old. */
    open(next: RecapPeriod = period): void {
      stop();
      period = next;
      error = null;
      const now = stored();
      if (now && isFresh(now)) onChange();
      else void load();
    },
    /** '새로 받기' and '다시 시도'. */
    load: () => void load(),
    /** The window closed: nothing more is asked for. */
    stop,
    /** The account is gone or another one: nothing of it is left here either. */
    forget(): void {
      stop();
      last = null;
      error = null;
      period = 'year';
    },
  };
}
export type PlatformRecapSource = ReturnType<typeof createPlatformRecap>;
