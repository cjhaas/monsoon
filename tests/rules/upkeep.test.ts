import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildWorld, dailyCost, daysToPutAshore, dispatch, foodDays, hashState, holdFree, holdUsed, putAshoreAmounts, shipType, waterDays,
  type Command, type GameState, type SimEvent, type World,
} from '../../src/sim';
import { newState, rawData } from './helpers';
import { fixedWorld } from './fixed-data';

const world = fixedWorld();
const { stepsPerDay } = world.config;
const rules = world.upkeep;

/** A new game, with the crew and ship as the data gives them, adrift if asked. */
function game(changes: Partial<GameState> & { crew?: number; atSea?: boolean } = {}): GameState {
  const { crew, atSea, ...rest } = changes;
  const state = Object.assign(newState(world, 1), rest);
  if (crew !== undefined) state.ship.crew = crew;
  if (atSea) state.place = { kind: 'sea', position: { longitude: 65, latitude: 10 } };
  return state;
}

function passDays(state: GameState, days = 1, w: World = world): SimEvent[] {
  const result = dispatch(state, { type: 'advanceTime', steps: days * stepsPerDay }, w);
  if (!result.ok) throw new Error(result.reason);
  return result.events;
}

function refused(state: GameState, command: Command): string {
  const before = hashState(state);
  const result = dispatch(state, command, world);
  if (result.ok) throw new Error('the command was done');
  expect(hashState(state)).toBe(before);
  return result.reason;
}

function accepted(state: GameState, command: Command): void {
  expect(dispatch(state, command, world)).toMatchObject({ ok: true });
}

describe('a new game', () => {
  it('has its silver and 30 days of food and water, which fit the hold', () => {
    const state = game();
    expect([state.silver, state.owed]).toEqual([1500, 0]);
    expect([state.food, state.water]).toEqual([360, 360]);
    expect([foodDays(world, state), waterDays(world, state)]).toEqual([30, 30]);
    expect(holdUsed(world, state)).toBe(24); // 9 for food, 15 (rounded up) for water
    expect(holdFree(world, state)).toBe(shipType(world, state.ship).holdSpace - 24);
  });
});

describe('food and water', () => {
  it('are used by each person each day at sea', () => {
    const state = game({ atSea: true });
    passDays(state, 3);
    expect(state.food).toBe(360 - 3 * 12 * rules.foodPerCrewPerDay);
    expect(state.water).toBe(360 - 3 * 12 * rules.waterPerCrewPerDay);
  });

  it('are not used in port', () => {
    const state = game();
    passDays(state, 3);
    expect([state.food, state.water]).toEqual([360, 360]);
  });

  it.each([
    ['food', { food: 5 }, [{ type: 'crewDied', count: 1, cause: 'hunger' }], 11],
    ['water', { water: 5 }, [{ type: 'crewDied', count: 2, cause: 'thirst' }], 10],
    [
      'both',
      { food: 0, water: 0 },
      [{ type: 'crewDied', count: 1, cause: 'hunger' }, { type: 'crewDied', count: 2, cause: 'thirst' }],
      9,
    ],
  ])('running out of %s kills crew, eating the last of it', (_name, stores, events, crew) => {
    const state = game({ atSea: true, ...stores });
    expect(passDays(state)).toEqual(events);
    expect(state.ship.crew).toBe(crew);
    for (const [name, left] of Object.entries(state)) {
      if (name in stores) expect(left).toBe(0);
    }
  });

  it('never kill the crew below the minimum', () => {
    const state = game({ atSea: true, food: 0, water: 0, crew: 4 });
    expect(passDays(state)).toEqual([
      { type: 'crewDied', count: 1, cause: 'hunger' },
      { type: 'crewDied', count: 1, cause: 'thirst' },
    ]);
    passDays(state, 5);
    expect(state.ship.crew).toBe(rules.minimumCrew);
  });
});

describe('wages and port charges', () => {
  it('in port are wages and keep', () => {
    const state = game();
    expect(dailyCost(world, state)).toBe(12 * (rules.wagePerCrewPerDay + rules.portUpkeepPerCrewPerDay));
    passDays(state, 2);
    expect(state.silver).toBe(1500 - 2 * 24);
  });

  it('at sea are wages only', () => {
    const state = game({ atSea: true });
    expect(dailyCost(world, state)).toBe(12 * rules.wagePerCrewPerDay);
    passDays(state, 2);
    expect(state.silver).toBe(1500 - 2 * 12);
  });

  it('that cannot be paid are owed, reported, and paid first when silver comes', () => {
    const state = game({ atSea: true, silver: 5 });
    expect(passDays(state)).toEqual([{ type: 'wagesUnpaid', owed: 7 }]);
    expect([state.silver, state.owed]).toEqual([0, 7]);
    state.silver = 100;
    expect(passDays(state)).toEqual([]);
    expect([state.silver, state.owed]).toEqual([100 - 7 - 12, 0]);
  });

  it('owed in port lose one crew a day, down to the minimum', () => {
    const state = game({ silver: 0, crew: 5, cargo: { pepper: 1 } }); // cargo aboard: no stake
    expect(passDays(state)).toEqual([{ type: 'wagesUnpaid', owed: 10 }, { type: 'crewLeft', count: 1 }]);
    expect(state.ship.crew).toBe(4);
    passDays(state);
    expect(state.ship.crew).toBe(3);
    passDays(state, 10);
    expect(state.ship.crew).toBe(rules.minimumCrew);
  });

  it('owed at sea lose nobody', () => {
    const state = game({ atSea: true, silver: 0 });
    passDays(state, 5);
    expect([state.ship.crew, state.owed]).toEqual([12, 60]);
  });

  it('paid in full lose nobody', () => {
    const state = game({ silver: 240, cargo: { pepper: 1 } });
    passDays(state, 10);
    expect([state.ship.crew, state.silver, state.owed]).toEqual([12, 0, 0]);
  });
});

describe('hiring and dismissing', () => {
  it('hires for silver', () => {
    const state = game();
    accepted(state, { type: 'hireCrew', count: 3 });
    expect([state.ship.crew, state.silver]).toEqual([15, 1500 - 3 * rules.hireCostPerCrew]);
  });

  it.each([
    ['past what the ship holds', {}, 9, /no more than 20 crew/],
    ['without the silver', { silver: 14 }, 3, /not enough silver/],
    ['while wages are owed', { owed: 1, silver: 0 }, 1, /will not sign on while wages are owed/],
    ['at sea', { atSea: true }, 1, /only in port/],
  ])('refuses to hire %s', (_name, changes, count, reason) => {
    expect(refused(game(changes), { type: 'hireCrew', count })).toMatch(reason);
  });

  it('dismisses, down to the minimum', () => {
    const state = game();
    accepted(state, { type: 'dismissCrew', count: 10 });
    expect([state.ship.crew, state.silver]).toEqual([2, 1500]);
    expect(refused(state, { type: 'dismissCrew', count: 1 })).toMatch(/fewer than 2 crew/);
    expect(refused(game({ atSea: true }), { type: 'dismissCrew', count: 1 })).toMatch(/only in port/);
  });
});

describe('buying supplies', () => {
  it('costs silver by the hundred rations, each rounded up, and fills the hold', () => {
    const state = game({ food: 0, water: 0 });
    accepted(state, { type: 'buySupplies', food: 41, water: 26 });
    expect([state.food, state.water]).toEqual([41, 26]);
    expect(state.silver).toBe(1500 - 21 - 3); // 20.5 and 2.6, rounded up
    expect(holdUsed(world, state)).toBe(2 + 2); // 41 of 40 and 26 of 25 each need a second unit
  });

  it('may be all of one kind', () => {
    const state = game();
    accepted(state, { type: 'buySupplies', food: 0, water: 25 });
    expect(state.water).toBe(385);
  });

  it('fills the hold to the last unit and no further', () => {
    const state = game({ food: 0, water: 0 });
    accepted(state, { type: 'buySupplies', food: 60 * 40, water: 0 });
    expect(holdFree(world, state)).toBe(0);
    expect(refused(state, { type: 'buySupplies', food: 0, water: 1 })).toMatch(/not room in the hold/);
  });

  it.each([
    ['without the silver', { silver: 1 }, 100, 0, /not enough silver/],
    ['nothing', {}, 0, 0, /Nothing was asked for/],
    ['at sea', { atSea: true }, 10, 10, /only in port/],
  ])('is refused %s', (_name, changes, food, water, reason) => {
    expect(refused(game(changes), { type: 'buySupplies', food, water })).toMatch(reason);
  });
});

describe('putting food and water ashore', () => {
  it('takes those days of each, pays nothing and frees the room', () => {
    const state = game();
    accepted(state, { type: 'putAshore', days: 10 });
    expect([state.food, state.water]).toEqual([240, 240]);
    expect(state.silver).toBe(1500);
    expect(holdUsed(world, state)).toBe(16); // 6 for food and 10 for water, from 24
  });

  it('says beforehand what the command then takes and frees', () => {
    const state = game();
    expect(putAshoreAmounts(world, state, 10)).toEqual({ food: 120, water: 120, room: 8 });
    expect(hashState(state)).toBe(hashState(game()));
  });

  it('names the room that is then really freed, however the rations fall in the hold', () => {
    // 360 of each fill 9 units of food and 15 of water; a day taken off frees one of them, not two.
    expect(putAshoreAmounts(world, game(), 1).room).toBe(1);
    const stores: [number, number][] = [[360, 360], [41, 26], [125, 40], [480, 75]];
    for (const [food, water] of stores) {
      for (let days = 1; days <= daysToPutAshore(world, game({ food, water })); days += 1) {
        const state = game({ food, water });
        const before = holdUsed(world, state);
        const { room } = putAshoreAmounts(world, state, days);
        accepted(state, { type: 'putAshore', days });
        expect(before - holdUsed(world, state), `${food} and ${water}, ${days} days`).toBe(room);
      }
    }
  });

  it('counts an envoy\u2019s party among those the days are for', () => {
    const state = game();
    state.favours.push({ kind: 'envoy', party: 'aboard' } as GameState['favours'][number]);
    const mouths = state.ship.crew + world.patrons.envoyPartySize;
    expect(mouths).toBeGreaterThan(state.ship.crew);
    expect(daysToPutAshore(world, state)).toBe(Math.ceil(360 / mouths));
    accepted(state, { type: 'putAshore', days: 10 });
    expect([state.food, state.water]).toEqual([360 - 10 * mouths, 360 - 10 * mouths]);
  });

  it('goes by those aboard now, a part day counted as one and no more taken than there is', () => {
    const state = game({ food: 30, water: 12 }); // two and a half days of food, one of water, for 12
    expect(daysToPutAshore(world, state)).toBe(3);
    accepted(state, { type: 'putAshore', days: 2 });
    expect([state.food, state.water]).toEqual([6, 0]);
    accepted(state, { type: 'putAshore', days: 1 });
    expect([state.food, state.water, holdUsed(world, state)]).toEqual([0, 0, 0]);
  });

  it.each([
    ['nothing', {}, 0, /Nothing was asked for/],
    ['more than is aboard', {}, 31, /not that much aboard/],
    ['with nothing aboard', { food: 0, water: 0 }, 1, /not that much aboard/],
    ['at sea', { atSea: true }, 1, /only in port/],
  ])('is refused %s', (_name, changes, days, reason) => {
    expect(refused(game(changes), { type: 'putAshore', days })).toMatch(reason);
  });

  it('is allowed all that is aboard', () => {
    const state = game();
    accepted(state, { type: 'putAshore', days: 30 });
    expect([state.food, state.water]).toEqual([0, 0]);
  });
});

describe('any run of commands', () => {
  const whole = fc.oneof(fc.integer({ min: -3, max: 30 }), fc.integer({ min: 0, max: 3000 }), fc.constant(1.5));
  const goodIds = world.goods.map((good) => good.id);
  const anyPort = fc.constantFrom(...world.ports.map((port) => port.id));
  const command = fc.oneof(
    fc.record({ type: fc.constant('advanceTime'), steps: fc.integer({ min: -1, max: 60 * stepsPerDay }) }),
    fc.record({
      type: fc.constant('setCourse'),
      destination: fc.record({
        kind: fc.constant('port'),
        port: fc.constantFrom(...world.ports.map((port) => port.id), 'lisbon'),
      }),
    }),
    fc.record({ type: fc.constant('clearCourse') }),
    fc.record({ type: fc.constant('hireCrew'), count: whole }),
    fc.record({ type: fc.constant('dismissCrew'), count: whole }),
    fc.record({ type: fc.constant('buySupplies'), food: whole, water: whole }),
    fc.record({ type: fc.constant('sleep') }),
    fc.record({ type: fc.constant('putAshore'), days: whole }),
    fc.record({
      type: fc.constant('waitForWind'),
      change: fc.constantFrom('spring-turn', 'autumn-turn', 'closes:west-india', 'opens:west-india', 'none'),
    }),
    fc.record({ type: fc.constant('repair'), points: whole }),
    fc.record({ type: fc.constant('buyShip'), ship: fc.constantFrom(...world.ships.map((ship) => ship.id), 'raft') }),
    fc.record({ type: fc.constantFrom('buy', 'sell'), good: fc.constantFrom(...goodIds, 'silk'), quantity: whole }),
  );

  it('keeps every amount whole and in bounds, and refusals change nothing', async () => {
    await fc.assert(
      fc.property(fc.nat(100_000), fc.nat(5000), anyPort, fc.nat(100), fc.array(command, { maxLength: 40 }), (seed, silver, port, hull, commands) => {
        const state = newState(world, seed);
        state.silver = silver;
        state.ship.hull = hull;
        state.place = { kind: 'port', port };
        let sold = false;
        for (const next of commands) {
          const before = hashState(state);
          const result = dispatch(state, next, world);
          if (!result.ok) expect(hashState(state)).toBe(before);
          else if (next.type === 'sell') sold = true;
          const type = shipType(world, state.ship);
          for (const amount of [state.silver, state.food, state.water, state.owed, state.ship.hull]) {
            expect(Number.isInteger(amount) && amount >= 0).toBe(true);
          }
          const stocks = Object.values(state.markets).flatMap((port) => Object.values(port));
          expect(stocks.every((stock) => Number.isInteger(stock) && stock >= 1)).toBe(true);
          expect(Object.values(state.cargo).every((units) => Number.isInteger(units) && units >= 0)).toBe(true);
          expect(Number.isInteger(state.ship.crew)).toBe(true);
          expect(state.ship.crew).toBeGreaterThanOrEqual(rules.minimumCrew);
          expect(state.ship.crew).toBeLessThanOrEqual(type.crewMaximum);
          expect(holdUsed(world, state)).toBeLessThanOrEqual(type.holdSpace);
          // Only a sale or a stake can leave silver in hand while wages are owed.
          if (state.owed > 0 && !sold && state.stakes === 0) expect(state.silver).toBe(0);
        }
      }),
      { numRuns: 40, seed: 1480 },
    );
  }, 30_000);
});

describe('a broken upkeep.json is refused', () => {
  it.each<[string, (upkeep: Record<string, unknown>) => void, RegExp]>([
    ['a negative wage', (u) => (u.wagePerCrewPerDay = -1), /^upkeep\.json, field wagePerCrewPerDay: /],
    ['a missing field', (u) => delete u.minimumCrew, /^upkeep\.json, field minimumCrew: /],
    ['an unknown field', (u) => (u.rum = 1), /^upkeep\.json, field rum: unknown field$/],
    ['no supply button', (u) => (u.supplyDaysOffered = []), /^upkeep\.json, field supplyDaysOffered: /],
    ['part of a day of supplies', (u) => (u.supplyDaysOffered = [1.5]), /^upkeep\.json, field supplyDaysOffered/],
  ])('with %s', (_name, change, message) => {
    const files = rawData();
    change(files['upkeep.json'] as Record<string, unknown>);
    const result = buildWorld(files);
    expect(result.ok ? [] : result.problems).toEqual([expect.stringMatching(message)]);
  });
});
