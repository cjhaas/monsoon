// Save files on disk, with the last few versions of each slot. It knows nothing of what is
// in them. `<slot>.json` is the latest, `<slot>.1.json` the one before, and so on.

import * as fs from 'node:fs';
import { join } from 'node:path';
import { AUTOSAVE_SLOT, SLOT_NAME, slotNames } from './slots.ts';

/** The file operations used, so that a test can break one part-way through a write. */
export type SaveFiles = Pick<
  typeof fs,
  | 'closeSync' | 'existsSync' | 'fsyncSync' | 'mkdirSync' | 'openSync' | 'readdirSync'
  | 'readFileSync' | 'renameSync' | 'statSync' | 'writeFileSync'
>;

export type SaveVersion = 'latest' | number;

export interface StoredSave {
  version: SaveVersion;
  /** Null for a file that is there but cannot be read. */
  text: string | null;
}

export interface SaveStore {
  write(slot: string, text: string): void;
  /** The files of a slot that exist, newest first. */
  read(slot: string): StoredSave[];
  /** The slots that hold at least one file. */
  list(): string[];
  /** The same slots, the one most lately written first. */
  listNewestFirst(): string[];
}

export { AUTOSAVE_SLOT, slotNames };

// On Windows a rename fails while another program, such as a virus scanner, holds the file
// open. It is let go of in a moment, so a few tries a short time apart see it through.
export const RENAME_TRIES = 5;
export const RENAME_WAIT_MS = 50;
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** Stops this thread. Saving is short, and nothing else should happen part-way through it. */
const sleep = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const SAVE_FILE = /^([A-Za-z0-9-]+)(?:\.([1-9]\d*))?\.json$/;

/** `versionsKept` is how many earlier versions stay beside the latest. */
export function createSaveStore(
  folder: string,
  versionsKept: number,
  files: SaveFiles = fs,
  pause: (ms: number) => void = sleep,
): SaveStore {
  const rename = (from: string, to: string) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        files.renameSync(from, to);
        return;
      } catch (error) {
        if (attempt >= RENAME_TRIES || !BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
        pause(RENAME_WAIT_MS);
      }
    }
  };

  const pathOf = (slot: string, version: SaveVersion) => {
    // Checked here, where every path is made, so no name can leave the folder.
    if (!SLOT_NAME.test(slot)) throw new RangeError(`Not a save slot name: "${slot}"`);
    return join(folder, version === 'latest' ? `${slot}.json` : `${slot}.${version}.json`);
  };

  /** Moves the latest to `.1`, and those before it down as far as the first gap. */
  const keepLatest = (slot: string) => {
    if (versionsKept === 0 || !files.existsSync(pathOf(slot, 'latest'))) return;
    let gap = 1;
    while (gap < versionsKept && files.existsSync(pathOf(slot, gap))) gap += 1;
    for (let version = gap; version > 1; version -= 1) {
      rename(pathOf(slot, version - 1), pathOf(slot, version));
    }
    rename(pathOf(slot, 'latest'), pathOf(slot, 1));
  };

  const list = (): string[] => {
    if (!files.existsSync(folder)) return [];
    const slots = new Set<string>();
    for (const name of files.readdirSync(folder, { encoding: 'utf8' })) {
      const match = SAVE_FILE.exec(name);
      if (match?.[1] !== undefined && Number(match[2] ?? 0) <= versionsKept) slots.add(match[1]);
    }
    return [...slots].sort();
  };

  /** When the newest file of a slot was written; 0 if none can be asked. */
  const writtenAt = (slot: string): number => {
    for (let version = 0; version <= versionsKept; version += 1) {
      try {
        return files.statSync(pathOf(slot, version === 0 ? 'latest' : version)).mtimeMs;
      } catch {
        continue;
      }
    }
    return 0;
  };

  return {
    list,

    listNewestFirst() {
      const written = new Map(list().map((slot) => [slot, writtenAt(slot)]));
      return [...written.keys()].sort((a, b) => written.get(b)! - written.get(a)!);
    },

    write(slot, text) {
      const latest = pathOf(slot, 'latest');
      const temporary = `${latest}.tmp`;
      files.mkdirSync(folder, { recursive: true });
      // Opening for writing empties any file a crash left, and the last rename removes it.
      const handle = files.openSync(temporary, 'w');
      try {
        files.writeFileSync(handle, text, 'utf8');
        files.fsyncSync(handle);
      } finally {
        files.closeSync(handle);
      }
      keepLatest(slot);
      try {
        rename(temporary, latest);
      } catch (error) {
        // Puts the save just moved aside back, so the slot still has its latest.
        if (versionsKept > 0 && !files.existsSync(latest) && files.existsSync(pathOf(slot, 1))) {
          try {
            rename(pathOf(slot, 1), latest);
          } catch {
            // It loads from `.1` all the same, with a word to the player.
          }
        }
        throw error;
      }
    },

    read(slot) {
      const versions: SaveVersion[] = ['latest', ...Array.from({ length: versionsKept }, (_, i) => i + 1)];
      return versions.flatMap((version): StoredSave[] => {
        try {
          return [{ version, text: files.readFileSync(pathOf(slot, version), 'utf8') }];
        } catch (error) {
          if (error instanceof RangeError) throw error;
          return (error as NodeJS.ErrnoException).code === 'ENOENT' ? [] : [{ version, text: null }];
        }
      });
    },
  };
}
