/**
 * The notice with 되돌리기 (design doc 23). Every offer lasts five seconds from its own start. The newest one shows; when it is used,
 * the one before it shows again for what is left of its time. An offer whose matter is over meanwhile is passed over.
 */
export const UNDO_MS = 5000;
/** An offer that waits for its result with the person lasts at most this long. */
export const UNDO_MAX_MS = 30_000;

interface Offer {
  message: string; undo: () => void; valid: () => boolean; start: number; until: number;
  /** Its result is still being looked for: its five seconds begin when that is on the screen. null: it does not wait for anything. */
  held: boolean | null;
}

export interface OffersOptions {
  /** keep: the button does not close the notice by itself. */
  show: (message: string, onAction: (() => void) | null, label: string, keep: boolean) => void;
  hide: () => void;
  label: string;
  /** An offer was used and an earlier one shows now. */
  onNext: (message: string) => void;
  /** New recommendations are being looked for. */
  waiting: () => boolean;
}

export function createOffers({ show, hide, label, onNext, waiting }: OffersOptions) {
  let offers: Offer[] = [];
  /** null: nothing shows; 'message': a message that is no offer. */
  let shown: Offer | 'message' | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** A message that asks for something: it comes back when the offers that took its place are over. */
  let lasting: (() => void) | null = null;

  /** Keeps the offers alive that wait for new recommendations, and starts their five seconds when these have come. */
  function follow(now: number): void {
    const wait = waiting();
    for (const offer of offers) {
      if (offer.held === null || (!wait && !offer.held)) continue;
      const last = offer.start + UNDO_MAX_MS;
      offer.until = wait ? last : Math.min(last, Math.max(offer.start, now) + UNDO_MS);
      offer.held = wait;
    }
  }

  /** Shows what has to show now. Cheap when nothing changed. */
  function refresh(): void {
    if (shown === 'message') return follow(performance.now());
    const now = performance.now();
    follow(now);
    offers = offers.filter((offer) => offer.until > now);
    const next = offers.filter((offer) => offer.valid()).at(-1) ?? null;
    if (next === null && lasting) return lasting();
    if (next === shown && next === null) return;
    clearTimeout(timer);
    if (next) timer = setTimeout(refresh, Math.max(1, next.until - now));
    if (next === shown) return;
    shown = next;
    if (next) show(next.message, () => use(next), label, true);
    else hide();
  }

  function use(offer: Offer): void {
    offers = offers.filter((other) => other !== offer);
    offer.undo();
    refresh();
    if (shown && shown !== 'message') onNext(shown.message);
  }

  return {
    refresh,
    /**
     * valid: false once there is nothing to take back any more, for example because another tab did it.
     * waits: new recommendations are looked for because of it; it stays until they have been on the screen for five seconds.
     */
    add(message: string, undo: () => void, { valid = () => true, waits = false }: { valid?: () => boolean; waits?: boolean } = {}): void {
      const start = performance.now();
      offers.push({ message, undo, valid, start, until: start + UNDO_MS, held: waits ? false : null });
      if (shown === 'message') shown = null;
      refresh();
    },
    /** A message that is no offer; it stays until it is closed or a new offer comes. */
    message(text: string, action: string, onAction: (() => void) | null, lasts = false): void {
      clearTimeout(timer);
      lasting = lasts ? () => this.message(text, action, onAction, true) : null;
      shown = 'message';
      show(text, onAction, action, false);
    },
    /** The message is closed: an offer that still lasts shows again. */
    closed(): void {
      lasting = null;
      hide();
      shown = null;
      refresh();
    },
    /** What a lasting message asked for is settled. */
    settled(): void {
      if (!lasting) return;
      if (shown === 'message') this.closed();
      else lasting = null;
    },
    clear(): void {
      offers = [];
      lasting = null;
      clearTimeout(timer);
      shown = null;
      hide();
    },
  };
}
