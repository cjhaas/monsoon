// Saves written one at a time to each slot. A request made while its slot is being written
// waits, and only the newest of those waiting is written.

export type WriteResult = { ok: true } | { ok: false; reason: string };

/** Electron wraps what the main process threw in words of its own. */
export function plainReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']*': /, '').replace(/^\w*Error: /, '');
}

interface Waiting {
  text: string;
  done: ((result: WriteResult) => void)[];
}

export function createWriteQueue(write: (slot: string, text: string) => Promise<void>) {
  /** A slot being written is here; what waits behind it, if anything, is its value. */
  const busy = new Map<string, Waiting | null>();
  let idlers: (() => void)[] = [];

  async function run(slot: string, first: Waiting): Promise<void> {
    let next: Waiting | null = first;
    while (next !== null) {
      const { text, done }: Waiting = next;
      busy.set(slot, null);
      let result: WriteResult;
      try {
        await write(slot, text);
        result = { ok: true };
      } catch (error) {
        result = { ok: false, reason: plainReason(error) };
      }
      done.forEach((each) => each(result));
      next = busy.get(slot) ?? null;
    }
    busy.delete(slot);
    if (busy.size === 0) {
      idlers.forEach((each) => each());
      idlers = [];
    }
  }

  return {
    /** Resolves when this text, or a newer one for the slot, has been written or refused. */
    save(slot: string, text: string): Promise<WriteResult> {
      return new Promise((done) => {
        if (!busy.has(slot)) {
          void run(slot, { text, done: [done] });
          return;
        }
        busy.set(slot, { text, done: [...(busy.get(slot)?.done ?? []), done] });
      });
    },
    /** Resolves when nothing is being written. */
    idle(): Promise<void> {
      return busy.size === 0 ? Promise.resolve() : new Promise((done) => idlers.push(done));
    },
  };
}
