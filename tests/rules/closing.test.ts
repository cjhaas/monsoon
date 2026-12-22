import { describe, expect, it } from 'vitest';
import type { MonsoonApi } from '../../src/shell/api';
import { CLOSE_LIMIT_MS, createCloseGuard } from '../../src/shell/close-guard';
import { toSave } from '../../src/sim';
import { newestSaved, readSlot } from '../../src/ui/saved';
import { createApp } from '../../src/ui/session';
import { newState, testWorld } from './helpers';

const world = testWorld();

function guarded() {
  const did: string[] = [];
  let timer: (() => void) | null = null;
  const guard = createCloseGuard({
    ask: () => did.push('ask'),
    // Closing the window asks the guard again, as Electron does.
    close: () => did.push(guard.requested() ? 'held' : 'closed'),
    after: (ms, then) => {
      expect(ms).toBe(CLOSE_LIMIT_MS);
      timer = then;
      return () => (timer = null);
    },
  });
  return { guard, did, pass: () => timer?.() };
}

describe('closing the window', () => {
  it('is held while the page saves, and happens when it answers', () => {
    const { guard, did, pass } = guarded();
    expect(guard.requested()).toBe(true);
    guard.answered();
    pass();
    expect(did).toEqual(['ask', 'closed']);
  });

  it('happens in the end though the page never answers', () => {
    const { guard, did, pass } = guarded();
    guard.requested();
    pass();
    expect(did).toEqual(['ask', 'closed']);
  });

  it('happens at once when asked a second time', () => {
    const { guard, did, pass } = guarded();
    guard.requested();
    expect(guard.requested()).toBe(false);
    guard.answered();
    pass();
    expect(did).toEqual(['ask']);
  });

  it('takes no notice of an answer to nothing', () => {
    const { guard, did } = guarded();
    guard.answered();
    expect(did).toEqual([]);
  });

  it('has the game written if anything was done in it, and nothing otherwise', async () => {
    const written: string[] = [];
    const host: MonsoonApi = { saves: { list: async () => [], read: async () => [], write: async (slot) => void written.push(slot) } };
    const app = createApp(world, host, false);
    app.begin(newState(world, 1));
    await app.beforeClose();
    expect(written).toEqual([]);
    app.act({ type: 'buy', good: 'pepper', quantity: 1 });
    await app.beforeClose();
    expect(written).toEqual(['autosave']);
  });
});

describe('finding the most recent game', () => {
  const good = toSave(world, newState(world, 1));
  const holding = (slots: Record<string, string[]>): MonsoonApi => ({
    saves: {
      list: async () => Object.keys(slots),
      read: async (slot) => (slots[slot] ?? []).map((text, i) => ({ version: i === 0 ? ('latest' as const) : i, text })),
      write: async () => undefined,
    },
  });

  it('says which slot it had to pass over', async () => {
    const found = await newestSaved(world, holding({ autosave: ['ruined', 'ruined too'], 'slot-1': [good] }));
    expect(found).toMatchObject({ ok: true, passedOver: { slot: 'autosave' } });
  });

  it('passes over nothing when the newest slot can be read, even by an earlier version', async () => {
    expect(await newestSaved(world, holding({ autosave: ['ruined', good] }))).toMatchObject({ ok: true, passedOver: null });
  });

  it('offers each earlier version that can be read, and no damaged one', async () => {
    const held = await readSlot(world, holding({ autosave: [good, 'ruined', good] }), 'autosave');
    expect(held.kind === 'game' && held.earlier.map((each) => each.version)).toEqual([2]);
  });
});
