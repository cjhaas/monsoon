// Loads a slot, falling back to earlier versions when the newest cannot be used.

import { fromSave, type GameState, type SimEvent, type World } from '../sim/index.ts';
import type { SaveStore, SaveVersion, StoredSave } from './save-store.ts';

export interface SkippedSave {
  version: SaveVersion;
  reason: string;
}

export type LoadResult =
  | { ok: true; state: GameState; events: SimEvent[]; version: SaveVersion; skipped: SkippedSave[] }
  | { ok: false; reason: string; skipped: SkippedSave[] };

export function loadSlot(world: World, store: SaveStore, slot: string): LoadResult {
  let saves: StoredSave[];
  try {
    saves = store.read(slot);
  } catch (error) {
    return { ok: false, reason: `This slot cannot be read. ${(error as Error).message}`, skipped: [] };
  }
  return loadVersions(world, saves);
}

/** The newest of a slot's versions that can be used. `saves` is as SaveStore.read gives them. */
export function loadVersions(world: World, saves: readonly StoredSave[]): LoadResult {
  if (saves.length === 0) return { ok: false, reason: 'There is no save in this slot.', skipped: [] };

  // A write cut off between its two renames leaves earlier versions and no latest.
  const skipped: SkippedSave[] =
    saves[0]?.version === 'latest' ? [] : [{ version: 'latest', reason: 'The file is missing.' }];
  for (const { version, text } of saves) {
    const result = text === null ? { ok: false as const, reason: 'The file cannot be opened.' } : fromSave(world, text);
    if (result.ok) return { ok: true, state: result.state, events: result.events, version, skipped };
    skipped.push({ version, reason: result.reason });
  }
  return { ok: false, reason: `No version of this save can be loaded. ${skipped[0]?.reason}`, skipped };
}
