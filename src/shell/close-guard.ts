// Holding a window's close until the page has saved the game. No Electron here, so that
// the deciding can be tested.

/** How long the page has to answer. A page that never does must not keep the window open. */
export const CLOSE_LIMIT_MS = 3000;

export interface CloseGuardHost {
  /** Asks the page to save and answer. */
  ask(): void;
  /** Closes the window; the guard will not hold it this time. */
  close(): void;
  /** Calls `then` after `ms`, unless what it returns is called first. */
  after(ms: number, then: () => void): () => void;
}

export function createCloseGuard(host: CloseGuardHost) {
  let state: 'open' | 'asking' | 'closing' = 'open';
  let stop = () => {};
  const finish = () => {
    stop();
    state = 'closing';
    host.close();
  };
  return {
    /** The window has been asked to close. True to hold it open for now. */
    requested(): boolean {
      if (state === 'open') {
        state = 'asking';
        stop = host.after(CLOSE_LIMIT_MS, finish);
        host.ask();
        return true;
      }
      // Asked a second time, or closing of our own accord: let it go.
      stop();
      state = 'closing';
      return false;
    },
    /** The page has answered. Nothing comes of it unless it was asked. */
    answered(): void {
      if (state === 'asking') finish();
    },
  };
}
