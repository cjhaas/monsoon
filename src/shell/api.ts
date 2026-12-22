// What the page may ask of its host, as `window.monsoon`. Electron's preload and the
// browser stand-in both implement it. Types only, so both sides can import it.

import type { StoredSave } from './save-store.ts';

export interface SavesApi {
  /** The slots that hold at least one save, the one most lately written first. */
  list(): Promise<string[]>;
  /** The versions of a slot that exist, newest first. */
  read(slot: string): Promise<StoredSave[]>;
  write(slot: string, text: string): Promise<void>;
}

export interface MonsoonApi {
  saves: SavesApi;
  /** Absent where the game cannot close itself. */
  quit?(): void;
  /** Called when the window is asked to close. It stays until `closeReady`, or a short while. */
  onCloseAsked?(listener: () => void): void;
  closeReady?(): void;
  /** Present only in a smoke run (`--smoke`): where the page reports what it did. */
  smoke?: {
    step(name: string, ok: boolean, message: string): void;
    finish(): void;
    /** Faults made on purpose, for the tests of the run: a loaded game unlike the saved one. */
    changeLoad: boolean;
    consoleError: boolean;
  };
}
