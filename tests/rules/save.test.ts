import { describe, expect, it } from 'vitest';
import {
  checkInvariants, dispatch, fromSave, hashState, readSummary, SAVE_VERSION, seedRandom, toSave,
  type Command, type GameState, type Migrations,
} from '../../src/sim';
import { newState } from './helpers';
import { fixedWorld } from './fixed-data';
import { choose, world } from './random-play';

function loaded(text: string): GameState {
  const result = fromSave(world, text);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

function refusal(text: string, migrations?: Migrations, version?: number): string {
  const result = fromSave(world, text, migrations, version);
  if (result.ok) throw new Error('the save was loaded');
  return result.reason;
}

interface Document {
  format: string;
  version: number;
  summary: Record<string, unknown>;
  state: GameState & Record<string, unknown>;
  checksum: string;
}

/** A save changed on purpose, its checksum made right again. */
function altered(text: string, change: (document: Document) => void): string {
  const document = JSON.parse(text) as Document;
  change(document);
  const { version, summary, state } = document;
  document.checksum = hashState({ version, summary, state });
  return JSON.stringify(document);
}

function play(state: GameState, command: Command): void {
  const result = dispatch(state, command, world);
  if (!result.ok) throw new Error(result.reason);
}

/** A rich captain, and the random legal commands played with them. */
function randomGame(seed: number, commands: number) {
  const random = seedRandom(seed);
  const state = Object.assign(newState(world, seed), { silver: 100_000 });
  const start = structuredClone(state);
  const played: Command[] = [];
  const states: GameState[] = [];
  for (let i = 0; i < commands; i += 1) {
    const command = choose(random, state);
    played.push(command);
    play(state, command);
    if (i % 10 === 0) states.push(structuredClone(state));
  }
  return { start, state, played, states };
}

const fresh = toSave(world, newState(world, 1));
const silver = world.config.startingSilver;

describe('saving and loading', () => {
  it('gives back a new game unchanged', () => {
    expect(hashState(loaded(fresh))).toBe(hashState(newState(world, 1)));
  });

  it('gives back states reached by random play, at sea and in port', () => {
    const seen = { port: 0, sea: 0 };
    for (let seed = 1; seed <= 3; seed += 1) {
      for (const state of randomGame(seed, 300).states) {
        seen[state.place.kind] += 1;
        const back = loaded(toSave(world, state));
        expect(hashState(back)).toBe(hashState(state));
        expect(checkInvariants(world, back)).toEqual([]);
      }
    }
    expect(seen.port).toBeGreaterThan(0);
    expect(seen.sea).toBeGreaterThan(0);
  });

  it('plays on after a load exactly as if never saved', () => {
    const { start, state: straight, played } = randomGame(7, 1000);
    for (const command of played.slice(0, 500)) play(start, command);
    const resumed = loaded(toSave(world, start));
    for (const command of played.slice(500)) play(resumed, command);
    expect(hashState(resumed)).toBe(hashState(straight));
  }, 20_000);

  it('gives a summary of the game, in port and at sea', () => {
    const world = fixedWorld();
    const state = Object.assign(newState(world, 1), { step: 13, silver: 77 });
    expect(readSummary(toSave(world, state))).toEqual({ ok: true, summary: { port: 'calicut', day: 3, silver: 77 } });
    state.place = { kind: 'sea', position: { longitude: 65, latitude: 10 } };
    expect(readSummary(toSave(world, state))).toEqual({ ok: true, summary: { port: null, day: 3, silver: 77 } });
  });

  it('gives no summary of a damaged save', () => {
    expect(readSummary(fresh.replace(`"silver":${silver}`, `"silver":${silver + 1}`))).toEqual({
      ok: false, reason: expect.stringMatching(/checksum/),
    });
  });
});

describe('a save is refused', () => {
  it('cut short, wherever it is cut', () => {
    for (let length = 0; length < fresh.length; length += 97) {
      expect(refusal(fresh.slice(0, length))).toMatch(/damaged or cut short/);
    }
  });

  const changed = (at: number) => fresh.slice(0, at) + (fresh[at] === '7' ? '8' : '7') + fresh.slice(at + 1);

  it.each([
    ['the state', fresh.indexOf('"seed":1') + '"seed":'.length],
    ['the summary', fresh.indexOf('calicut') + 1],
    ['the checksum', fresh.length - 3],
  ])('with one changed byte in %s', (_name, at) => {
    expect(refusal(changed(at))).toMatch(/do not match its checksum/);
  });

  it('with a changed byte anywhere, unless the game read is the very same', () => {
    const original = hashState(loaded(fresh));
    for (let at = 0; at < fresh.length; at += 11) {
      const result = fromSave(world, changed(at));
      expect(result.ok ? hashState(result.state) : original, `byte ${at}`).toBe(original);
    }
  });

  it('from a newer version of the game', () => {
    const newer = altered(fresh, (document) => (document.version = SAVE_VERSION + 1));
    expect(refusal(newer)).toMatch(/made by a newer version of the game/);
  });

  it.each([
    ['another format', altered(fresh, (document) => (document.format = 'other-save'))],
    ['no format', '{"version":1}'],
    ['not an object', 'null'],
  ])('with %s', (_name, text) => {
    expect(refusal(text)).toBe('This file is not a Monsoon save.');
  });

  it('with a field outside the checksum', () => {
    expect(refusal(fresh.replace('{', '{"extra":1,'))).toMatch(/not those of a save/);
  });

  it('with a number too large to hold, without throwing', () => {
    expect(refusal(fresh.replace('"step":0', '"step":1e999'))).toMatch(/damaged/);
  });

  it.each<[string, (document: Document) => void, RegExp]>([
    ['an extra field in the state', (d) => (d.state.extra = 1), /state: .*extra/],
    ['an extra field inside the ship', (d) => Object.assign(d.state.ship, { sail: 1 }), /state\.ship: .*sail/],
    ['a missing field', (d) => delete (d.state as Record<string, unknown>).owed, /state\.owed/],
    ['a state that breaks an invariant', (d) => (d.state.silver = -5), /breaks the rules\. Silver is -5/],
  ])('with %s', (_name, change, reason) => {
    expect(refusal(altered(fresh, change))).toMatch(reason);
  });
});

describe('migrations', () => {
  type Money = { silver: number };
  const changeSilver = (change: (silver: number) => number): Migrations[number] => (body) => {
    const state = body.state as Money;
    return { ...body, state: { ...state, silver: change(state.silver) } };
  };
  const steps: Migrations = { 1: changeSilver((silver) => silver * 2), 2: changeSilver((silver) => silver + 1) };

  // The made-up steps start from the first version, whatever the current one is.
  const first = altered(fresh, (document) => (document.version = 1));

  it('run in order up to the current version, the checksum read as written', () => {
    const result = fromSave(world, first, steps, 3);
    expect(result.ok ? result.state.silver : result.reason).toBe(silver * 2 + 1);
  });

  it('are not run on a save already current', () => {
    const current = altered(fresh, (document) => (document.version = 3));
    const result = fromSave(world, current, steps, 3);
    expect(result.ok ? result.state.silver : result.reason).toBe(silver);
  });

  it('refuse a save with a step missing', () => {
    expect(refusal(first, { 2: steps[2]! }, 3)).toMatch(/no longer read a save of version 1/);
  });

  it('that fail give a refusal, not a crash', () => {
    const broken: Migrations = { 1: () => { throw new Error('boom'); } };
    expect(refusal(first, broken, 2)).toMatch(/cannot be read/);
  });
});

describe('a version 1 save', () => {
  it('is read, each port’s arrival taken to be the day it was last seen', () => {
    const state = newState(world, 1);
    const seen = state.ledger['calicut']!;
    state.step = 40 * world.config.stepsPerDay;
    state.ledger = { calicut: { ...seen, day: 7, arrived: 7 }, colombo: { ...seen, day: 31, arrived: 31 } };
    const old = structuredClone(state) as unknown as { ledger: Record<string, Record<string, unknown>> };
    for (const entry of Object.values(old.ledger)) delete entry['arrived'];
    const body = { version: 1, summary: { port: 'calicut', day: 40, silver: state.silver }, state: old };
    const read = fromSave(world, JSON.stringify({ format: 'monsoon-save', ...body, checksum: hashState(body) }));
    expect(read).toEqual({ ok: true, state });
  });
});
