import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  anchorageOf, checkInvariants, daysOut, dispatch, distanceKm, fromSave, hashState, isSea, readSummary, SAVE_VERSION, seedRandom,
  shipPosition, tileCentre, tileSeen, toSave, freshMeetings,
  type Command, type GameState, type Migrations, type Position,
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
    const seen = { port: 0, sea: 0, settlement: 0 };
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
  }, 30_000);

  it('plays on after a load exactly as if never saved', () => {
    const { start, state: straight, played } = randomGame(7, 1000);
    for (const command of played.slice(0, 500)) play(start, command);
    const resumed = loaded(toSave(world, start));
    for (const command of played.slice(500)) play(resumed, command);
    expect(hashState(resumed)).toBe(hashState(straight));
  }, 30_000);

  it('gives a summary of the game, in port and at sea', () => {
    const world = fixedWorld();
    const state = Object.assign(newState(world, 1), { step: 3 * world.config.stepsPerDay + 1, silver: 77 });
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

/** The text of a save of an older version, made from a game as it is now, less what it did not have. */
function olderSave(version: number, state: GameState, strip: (old: Record<string, unknown>) => void = () => {}): string {
  const old = structuredClone(state) as unknown as Record<string, unknown>;
  if (version < 12) {
    delete old['meetings'];
    // Those games counted four steps to a day.
    old['step'] = state.step / (world.config.stepsPerDay / 4);
  }
  if (version < 11) delete old['settlements'];
  if (version < 10) {
    delete old['heading'];
    delete old['departed'];
    delete old['departureUnknown'];
    delete old['seen'];
  }
  if (version < 9) {
    delete old['portsCalled'];
    delete old['voyages'];
    delete old['retired'];
  }
  if (version < 8) {
    for (const entry of Object.values(old['patrons'] as Record<string, Record<string, unknown>>)) {
      delete entry['title'];
      delete entry['property'];
    }
    for (const favour of old['favours'] as Record<string, unknown>[]) delete favour['calledElsewhere'];
  }
  if (version < 7) {
    delete old['lastTradeDay'];
    for (const entry of Object.values(old['patrons'] as Record<string, Record<string, unknown>>)) delete entry['debt'];
  }
  if (version < 6) delete old['cargoFrom'];
  if (version < 5) {
    delete old['favours'];
    delete old['nextFavourId'];
    for (const entry of Object.values(old['patrons'] as Record<string, Record<string, unknown>>)) {
      for (const field of ['offer', 'offerUntil', 'favoursDone', 'greatFavoursDone', 'favoursFailed']) delete entry[field];
    }
  }
  if (version < 4) delete old['patrons'];
  if (version < 3) {
    const markets = old['markets'] as Record<string, unknown>;
    delete markets['malindi'];
    delete markets['cochin'];
  }
  strip(old);
  const port = state.place.kind === 'port' ? state.place.port : null;
  const day = Math.floor(state.step / world.config.stepsPerDay);
  const body = { version, summary: { port, day, silver: state.silver }, state: old };
  return JSON.stringify({ format: 'monsoon-save', ...body, checksum: hashState(body) });
}

/** A market as the data has it at rest, read from the rows themselves. */
const resting = (port: string) =>
  Object.fromEntries(world.economy.markets.filter((row) => row.port === port).map((row) => [row.good, row.stock]));

describe('a version 9 save', () => {
  /** By hand: every sea tile within sight of any of these, as "column,row". */
  function within(...positions: Position[]): string[] {
    const found: string[] = [];
    for (let row = 0; row < world.grid.rows; row += 1) {
      for (let column = 0; column < world.grid.columns; column += 1) {
        const center = tileCentre(world.grid, column, row);
        if (isSea(world.grid, column, row) && positions.some((at) => distanceKm(at, center) <= world.sailing.sightKm)) {
          found.push(`${column},${row}`);
        }
      }
    }
    return found;
  }
  function seenTiles(state: GameState): string[] {
    const found: string[] = [];
    for (let row = 0; row < world.grid.rows; row += 1) {
      for (let column = 0; column < world.grid.columns; column += 1) if (tileSeen(state, column, row)) found.push(`${column},${row}`);
    }
    return found;
  }

  it('written by the game of that version is read, with no heading and what its ports can see', () => {
    const text = readFileSync(new URL('./fixtures/save-before-goods-sources.json', import.meta.url), 'utf8');
    const written = JSON.parse(text) as Document;
    expect(written.version).toBe(9);
    const read = loaded(text);
    expect(checkInvariants(world, read)).toEqual([]);
    expect([read.heading, read.departed, read.departureUnknown]).toEqual([null, null, false]);
    expect(read.place).toEqual(written.state.place);
    expect(seenTiles(read)).toEqual(within(...written.state.portsCalled.map((port) => anchorageOf(world, port))));
  });

  it('made at sea has no record of leaving port until it makes one', () => {
    const state = newState(world, 1);
    play(state, { type: 'setCourse', destination: { kind: 'port', port: 'mombasa' } });
    play(state, { type: 'advanceTime', steps: 8 * world.config.stepsPerDay });
    const read = loaded(olderSave(9, state));
    expect(checkInvariants(world, read)).toEqual([]);
    expect([read.heading, read.departed, read.departureUnknown, daysOut(read, world)]).toEqual([null, null, true, null]);
    // Nothing of the way sailed is remembered: only the ship's place and the port called at.
    expect(seenTiles(read)).toEqual(within(shipPosition(world, read), anchorageOf(world, 'calicut')));
    while (read.course !== null) play(read, { type: 'advanceTime', steps: world.config.stepsPerDay });
    expect([read.departureUnknown, checkInvariants(world, read)]).toEqual([false, []]);
  });
});

describe('a version 8 save', () => {
  it('is read still sailing, its ports and voyages reckoned from the ledger', () => {
    const state = newState(world, 1);
    const seen = state.ledger['calicut']!;
    state.step = 40 * world.config.stepsPerDay;
    // Calicut and Colombo each seen twice, Aden once: five visits, the first of them no voyage.
    const twice = { ...seen, before: { day: 0, prices: seen.prices } };
    state.ledger = { colombo: twice, calicut: twice, aden: seen };
    const text = olderSave(8, state);
    expect(text).not.toMatch(/portsCalled|voyages|retired/);
    const read = loaded(text);
    expect(checkInvariants(world, read)).toEqual([]);
    expect([read.portsCalled, read.voyages, read.retired]).toEqual([['aden', 'calicut', 'colombo'], 4, null]);
    expect({ ...read, portsCalled: null, voyages: 0, seen: null }).toEqual({ ...state, portsCalled: null, voyages: 0, seen: null });
    expect(readSummary(text)).toEqual({ ok: true, summary: { port: 'calicut', day: 40, silver: state.silver } });
  });
});

describe('a version 7 save', () => {
  it('is read with no title and no property, a house’s goods held free to be paid for', () => {
    const state = newState(world, 1);
    state.favours = [{
      kind: 'houseGoods', good: 'pepper', units: 4, sum: 368, calledElsewhere: true, patron: 'calicut', id: 1,
      acceptedDay: 0, firstDay: null, lastDay: 100, deadline: 'roundTrip', change: 'autumn-turn', great: false,
    }];
    state.nextFavourId = 2;
    const text = olderSave(7, state);
    expect(text).not.toMatch(/calledElsewhere|"title"|"property"/);
    const read = loaded(text);
    expect(checkInvariants(world, read)).toEqual([]);
    expect(read).toEqual(state);
    expect(Object.values(read.patrons).map((entry) => [entry.title, entry.property]))
      .toEqual(world.patrons.patrons.map(() => [false, []]));
    expect(dispatch(read, { type: 'completeFavour', favour: 1 }, world).ok).toBe(true);
  });
});

describe('a version 6 save', () => {
  it('is read owing no house and remembering no trade, its favour and offer kept', () => {
    const state = newState(world, 1);
    const errand = {
      kind: 'deliver', good: 'gold', units: 4, firstDay: null, lastDay: 100, deadline: 'roundTrip',
      change: 'autumn-turn', great: false, payment: 4700,
    } as const;
    // Both still to be had under the rules as they are: a save this old has its favours looked over.
    state.favours = [{ ...errand, lastDay: 1000, patron: 'aden', id: 1, acceptedDay: 0 }];
    state.nextFavourId = 2;
    expect(dispatch(state, { type: 'askAudience' }, world).ok).toBe(true);
    expect(state.patrons['calicut']!.offer).not.toBeNull();
    const read = loaded(olderSave(6, state));
    expect(checkInvariants(world, read)).toEqual([]);
    expect(read).toEqual(state);
    expect(Object.values(read.lastTradeDay)).toEqual(world.ports.map(() => null));
    expect(Object.values(read.patrons).map((entry) => entry.debt)).toEqual(world.patrons.patrons.map(() => 0));
  });
});

describe('a version 5 save', () => {
  it('is read, its cargo of unknown origin and any standing offer withdrawn', () => {
    const state = newState(world, 1);
    state.cargo['rice'] = 3;
    state.cargoFrom['rice'] = { unknown: 3 };
    const offer = {
      patron: 'calicut', kind: 'deliver', good: 'gold', units: 4, firstDay: null, lastDay: 100, deadline: 'roundTrip',
      change: 'autumn-turn', great: false, payment: 4700, acceptBy: 20,
    } as const;
    const withOffer = structuredClone(state);
    Object.assign(withOffer.patrons['calicut']!, { offer, offerUntil: 30 });
    const read = loaded(olderSave(5, withOffer, (old) => {
      delete (old['patrons'] as Record<string, { offer: Record<string, unknown> }>)['calicut']!.offer['acceptBy'];
    }));
    expect(checkInvariants(world, read)).toEqual([]);
    expect(read).toEqual(state);
  });
});

describe('a version 4 save', () => {
  it('is read with no favours, its standings and the calls its ledger knows of kept', () => {
    const state = newState(world, 1);
    state.step = 500 * world.config.stepsPerDay;
    Object.assign(state.patrons['kilwa']!, { standing: 25, highestBand: 'known', lastCallDay: 0 });
    Object.assign(state.patrons['aden']!, { lastCallDay: 321, giftsGiven: 2, giftYear: 1481 });
    state.ledger['aden'] = { ...state.ledger['calicut']!, day: 321, arrived: 321 };
    const text = olderSave(4, state, (old) => {
      // Version 4 had no way to say a patron was never called on.
      for (const entry of Object.values(old['patrons'] as Record<string, Record<string, unknown>>)) entry['lastCallDay'] ??= 0;
    });
    const read = loaded(text);
    expect(checkInvariants(world, read)).toEqual([]);
    // Kilwa was never seen, so never called on, whatever the save says.
    state.patrons['kilwa']!.lastCallDay = null;
    expect({ ...read, seen: null }).toEqual({ ...state, portsCalled: ['aden', 'calicut'], voyages: 1, seen: null });
    expect(read.favours).toEqual([]);
    expect(read.nextFavourId).toBe(1);
  });
});

describe('a version 3 save', () => {
  it('is read as a stranger to every patron, each last called on when its port was last seen', () => {
    const state = newState(world, 1);
    const seen = state.ledger['calicut']!;
    state.step = 500 * world.config.stepsPerDay;
    state.ledger = { calicut: { ...seen, day: 40, arrived: 38 } };
    const read = loaded(olderSave(3, state));
    expect(checkInvariants(world, read)).toEqual([]);
    expect({ ...read, patrons: null }).toEqual({ ...state, patrons: null });
    expect(Object.keys(read.patrons).sort()).toEqual(world.patrons.patrons.map((patron) => patron.id).sort());
    for (const [id, entry] of Object.entries(read.patrons)) {
      // A port the ledger has never seen was never called at.
      const lastCallDay = id === 'calicut' ? 40 : null;
      expect(entry, id).toEqual({
        standing: 0, highestBand: 'stranger', lastCallDay, giftYear: 1482, giftsGiven: 0,
        offer: null, offerUntil: null, favoursDone: 0, greatFavoursDone: 0, favoursFailed: 0, debt: 0,
        title: false, property: [],
      });
    }
  });
});

describe('a version 2 save', () => {
  it('is read, Malindi and Cochin given their markets and every market at rest', () => {
    const state = newState(world, 1);
    play(state, { type: 'setCourse', destination: { kind: 'port', port: 'mombasa' } });
    // A run stops where something comes into sight, so ten days may take several.
    const tenth = state.step + 10 * world.config.stepsPerDay;
    while (state.step < tenth) play(state, { type: 'advanceTime', steps: tenth - state.step });
    // Nothing at sea was written.
    state.meetings = freshMeetings();
    const text = olderSave(2, state);
    const read = loaded(text);
    expect(checkInvariants(world, read)).toEqual([]);
    expect(Object.keys(read.markets).sort()).toEqual(world.ports.map((port) => port.id).sort());
    // Written before goods had sources, so no stock of the old markets is kept.
    expect(state.markets['mombasa']).not.toEqual(resting('mombasa'));
    for (const port of world.ports) expect(read.markets[port.id], port.id).toEqual(resting(port.id));
    // At sea, and when it left port was not written.
    expect({ ...read, markets: null, patrons: null, seen: null })
      .toEqual({ ...state, markets: null, patrons: null, seen: null, departed: null, departureUnknown: true });
    expect(readSummary(text)).toEqual({ ok: true, summary: { port: null, day: 10, silver: state.silver } });
  });
});

describe('a version 1 save', () => {
  it('is read, each port’s arrival taken to be the day it was last seen', () => {
    const state = newState(world, 1);
    const seen = state.ledger['calicut']!;
    state.step = 40 * world.config.stepsPerDay;
    state.ledger = { calicut: { ...seen, day: 7, arrived: 7 }, colombo: { ...seen, day: 31, arrived: 31 } };
    const text = olderSave(1, state, (old) => {
      for (const entry of Object.values(old['ledger'] as Record<string, Record<string, unknown>>)) delete entry['arrived'];
    });
    const read = loaded(text);
    // Patrons came later: see the version 3 save.
    expect({ ...read, patrons: null, seen: null })
      .toEqual({ ...state, patrons: null, portsCalled: ['calicut', 'colombo'], voyages: 1, seen: null });
    expect(checkInvariants(world, read)).toEqual([]);
  });
});
