// The stand-in for the preload object when the page runs in a plain browser.

import type { MonsoonApi } from './api.ts';
import { SLOT_NAME } from './slots.ts';

export type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Holds the slot names, the most lately written first. */
const ORDER_KEY = 'monsoon.saves';
const slotKey = (slot: string) => `monsoon.save.${slot}`;

function strings(text: string | null): string[] {
  try {
    const value: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

/** `versionsKept` is how many earlier versions stay beside the latest, as in the file store. */
export function createBrowserApi(storage: BrowserStorage, versionsKept: number): MonsoonApi {
  const keyFor = (slot: string) => {
    if (!SLOT_NAME.test(slot)) throw new RangeError(`Not a save slot name: "${slot}"`);
    return slotKey(slot);
  };
  return {
    saves: {
      async list() {
        return strings(storage.getItem(ORDER_KEY));
      },
      async read(slot) {
        return strings(storage.getItem(keyFor(slot))).map((text, i) => ({ version: i === 0 ? ('latest' as const) : i, text }));
      },
      async write(slot, text) {
        const key = keyFor(slot);
        const versions = [text, ...strings(storage.getItem(key))].slice(0, versionsKept + 1);
        // One setItem, so a full store leaves the earlier save whole.
        storage.setItem(key, JSON.stringify(versions));
        const order = strings(storage.getItem(ORDER_KEY)).filter((entry) => entry !== slot);
        storage.setItem(ORDER_KEY, JSON.stringify([slot, ...order]));
      },
    },
  };
}
