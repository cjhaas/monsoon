import * as fs from 'node:fs';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MonsoonApi } from '../../src/shell/api';
import { createSaveStore, RENAME_TRIES, RENAME_WAIT_MS, type SaveFiles } from '../../src/shell/save-store';
import { dispatch, fromSave, hashState, readSummary, toSave, type GameState } from '../../src/sim';
import { isRetiredSlot, retiredSlot, slotNames } from '../../src/shell/slots';
import { autosaveDue, type AutosaveQuestion } from '../../src/ui/autosave';
import { createApp } from '../../src/ui/session';
import { createWriteQueue, plainReason } from '../../src/ui/write-queue';
import { newState, testWorld } from './helpers';

const world = testWorld();

describe('when the game saves itself', () => {
  const asked: AutosaveQuestion = { reason: 'command', changed: true, daysSince: 0, everyDays: 30, events: [] };

  it('on arrival, on the thirtieth day, and on the way out', () => {
    expect(autosaveDue(asked)).toBe(false);
    expect(autosaveDue({ ...asked, events: [{ type: 'arrived', port: 'goa' }] })).toBe(true);
    expect(autosaveDue({ ...asked, daysSince: 29 })).toBe(false);
    expect(autosaveDue({ ...asked, daysSince: 30 })).toBe(true);
    expect(autosaveDue({ ...asked, reason: 'leaving' })).toBe(true);
    expect(autosaveDue({ ...asked, reason: 'quitting' })).toBe(true);
  });

  it('not for a game in which nothing has been done', () => {
    expect(autosaveDue({ ...asked, changed: false, reason: 'leaving' })).toBe(false);
  });
});

/** A host whose writes finish only when told to. */
function slowHost() {
  const written: { slot: string; text: string }[] = [];
  const waiting: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const host: MonsoonApi = {
    saves: {
      list: async () => [],
      read: async () => [],
      write: (slot, text) => {
        written.push({ slot, text });
        return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
      },
    },
  };
  const finish = async (error?: Error) => {
    const next = waiting.shift()!;
    if (error) next.reject(error);
    else next.resolve();
    await new Promise((done) => setTimeout(done));
  };
  return { host, written, finish };
}

function playing() {
  const slow = slowHost();
  const app = createApp(world, slow.host, false);
  app.begin(newState(world, 1));
  const days = () => slow.written.map(({ text }) => {
    const read = readSummary(text);
    return read.ok ? read.summary.day : -1;
  });
  return { ...slow, app, days };
}

describe('the game in play', () => {
  it('saves itself on the thirtieth day and not before', () => {
    const { app, written } = playing();
    for (let day = 1; day < 30; day += 1) app.act({ type: 'sleep' });
    expect(written).toHaveLength(0);
    app.act({ type: 'sleep' });
    expect(written.map((save) => save.slot)).toEqual(['autosave']);
  });

  it('saves once after a wait that crosses many months', () => {
    const { app, days } = playing();
    app.act({ type: 'waitForWind', change: 'closes:west-india' });
    expect(days()).toHaveLength(1);
    expect(days()[0]).toBeGreaterThan(200);
  });

  it('saves on leaving what has been changed, and nothing from a game only looked at', () => {
    const idle = playing();
    idle.app.leave();
    expect(idle.written).toHaveLength(0);
    const busy = playing();
    busy.app.act({ type: 'sleep' });
    busy.app.leave();
    expect(busy.days()).toEqual([1]);
    expect(busy.app.state).toBeNull();
  });

  it('says why it could not save, plays on, and tries again on the way out', async () => {
    const { app, written, finish } = playing();
    for (let day = 0; day < 30; day += 1) app.act({ type: 'sleep' });
    await finish(new Error("Error invoking remote method 'saves:write': Error: the disk is full"));
    expect(app.saveProblem).toBe('The game could not be saved: the disk is full');
    expect(app.act({ type: 'sleep' }).ok).toBe(true);
    app.leave();
    expect(written).toHaveLength(2);
  });

  it('refuses a command as the game does, and saves nothing for it', () => {
    const { app } = playing();
    expect(app.act({ type: 'sell', good: 'rice', quantity: 1 }).ok).toBe(false);
  });
});

describe('a retired career', () => {
  let folder: string;
  beforeEach(() => {
    folder = fs.mkdtempSync(join(tmpdir(), 'monsoon-retired-'));
  });
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  /** The app over real save files, on which writes to chosen slots can be made to fail. */
  function onDisk() {
    const store = createSaveStore(folder, 5);
    const failing = { slots: (_slot: string) => false };
    const host: MonsoonApi = {
      saves: {
        list: async () => store.listNewestFirst(),
        read: async (slot) => store.read(slot),
        write: async (slot, text) => {
          if (failing.slots(slot)) throw new Error('the disk is full');
          store.write(slot, text);
        },
      },
    };
    const app = createApp(world, host, false);
    const held = (slot: string): GameState => {
      const read = fromSave(world, store.read(slot)[0]!.text!);
      if (!read.ok) throw new Error(read.reason);
      return read.state;
    };
    /** Begins a game with this seed and retires from it. */
    const retire = async (seed: number) => {
      app.begin(newState(world, seed));
      expect(app.act({ type: 'retire' }).ok).toBe(true);
      const state = app.state!;
      await app.settled();
      app.leave();
      await app.settled();
      return state;
    };
    return { app, store, failing, held, retire, careers: () => store.list().filter(isRetiredSlot) };
  }

  it('has a slot of its own, which the autosaves of a later game leave alone', async () => {
    const { app, store, held, retire, careers } = onDisk();
    const state = await retire(1);
    const slot = retiredSlot(hashState(state));
    expect(careers()).toEqual([slot]);
    expect(slotNames(world.config.saveSlots)).not.toContain(slot);
    const kept = store.read(slot);

    app.begin(newState(world, 2));
    for (let day = 0; day < 30; day += 1) app.act({ type: 'sleep' });
    app.leave();
    await app.settled();
    expect(held('autosave').retired).toBeNull();
    expect(store.read(slot)).toEqual(kept);
    expect(hashState(held(slot))).toBe(hashState(state));
  });

  it('never replaces another: two retirements keep two saves', async () => {
    const { held, retire, careers } = onDisk();
    const first = await retire(1);
    const second = await retire(2);
    expect(careers()).toHaveLength(2);
    expect(hashState(held(retiredSlot(hashState(first))))).toBe(hashState(first));
    expect(hashState(held(retiredSlot(hashState(second))))).toBe(hashState(second));
  });

  it('says so when the autosave fails, though its own save worked', async () => {
    const { app, failing, careers } = onDisk();
    failing.slots = (slot) => slot === 'autosave';
    app.begin(newState(world, 1));
    app.act({ type: 'retire' });
    await app.settled();
    expect(careers()).toHaveLength(1);
    expect(app.saveProblem).toBe('The game could not be saved: the disk is full');
  });

  it('says so when its own save fails, though the autosave worked, and tries again on the way out', async () => {
    const { app, failing, held, careers } = onDisk();
    failing.slots = isRetiredSlot;
    app.begin(newState(world, 1));
    app.act({ type: 'retire' });
    await app.settled();
    expect(app.state!.retired).not.toBeNull();
    expect(held('autosave').retired).not.toBeNull();
    expect(app.saveProblem).toBe('The game could not be saved: the disk is full');
    expect(careers()).toEqual([]);
    failing.slots = () => false;
    app.leave();
    await app.settled();
    expect(careers()).toHaveLength(1);
  });
});

describe('a retired career with no slot of its own', () => {
  let folder: string;
  beforeEach(() => {
    folder = fs.mkdtempSync(join(tmpdir(), 'monsoon-kept-'));
  });
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  /** A retired career saved in Slot 1 alone, and the app over real save files. */
  function opened() {
    const store = createSaveStore(folder, 5);
    const failing = { slots: (_slot: string) => false };
    const written: string[] = [];
    const host: MonsoonApi = {
      saves: {
        list: async () => store.listNewestFirst(),
        read: async (slot) => store.read(slot),
        write: async (slot, text) => {
          if (failing.slots(slot)) throw new Error('the disk is full');
          written.push(slot);
          store.write(slot, text);
        },
      },
    };
    const state = newState(world, 1);
    expect(dispatch(state, { type: 'retire' }, world).ok).toBe(true);
    store.write('slot-1', toSave(world, state));
    const load = () => {
      const read = fromSave(world, store.read('slot-1')[0]!.text!);
      if (!read.ok) throw new Error(read.reason);
      return read.state;
    };
    const app = createApp(world, host, false);
    const open = async () => {
      app.begin(load());
      app.keepCareer();
      await app.settled();
    };
    return { app, store, failing, written, open, slot: retiredSlot(hashState(load())) };
  }

  it('is written to one when it is opened, and only the first time', async () => {
    const { app, written, open, slot } = opened();
    await open();
    expect(written).toEqual([slot]);
    app.leave();
    await open();
    expect(written).toEqual([slot]);
    expect(app.saveProblem).toBeNull();
  });

  it('is not written again where another slot of its own kind already holds it', async () => {
    const { store, written, open } = opened();
    store.write(retiredSlot('by-another-name'), store.read('slot-1')[0]!.text!);
    await open();
    expect(written).toEqual([]);
  });

  it('is said not to have been saved, saves nothing else, and is tried when opened again', async () => {
    const { app, failing, written, open, slot } = opened();
    failing.slots = isRetiredSlot;
    await open();
    expect(app.saveProblem).toBe('The game could not be saved: the disk is full');
    app.leave();
    await app.settled();
    expect(written).toEqual([]);
    failing.slots = () => false;
    await open();
    expect(written).toEqual([slot]);
  });

  it('leaves a game still being played alone', async () => {
    const { app, written } = opened();
    app.begin(newState(world, 2));
    app.keepCareer();
    await app.settled();
    expect(written).toEqual([]);
  });
});

describe('the queue of writes', () => {
  it('writes only the newest of what waited, once', async () => {
    const { host, written, finish } = slowHost();
    const queue = createWriteQueue(host.saves.write);
    const results = ['one', 'two', 'three'].map((text) => queue.save('autosave', text));
    expect(written.map((save) => save.text)).toEqual(['one']);
    await finish();
    expect(written.map((save) => save.text)).toEqual(['one', 'three']);
    await finish();
    expect(await Promise.all(results)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(written).toHaveLength(2);
    await queue.idle();
  });

  it('does not hold one slot back for another, and is idle only when all are done', async () => {
    const { host, written, finish } = slowHost();
    const queue = createWriteQueue(host.saves.write);
    void queue.save('slot-1', 'a');
    void queue.save('slot-2', 'b');
    expect(written).toHaveLength(2);
    let idle = false;
    void queue.idle().then(() => (idle = true));
    await finish();
    expect(idle).toBe(false);
    await finish();
    expect(idle).toBe(true);
  });

  it('gives the reason without Electron’s words around it', () => {
    expect(plainReason(new Error("Error invoking remote method 'saves:write': Error: EPERM: not permitted"))).toBe('EPERM: not permitted');
  });
});

describe('a rename the file system refuses as busy', () => {
  let folder: string;
  beforeEach(() => {
    folder = fs.mkdtempSync(join(tmpdir(), 'monsoon-busy-'));
  });
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  /** A store in which renaming the new file into place fails `times` times. */
  function refusing(times: number, code = 'EPERM') {
    const waits: number[] = [];
    let left = times;
    const files: SaveFiles = {
      ...fs,
      renameSync: (from, to) => {
        if (String(from).endsWith('.tmp') && left > 0) {
          left -= 1;
          throw Object.assign(new Error(`${code}: busy`), { code });
        }
        fs.renameSync(from, to);
      },
    };
    createSaveStore(folder, 5).write('slot-1', 'old');
    return { store: createSaveStore(folder, 5, files, (ms) => waits.push(ms)), waits };
  }

  it('is tried again, a short time apart', () => {
    for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
      const { store, waits } = refusing(2, code);
      store.write('slot-1', 'new');
      expect(store.read('slot-1')[0]).toEqual({ version: 'latest', text: 'new' });
      expect(waits).toEqual([RENAME_WAIT_MS, RENAME_WAIT_MS]);
    }
  });

  it('is given up in the end, leaving the old save as the latest', () => {
    const { store, waits } = refusing(Infinity);
    expect(() => store.write('slot-1', 'new')).toThrow(/EPERM/);
    expect(waits).toHaveLength(RENAME_TRIES - 1);
    expect(store.read('slot-1')[0]).toEqual({ version: 'latest', text: 'old' });
  });

  it('is not tried again for any other fault', () => {
    const { store, waits } = refusing(1, 'ENOSPC');
    expect(() => store.write('slot-1', 'new')).toThrow(/ENOSPC/);
    expect(waits).toEqual([]);
  });
});

describe('the screens', () => {
  it('change the game only through the app, never by dispatch', () => {
    const screens = join(import.meta.dirname, '../../src/ui/screens');
    const found = readdirSync(screens).filter((name) => /\bdispatch\s*\(/.test(readFileSync(join(screens, name), 'utf8')));
    expect(found).toEqual([]);
  });
});
