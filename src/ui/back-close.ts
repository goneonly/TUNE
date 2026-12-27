/**
 * The browser's back button closes a view that covers the whole page (최종 선택) instead of leaving the app: while the view is open there is
 * one history entry more. Closing it in another way takes that entry back out, and so does the first start after a reload.
 */
export interface BackClose {
  /** The view was opened. */
  opened(): void;
  /** The view was closed, by whatever. */
  closed(): void;
}

/** `open` is asked when the person goes forward to the entry again; false when the view cannot be opened now. */
export function createBackClose(name: string, { isOpen, open, close }: { isOpen: () => boolean; open: () => boolean; close: () => void }): BackClose {
  const isOurs = () => (history.state as { view?: unknown } | null)?.view === name;
  /** Our own step back is on its way; browsers take it later than this code runs. */
  let leaving = false;
  const leave = () => {
    leaving = true;
    history.back();
  };

  window.addEventListener('popstate', () => {
    if (leaving) {
      leaving = false;
      // Opened again before the step back had been taken.
      if (isOpen()) history.pushState({ view: name }, '');
      return;
    }
    if (!isOurs()) {
      if (isOpen()) close();
    } else if (!isOpen() && !open()) leave();
  });
  // A reload keeps the entry but not the view.
  if (isOurs()) leave();

  return {
    opened(): void {
      if (!leaving && !isOurs()) history.pushState({ view: name }, '');
    },
    closed(): void {
      if (!leaving && isOurs()) leave();
    },
  };
}
