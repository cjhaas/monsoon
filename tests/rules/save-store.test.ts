import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashState, toSave } from '../../src/sim';
import { loadSlot } from '../../src/shell/load-slot';
import { createSaveStore, slotNames, type SaveFiles } from '../../src/shell/save-store';
import { newState, testWorld } from './helpers';

const world = testWorld();
const kept = world.config.saveVersionsKept;

let root: string;
let folder: string;
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), 'monsoon-save-'));
  folder = join(root, 'saves'); // not yet there: the store makes it
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const store = (files?: SaveFiles) => createSaveStore(folder, kept, files);
const gameWith = (silver: number) => Object.assign(newState(world, 1), { silver });
const saveWith = (silver: number) => toSave(world, gameWith(silver));
const texts = (slot: string) => store().read(slot).map((save) => [save.version, save.text]);
const damage = (name: string) => fs.writeFileSync(join(folder, name), 'not a save');

function writeAll(slot: string, ...silver: number[]) {
  for (const amount of silver) store().write(slot, saveWith(amount));
}

function loadedSilver(slot: string) {
  const result = loadSlot(world, store(), slot);
  if (!result.ok) throw new Error(result.reason);
  return { silver: result.state.silver, version: result.version, skipped: result.skipped };
}

describe('the slots', () => {
  it('are the autosave and three manual ones', () => {
    expect(slotNames(world.config.saveSlots)).toEqual(['autosave', 'slot-1', 'slot-2', 'slot-3']);
  });

  it('keep the latest and exactly five earlier versions, the oldest dropped', () => {
    expect(kept).toBe(5);
    for (const text of ['1', '2', '3', '4', '5', '6']) store().write('slot-1', text);
    expect(texts('slot-1')).toEqual([['latest', '6'], [1, '5'], [2, '4'], [3, '3'], [4, '2'], [5, '1']]);
    store().write('slot-1', '7');
    expect(texts('slot-1')).toEqual([['latest', '7'], [1, '6'], [2, '5'], [3, '4'], [4, '3'], [5, '2']]);
    expect(fs.readdirSync(folder).sort()).toEqual(
      ['slot-1.1.json', 'slot-1.2.json', 'slot-1.3.json', 'slot-1.4.json', 'slot-1.5.json', 'slot-1.json'],
    );
  });

  it.each(['../x', 'a/b', 'a\\b', 'a.1', '', 'slot 1'])('refuse the name "%s"', (name) => {
    expect(() => store().write(name, 'x')).toThrow(/Not a save slot name/);
    expect(() => store().read(name)).toThrow(/Not a save slot name/);
    expect(loadSlot(world, store(), name)).toMatchObject({ ok: false, reason: expect.stringMatching(/Not a save slot/) });
    expect(fs.readdirSync(root)).toEqual([]);
  });

  it('are listed only when they hold a save', () => {
    expect(store().list()).toEqual([]);
    writeAll('slot-2', 1);
    writeAll('autosave', 1);
    fs.writeFileSync(join(folder, 'slot-3.json.tmp'), 'half');
    fs.writeFileSync(join(folder, 'notes.txt'), '');
    expect(store().list()).toEqual(['autosave', 'slot-2']);
  });
});

describe('loading a slot', () => {
  it('gives the latest save', () => {
    writeAll('slot-1', 10, 20);
    expect(loadedSilver('slot-1')).toEqual({ silver: 20, version: 'latest', skipped: [] });
    const result = loadSlot(world, store(), 'slot-1');
    expect(result.ok && hashState(result.state)).toBe(hashState(gameWith(20)));
  });

  it('says plainly that an empty slot is empty', () => {
    expect(loadSlot(world, store(), 'slot-1')).toEqual({ ok: false, reason: 'There is no save in this slot.', skipped: [] });
  });

  it('falls back to the version before a damaged one, saying which and why', () => {
    writeAll('slot-1', 10, 20, 30);
    damage('slot-1.json');
    expect(loadedSilver('slot-1')).toEqual({
      silver: 20, version: 1, skipped: [{ version: 'latest', reason: expect.stringMatching(/damaged or cut short/) }],
    });
    damage('slot-1.1.json');
    expect(loadedSilver('slot-1')).toMatchObject({ silver: 10, version: 2 });
    expect(loadedSilver('slot-1').skipped.map((entry) => entry.version)).toEqual(['latest', 1]);
  });

  it('falls back past a file that cannot be opened', () => {
    writeAll('slot-1', 10, 20);
    fs.rmSync(join(folder, 'slot-1.json'));
    fs.mkdirSync(join(folder, 'slot-1.json'));
    expect(loadedSilver('slot-1')).toMatchObject({ silver: 10, version: 1, skipped: [{ reason: 'The file cannot be opened.' }] });
  });

  it('refuses when no version is good', () => {
    writeAll('slot-1', 10, 20);
    damage('slot-1.json');
    damage('slot-1.1.json');
    const result = loadSlot(world, store(), 'slot-1');
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/^No version of this save can be loaded\./) });
    expect(result.skipped).toHaveLength(2);
  });
});

describe('a write cut off by a crash', () => {
  const crash = () => { throw new Error('crash'); };

  /** The real file system, but dying at the given rename, counted from 1. */
  function dyingAtRename(number: number): SaveFiles {
    let renames = 0;
    return {
      ...fs,
      renameSync: (from, to) => {
        renames += 1;
        if (renames === number) crash();
        fs.renameSync(from, to);
      },
    };
  }

  // With two earlier versions kept already, a write renames four times.
  it.each([1, 2, 3, 4])('at rename %i leaves the old save loading, and the next write is clean', (number) => {
    writeAll('slot-1', 10, 20, 30);
    expect(() => store(dyingAtRename(number)).write('slot-1', saveWith(40))).toThrow('crash');
    expect(loadedSilver('slot-1').silver).toBe(30);
    writeAll('slot-1', 50);
    expect(loadedSilver('slot-1')).toEqual({ silver: 50, version: 'latest', skipped: [] });
    expect(fs.readdirSync(folder).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    // Nothing that was saved is lost.
    const silver = store().read('slot-1').map((save) => JSON.parse(save.text!).state.silver);
    expect(silver).toEqual([50, 30, 20, 10]);
  });

  it('before the file is safely on disk leaves the slot as it was, and the half-written file unread', () => {
    writeAll('slot-1', 10);
    expect(() => store({ ...fs, fsyncSync: crash }).write('slot-1', saveWith(40))).toThrow('crash');
    expect(fs.existsSync(join(folder, 'slot-1.json.tmp'))).toBe(true);
    expect(texts('slot-1')).toEqual([['latest', saveWith(10)]]);
    writeAll('slot-1', 50);
    expect(fs.existsSync(join(folder, 'slot-1.json.tmp'))).toBe(false);
  });

  it('flushes the file to disk before it renames anything', () => {
    writeAll('slot-1', 10);
    const calls: string[] = [];
    store({
      ...fs,
      fsyncSync: (handle) => { calls.push('flush'); fs.fsyncSync(handle); },
      renameSync: (from, to) => { calls.push('rename'); fs.renameSync(from, to); },
    }).write('slot-1', saveWith(20));
    expect(calls).toEqual(['flush', 'rename', 'rename']);
  });
});

describe('the slots by age', () => {
  it('are listed the most lately written first', () => {
    const folder = fs.mkdtempSync(join(tmpdir(), 'monsoon-age-'));
    const store = createSaveStore(folder, 2);
    expect(store.listNewestFirst()).toEqual([]);
    for (const slot of ['slot-1', 'slot-2', 'autosave']) store.write(slot, slot);
    const at = (name: string, seconds: number) => fs.utimesSync(join(folder, name), seconds, seconds);
    at('slot-1.json', 3000);
    at('slot-2.json', 2000);
    at('autosave.json', 1000);
    expect(store.listNewestFirst()).toEqual(['slot-1', 'slot-2', 'autosave']);
    at('autosave.json', 4000);
    expect(store.listNewestFirst()).toEqual(['autosave', 'slot-1', 'slot-2']);
    fs.rmSync(folder, { recursive: true });
  });
});
