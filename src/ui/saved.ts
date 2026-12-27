// The saved games as the screens see them.

import type { MonsoonApi } from '../shell/api.ts';
import { loadVersions, type LoadResult } from '../shell/load-slot.ts';
import { fromSave, type World } from '../sim/index.ts';

export type Loaded = Extract<LoadResult, { ok: true }>;

/** What a slot holds: nothing, a game and the other versions that can be loaded, or only what cannot be. */
export type Slot = { kind: 'empty' } | { kind: 'unreadable'; reason: string } | { kind: 'game'; loaded: Loaded; earlier: Loaded[] };

export async function readSlot(world: World, host: MonsoonApi, slot: string): Promise<Slot> {
  try {
    const versions = await host.saves.read(slot);
    if (versions.length === 0) return { kind: 'empty' };
    const loaded = loadVersions(world, versions);
    if (!loaded.ok) return { kind: 'unreadable', reason: loaded.reason };
    const earlier = versions.flatMap(({ version, text }): Loaded[] => {
      if (version === 'latest' || version === loaded.version || text === null) return [];
      const read = fromSave(world, text);
      // Chosen by the player, so nothing was passed over to reach it.
      return read.ok ? [{ ok: true, state: read.state, events: read.events, version, skipped: [] }] : [];
    });
    return { kind: 'game', loaded, earlier };
  } catch (error) {
    return { kind: 'unreadable', reason: `This slot cannot be read. ${(error as Error).message}` };
  }
}

/** A slot written more lately than the game found, of which no version can be read. */
export interface PassedOver {
  slot: string;
  reason: string;
}

export type Newest = { ok: true; loaded: Loaded; passedOver: PassedOver | null } | { ok: false; reason: string };

/** The most lately written game that can be loaded. */
export async function newestSaved(world: World, host: MonsoonApi): Promise<Newest> {
  let slots: string[];
  try {
    slots = await host.saves.list();
  } catch (error) {
    return { ok: false, reason: `The saved games cannot be read. ${(error as Error).message}` };
  }
  let passedOver: PassedOver | null = null;
  for (const slot of slots) {
    const held = await readSlot(world, host, slot);
    if (held.kind === 'game') return { ok: true, loaded: held.loaded, passedOver };
    if (held.kind === 'unreadable') passedOver ??= { slot, reason: held.reason };
  }
  return { ok: false, reason: slots.length === 0 ? 'There is no saved game yet.' : 'No saved game can be read.' };
}
