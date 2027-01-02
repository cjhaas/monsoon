// The small places on the coast: found by sighting them, made for by name, and traded at a little.

import { describe, expect, it } from 'vitest';
import {
  buildWorld, checkInvariants, dayNumber, dispatch, distanceKm, fromSave, hashState, knownSettlements, legalCommands, estimateVoyage, payingPorts, SAVE_VERSION,
  see, settlementAnchorage, suppliers, tileCentre, toDayNumber, toSave, voyagePerils, windAt, type Command, type GameState, type Place, type RawFiles, type SimEvent,
} from '../../src/sim';
import { autosaveDue } from '../../src/ui/autosave.ts';
import { perilWarnings } from '../../src/ui/sailing-words.ts';
import { settlementAt, townAt } from '../../src/chart/scene.ts';
import { project } from '../../src/chart/view.ts';
import { newState, rawData, testWorld } from './helpers';

const world = testWorld();
const { stepsPerDay } = world.config;
const barawa = world.settlements.find((entry) => entry.id === 'barawa')!;
const ids = world.settlements.map((entry) => entry.id);

const play = (state: GameState, command: Command): SimEvent[] => {
  const result = dispatch(state, command, world);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(world, state).join('; ')).toBe('');
  return result.events;
};
const refusal = (state: GameState, command: Command): string | null => {
  const before = hashState(state);
  const result = dispatch(state, command, world);
  if (result.ok) return null;
  expect(hashState(state)).toBe(before);
  return result.reason;
};
const callAt = (settlement: string): Command => ({ type: 'setCourse', destination: { kind: 'settlement', settlement } });
const listedCalls = (state: GameState) => legalCommands(state, world).flatMap((command) =>
  command.type === 'setCourse' && command.destination.kind === 'settlement' ? [command.destination.settlement] : []);

/** A ship lying at a settlement it has sighted, with silver and stores. */
function at(id: string): GameState {
  const state = newState(world, 1);
  see(world, state.seen, settlementAnchorage(world, id));
  state.place = { kind: 'settlement', settlement: id };
  state.departed = { port: 'calicut', day: 0 };
  state.silver = 20_000;
  state.food = state.water = 200;
  return state;
}

/** Sails until the ship lies at the settlement, keeping what happened. */
function sailTo(state: GameState, id: string): SimEvent[] {
  const events = play(state, callAt(id));
  for (let day = 0; day < 60 && state.place.kind !== 'settlement'; day += 1) {
    events.push(...play(state, { type: 'advanceTime', steps: stepsPerDay }));
  }
  expect(state.place).toEqual({ kind: 'settlement', settlement: id });
  return events;
}

describe('the settlement data', () => {
  const problems = (change: (row: Record<string, unknown>) => void) => {
    const files = rawData();
    change((files['settlements.json'] as Record<string, unknown>[])[0]!);
    const result = buildWorld(files as RawFiles);
    return result.ok ? '' : result.problems.join('\n');
  };

  it('has the thirteen places, each with food, water, one good to sell and little to buy', () => {
    expect(ids).toEqual(['barawa', 'kismayo', 'bahrain', 'massawa', 'zafar', 'socotra', 'hafun', 'jeddah', 'tor',
      'lahari-bandar', 'masulipatnam', 'manikapatna', 'iconi']);
    for (const entry of world.settlements) {
      expect(entry.sells.stock).toBeLessThanOrEqual(8);
      expect(entry.buys.every((row) => row.units <= 6)).toBe(true);
      expect(entry.foodPricePer100).toBeGreaterThan(world.upkeep.foodPricePer100);
      expect(entry.waterPricePer100).toBeGreaterThan(world.upkeep.waterPricePer100);
    }
  });

  it('has none that a city gives away: every one lies beyond sight of every city', () => {
    for (const { id, name } of world.settlements) {
      for (const port of world.ports) {
        const { column, row } = world.grid.anchorages[port.id]!;
        const apart = distanceKm(tileCentre(world.grid, column, row), settlementAnchorage(world, id));
        expect(apart, `${name} from ${port.name}`).toBeGreaterThan(world.sailing.sightKm);
      }
    }
  });

  it.each([
    ['an anchorage on land', (row: Record<string, unknown>) => (row['anchorage'] = { column: 0, row: 100 }), /is not a sea tile/],
    ['the name of a port', (row: Record<string, unknown>) => (row['id'] = 'aden'), /already a port/],
    ['two buy rows of one good', (row: Record<string, unknown>) => (row['buys'] as object[]).push({ ...(row['buys'] as object[])[0]! }), /a second row for "cotton-cloth"/],
    ['a place south of the chart', (row: Record<string, unknown>) => (row['latitude'] = -13.36), /latitude.*off the planning chart/],
    ['a place too near the chart’s edge to be drawn', (row: Record<string, unknown>) => (row['longitude'] = 87.75), /longitude.*off the planning chart/],
    ['a good there is not', (row: Record<string, unknown>) => ((row['sells'] as { good: string }).good = 'silk'), /silk/],
    ['buying what it sells', (row: Record<string, unknown>) => ((row['buys'] as { good: string }[])[0]!.good = 'rice'), /what it sells/],
  ])('is refused with %s', (_, change, said) => {
    expect(problems(change)).toMatch(said);
  });
});

describe('before it is sighted', () => {
  it('cannot be made for, and is not listed', () => {
    const state = newState(world, 1);
    expect(knownSettlements(world, state)).toEqual([]);
    for (const id of ids) {
      expect(refusal(state, callAt(id))).toBe('No settlement of that name is known.');
    }
    expect(listedCalls(state)).toEqual([]);
    expect(refusal(state, callAt('atlantis'))).toBe('No settlement of that name is known.');
  });

  it('is told of once when it first comes into sight, and stays known after', () => {
    const state = newState(world, 1);
    // South of Mogadishu, out of sight of Barawa, and heading for it.
    state.place = { kind: 'sea', position: { longitude: 46.5, latitude: -0.5 } };
    state.departed = { port: 'calicut', day: 0 };
    state.food = state.water = 400;
    play(state, { type: 'steer', heading: 297 });
    const sighted: string[] = [];
    for (let day = 0; day < 6; day += 1) {
      for (const event of play(state, { type: 'advanceTime', steps: stepsPerDay })) {
        if (event.type === 'settlementSighted') sighted.push(event.settlement);
      }
    }
    expect(sighted.filter((id) => id === 'barawa')).toEqual(['barawa']);
    expect(new Set(sighted).size).toBe(sighted.length);
    // Far off again, it is known still.
    state.place = { kind: 'sea', position: { longitude: 65, latitude: 10 } };
    expect(knownSettlements(world, state).map((entry) => entry.id)).toContain('barawa');
    expect(listedCalls(state)).toContain('barawa');
  });
});

describe('a call at a settlement', () => {
  it('ends the course there: no port called, no voyage made, nothing in the ledger', () => {
    const state = newState(world, 1);
    see(world, state.seen, settlementAnchorage(world, 'barawa'));
    state.place = { kind: 'sea', position: { longitude: 46, latitude: 0 } };
    state.departed = { port: 'calicut', day: 0 };
    state.food = state.water = 400;
    const before = structuredClone({ ledger: state.ledger, portsCalled: state.portsCalled, voyages: state.voyages });
    const events = sailTo(state, 'barawa');
    expect(events.filter((event) => event.type === 'calledAt')).toEqual([{ type: 'calledAt', settlement: 'barawa' }]);
    expect(events.filter((event) => event.type === 'arrived')).toEqual([]);
    expect(state.course).toBeNull();
    state.silver = 5000;
    play(state, { type: 'buy', good: 'rice', quantity: 1 });
    play(state, { type: 'sleep' });
    expect({ ledger: state.ledger, portsCalled: state.portsCalled, voyages: state.voyages }).toEqual(before);
    expect(Object.values(state.lastTradeDay).every((day) => day === null)).toBe(true);
    // She is still out of the port she left.
    expect(state.departed?.port).toBe('calicut');
  });

  it('is left by a course to a city or by steering', () => {
    const state = at('barawa');
    expect(refusal(state, callAt('barawa'))).toBe('The ship is already there.');
    const steered = structuredClone(state);
    play(steered, { type: 'steer', heading: 120 });
    play(steered, { type: 'advanceTime', steps: 1 });
    expect(steered.place.kind).toBe('sea');
    play(state, { type: 'setCourse', destination: { kind: 'port', port: 'mogadishu' } });
    play(state, { type: 'advanceTime', steps: 1 });
    expect(state.place.kind).toBe('sea');
  });

  it('lets no one ask for what is not there, and says why', () => {
    const state = at('barawa');
    const turn = 'autumn-turn';
    expect([
      refusal(state, { type: 'hireCrew', count: 1 }),
      refusal(state, { type: 'dismissCrew', count: 1 }),
      refusal(state, { type: 'repair', points: 1 }),
      refusal(state, { type: 'buyShip', ship: 'mtepe' }),
      refusal(state, { type: 'askAudience' }),
      refusal(state, { type: 'retire' }),
      refusal(state, { type: 'waitForWind', change: turn }),
    ]).toEqual([
      'A settlement has no crew for hire.',
      'Crew cannot be paid off at a settlement: only in port.',
      'A settlement has no shipyard.',
      'A settlement has no shipyard.',
      'A settlement has no ruler to see.',
      'You can retire only in a city, not at a settlement.',
      'At a settlement the wind is waited for only a day at a time.',
    ]);
    const types = new Set(legalCommands(state, world).map((command) => command.type));
    for (const type of ['hireCrew', 'dismissCrew', 'repair', 'buyShip', 'askAudience', 'retire', 'waitForWind'] as const) {
      expect(types).not.toContain(type);
    }
    for (const type of ['buySupplies', 'putAshore', 'buy', 'sleep', 'setCourse', 'steer'] as const) expect(types).toContain(type);
  });

  it('wears the hull there as at sea', () => {
    // Whatever blows there on the day is made to count as a gale.
    const name = windAt(world, 1, settlementAnchorage(world, 'massawa'), 0).name;
    const rough = { ...world, sailing: { ...world.sailing, galeStrengthName: name } };
    const state = at('massawa');
    const full = state.ship.hull;
    expect(dispatch(state, { type: 'sleep' }, rough).ok).toBe(true);
    expect(state.ship.hull).toBe(full - world.sailing.galeDamagePerDay);
  });

  it('charges wages and eats as a day at sea does', () => {
    const lying = at('massawa');
    const afloat = structuredClone(lying);
    afloat.place = { kind: 'sea', position: settlementAnchorage(world, 'massawa') };
    const silver = lying.silver;
    for (let day = 0; day < 5; day += 1) {
      play(lying, { type: 'sleep' });
      play(afloat, { type: 'advanceTime', steps: stepsPerDay });
    }
    expect(silver - lying.silver).toBe(5 * lying.ship.crew * world.upkeep.wagePerCrewPerDay);
    expect([lying.silver, lying.food, lying.water, lying.ship.hull]).toEqual([afloat.silver, afloat.food, afloat.water, afloat.ship.hull]);
    expect(lying.food).toBeLessThan(200);
  });
});

describe('food and water at a settlement', () => {
  it('cost what the data says, which is more than in a city, and can be put ashore', () => {
    const state = at('barawa');
    play(state, { type: 'buySupplies', food: 100, water: 100 });
    expect(20_000 - state.silver).toBe(barawa.foodPricePer100 + barawa.waterPricePer100);
    expect(state.food).toBe(300);
    play(state, { type: 'putAshore', days: 1 });
    expect(state.food).toBeLessThan(300);
    state.silver = 1;
    expect(refusal(state, { type: 'buySupplies', food: 100, water: 0 })).toBe('There is not enough silver for these supplies.');
  });
});

describe('the little trade at a settlement', () => {
  it('brings a unit back restockDays after the day it was taken, and one more each restockDays after until full', () => {
    const state = at('barawa');
    const { good, stock, restockDays } = barawa.sells;
    const held = () => state.settlements['barawa']!.stock;
    const wait = (days: number) => {
      for (let day = 0; day < days; day += 1) {
        state.food = state.water = 400;
        play(state, { type: 'sleep' });
      }
    };
    // Some days into the calendar, so that the count is seen to run from the purchase.
    wait(7);
    play(state, { type: 'buy', good, quantity: 1 });
    wait(3);
    // A second taken while one is on its way does not put it off.
    play(state, { type: 'buy', good, quantity: 1 });
    wait(restockDays - 4);
    expect(held()).toBe(stock - 2);
    wait(1);
    expect(held()).toBe(stock - 1);
    wait(restockDays - 1);
    expect(held()).toBe(stock - 1);
    wait(1);
    expect([held(), state.settlements['barawa']!.restockOn]).toEqual([stock, null]);
  });

  it('wants one unit more recoverDays after the day it was sold one', () => {
    const state = at('barawa');
    const { good, units, recoverDays } = barawa.buys[0]!;
    state.cargo[good] = 2;
    state.cargoFrom[good] = { cambay: 2 };
    state.food = state.water = 400;
    for (let day = 0; day < 7; day += 1) play(state, { type: 'sleep' });
    play(state, { type: 'sell', good, quantity: 1 });
    for (let day = 1; day < recoverDays; day += 1) play(state, { type: 'sleep' });
    expect(state.settlements['barawa']!.wants[good]).toBe(units - 1);
    play(state, { type: 'sleep' });
    expect(state.settlements['barawa']!.wants[good]).toBe(units);
  });

  it('hands over first what was bought at this place, of a good sold to it', () => {
    const state = at('barawa');
    // No settlement buys what it sells, so such a lot is put aboard by hand.
    state.cargo['cotton-cloth'] = 6;
    state.cargoFrom['cotton-cloth'] = { cambay: 4, barawa: 2 };
    play(state, { type: 'sell', good: 'cotton-cloth', quantity: 3 });
    expect(state.cargoFrom['cotton-cloth']).toEqual({ cambay: 3 });
  });

  it('is found out by the checks if it holds more than the data allows', () => {
    const state = at('barawa');
    state.settlements['barawa']!.stock = barawa.sells.stock + 1;
    expect(checkInvariants(world, state).join('; ')).toContain('The stock at barawa is');
  });

  it('will not let a day be waited with a heading or a course set', () => {
    const steering = at('barawa');
    play(steering, { type: 'steer', heading: 120 });
    const bound = at('barawa');
    play(bound, { type: 'setCourse', destination: { kind: 'port', port: 'mogadishu' } });
    for (const state of [steering, bound]) {
      expect(state.place.kind).toBe('settlement');
      expect(refusal(state, { type: 'sleep' })).not.toBeNull();
      expect(legalCommands(state, world).map((each) => each.type)).not.toContain('sleep');
    }
  });

  it('saves the game on a call', () => {
    expect(autosaveDue({ reason: 'command', changed: true, daysSince: 0, everyDays: 30, events: [{ type: 'calledAt', settlement: 'barawa' }] })).toBe(true);
  });

  it('sells its one good at its price, no more than it has, and has one more by the day', () => {
    const state = at('barawa');
    const { good, price, stock, restockDays } = barawa.sells;
    expect(refusal(state, { type: 'buy', good: 'pepper', quantity: 1 })).toBe('Barawa does not sell pepper.');
    expect(refusal(state, { type: 'buy', good, quantity: stock + 1 })).toBe(`There are only ${stock} to be had.`);
    play(state, { type: 'buy', good, quantity: stock });
    expect([state.silver, state.cargo[good], state.cargoFrom[good]]).toEqual([20_000 - stock * price, stock, { barawa: stock }]);
    expect(refusal(state, { type: 'buy', good, quantity: 1 })).toBe('There is none to be had just now.');
    state.food = state.water = 400;
    for (let day = 0; day < 2 * restockDays; day += 1) play(state, { type: 'sleep' });
    expect(state.settlements['barawa']!.stock).toBe(2);
    for (let day = 0; day < 10 * restockDays; day += 1) {
      state.food = state.water = 400;
      state.silver = 20_000;
      play(state, { type: 'sleep' });
    }
    expect(state.settlements['barawa']!.stock).toBe(stock);
  });

  it('refuses a purchase there is not the silver or the room for', () => {
    const state = at('barawa');
    state.silver = barawa.sells.price - 1;
    expect(refusal(state, { type: 'buy', good: 'rice', quantity: 1 })).toBe('There is not enough silver to buy that.');
    state.silver = 20_000;
    state.food = 40 * 60;
    expect(refusal(state, { type: 'buy', good: 'rice', quantity: 1 })).toBe('There is not room in the hold for that.');
  });

  it('buys few goods, pays its price, takes only so many, and wants one more by the day', () => {
    const state = at('barawa');
    const [row] = barawa.buys;
    const { good, price, units, recoverDays } = row!;
    expect(refusal(state, { type: 'sell', good: 'pepper', quantity: 1 })).toBe('Barawa does not buy pepper.');
    expect(refusal(state, { type: 'sell', good, quantity: 1 })).toBe('There is none aboard to sell.');
    state.cargo[good] = units + 2;
    state.cargoFrom[good] = { cambay: units + 2 };
    expect(refusal(state, { type: 'sell', good, quantity: units + 1 })).toBe(`Barawa will take only ${units} more.`);
    play(state, { type: 'sell', good, quantity: units });
    expect([state.silver, state.cargo[good]]).toEqual([20_000 + units * price, 2]);
    expect(refusal(state, { type: 'sell', good, quantity: 1 })).toBe('Barawa wants no more just now.');
    state.food = state.water = 400;
    for (let day = 0; day < recoverDays; day += 1) play(state, { type: 'sleep' });
    expect(state.settlements['barawa']!.wants[good]).toBe(1);
  });

  it('is closed with the rest once the sailing days are over, but a course home is not', () => {
    const state = at('barawa');
    state.cargo['cotton-cloth'] = 2;
    state.cargoFrom['cotton-cloth'] = { cambay: 2 };
    state.step = 366 * stepsPerDay * (world.career.careerLastYear - world.config.startDate.year + 1);
    expect(dayNumber(state, world)).toBeGreaterThan(0);
    for (const command of [{ type: 'buy', good: 'rice', quantity: 1 }, { type: 'sell', good: 'cotton-cloth', quantity: 1 }, { type: 'sleep' }] as const) {
      expect(refusal(state, command)).toMatch(/time to retire/);
      expect(legalCommands(state, world).map((each) => each.type)).not.toContain(command.type);
    }
    play(state, { type: 'setCourse', destination: { kind: 'port', port: 'mogadishu' } });
  });
});

describe('a saved game and the settlements', () => {
  it('gives back a ship at one, or bound for one, with its stock and appetite', () => {
    const state = at('barawa');
    play(state, { type: 'buy', good: 'rice', quantity: 2 });
    const bound = structuredClone(state);
    see(world, bound.seen, settlementAnchorage(world, 'kismayo'));
    play(bound, callAt('kismayo'));
    for (const each of [state, bound]) {
      const loaded = fromSave(world, toSave(world, each));
      expect(loaded.ok && hashState(loaded.state)).toBe(hashState(each));
    }
  });

  it('loads a save from before them with every one full, and plays on as a new game would', () => {
    expect(SAVE_VERSION).toBe(12);
    const state = newState(world, 3);
    const old = structuredClone(state) as unknown as Record<string, unknown>;
    delete old['settlements'];
    delete old['meetings'];
    const body = { version: 10, summary: { port: 'calicut', day: 0, silver: state.silver }, state: old };
    const loaded = fromSave(world, JSON.stringify({ format: 'monsoon-save', ...body, goodsSources: true, checksum: hashState(body) }));
    expect(loaded.ok ? hashState(loaded.state) : loaded.reason).toBe(hashState(state));
  });

  it('gives the same game for the same commands', () => {
    const run = () => {
      const state = at('kismayo');
      play(state, { type: 'buy', good: 'ivory', quantity: 1 });
      for (let day = 0; day < 20; day += 1) play(state, { type: 'sleep' });
      play(state, { type: 'setCourse', destination: { kind: 'port', port: 'malindi' } });
      for (let day = 0; day < 6; day += 1) play(state, { type: 'advanceTime', steps: stepsPerDay });
      return hashState(state);
    };
    expect(run()).toBe(run());
  });

});

describe('the favors and the settlements', () => {
  it('never send a captain to one, nor count one as a source or a buyer', () => {
    for (const patron of world.patrons.patrons) {
      for (const good of world.goods) {
        for (const place of [...suppliers(world, patron, good.id), ...payingPorts(world, patron, good.id)]) {
          expect(ids).not.toContain(place);
        }
      }
    }
  });
});

describe('a city’s name plate and a settlement’s huts', () => {
  // Barawa put where Mogadishu's plate, on its own side, would lie over its huts.
  const mogadishu = world.ports.find((port) => port.id === 'mogadishu')!;
  const moved = { ...barawa, longitude: mogadishu.longitude - 1.2, latitude: mogadishu.latitude + 0.1 };
  const crowded = { ...world, settlements: [moved] };
  const view = { lon0: 30, latTop: 31, ppd: 30 };
  // All that is asked of a canvas here is how wide a name is.
  const context = { font: '', measureText: (text: string) => ({ width: text.length * 10 }) } as unknown as CanvasRenderingContext2D;
  const { x, y } = project(view, moved);
  const huts = { x, y: y - 3 };

  it('has the plate take another side once the huts are known, so that both show', () => {
    // Before they are known the plate lies there, and says nothing of them.
    expect(townAt(context, crowded, view, huts, [])).toBe('mogadishu');
    expect(townAt(context, crowded, view, huts, ['barawa'])).toBeNull();
    expect(settlementAt(context, crowded, view, huts, ['barawa'])).toBe('barawa');
  });
});

describe('a settlement on a coast the monsoon closes', () => {
  const coast = 'West coast of India';
  const sailingFor = (destination: Place) => {
    // Off Arabia in late May, some days short of Lahari Bandar.
    for (let day = 20; day <= 31; day += 1) {
      const state = at('lahari-bandar');
      state.place = { kind: 'sea', position: { longitude: 61, latitude: 20 } };
      state.departed = { port: 'aden', day: 0 };
      state.step = toDayNumber({ year: 1481, month: 5, day }, world.config.startDate) * stepsPerDay;
      see(world, state.seen, settlementAnchorage(world, 'lahari-bandar'));
      const estimate = estimateVoyage(world, state, destination);
      if (!estimate.ok) continue;
      const perils = voyagePerils(world, state, estimate.route, destination.kind === 'port');
      if (perils.some((peril) => peril.coast === coast)) return perils;
    }
    return [];
  };

  it('warns of the closed coast on the way there, as it does for a city on it', () => {
    for (const destination of [{ kind: 'settlement', settlement: 'lahari-bandar' }, { kind: 'port', port: 'cambay' }] as const) {
      const words = perilWarnings(world, sailingFor(destination), 100).join(' ');
      expect(words, destination.kind).toContain(coast.replace('West', 'west'));
    }
  });

  it('refuses a course there in the closed season in the words used for a city', () => {
    const state = at('lahari-bandar');
    state.place = { kind: 'sea', position: { longitude: 61, latitude: 20 } };
    state.step = toDayNumber({ year: 1481, month: 7, day: 10 }, world.config.startDate) * stepsPerDay;
    see(world, state.seen, settlementAnchorage(world, 'lahari-bandar'));
    const said = refusal(state, callAt('lahari-bandar'));
    expect(said).toContain('The coast is closed');
    expect(refusal(state, { type: 'setCourse', destination: { kind: 'port', port: 'cambay' } })).toBe(said);
  });
});
