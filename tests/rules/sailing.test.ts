import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  closedSeason, closedZonesAt, crewSlowing, crewSpeedLoss, hullWorn, voyagePerils, courseDaysLeft, headingAlong, pointAlong, turnShifts, windAt, dispatch, estimateVoyage, nextStepKm, hashState, isSea, shipPosition, speedKmPerDay, tileAt, tileCentre, toDayNumber,
  type Command, type GameState, type Place, type Position, type ShipState, type World,
} from '../../src/sim';
import { shortOfCrewAtSeaWords, storesDaysWords } from '../../src/ui/sailing-words';
import { newState, testWorld } from './helpers';
import { fixedWorld } from './fixed-data';

const world = testWorld();
const { grid, sailing } = world;
const { stepsPerDay, maxStepsPerCommand } = world.config;
/** Both turns always on their usual days. */
const usual: World = { ...world, wind: { ...world.wind, maxShiftDays: 0 } };

const day = (month: number, date: number, year = 1481) =>
  toDayNumber({ year, month, day: date }, world.config.startDate);

const toPort = (port: string) => ({ kind: 'port', port }) as const;
const toSea = (longitude: number, latitude: number) =>
  ({ kind: 'sea', position: { longitude, latitude } }) as const;
const sail = (destination: Place): Command => ({ type: 'setCourse', destination });

function inPort(w: World, port: string, today: number, seed = 1): GameState {
  const state = newState(w, seed);
  state.place = toPort(port);
  state.step = today * stepsPerDay;
  // Stores enough for any voyage, so that these tests are about sailing alone.
  state.food = state.water = 1_000_000;
  return state;
}

function send(w: World, state: GameState, command: Command) {
  const result = dispatch(state, command, w);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

/** Passes time until the course is finished, returning the days it took. */
function voyage(w: World, state: GameState, eachStep?: () => void): number {
  let steps = 0;
  while (state.course !== null) {
    steps += send(w, state, { type: 'advanceTime', steps: eachStep ? 1 : maxStepsPerCommand }).steps;
    eachStep?.();
    if (steps > 2000 * stepsPerDay) throw new Error('the voyage never ends');
  }
  return steps / stepsPerDay;
}

function crossing(w: World, from: string, to: string, today: number) {
  const state = inPort(w, from, today);
  send(w, state, sail(toPort(to)));
  return { days: voyage(w, state), state };
}

const onSea = ({ longitude, latitude }: Position) => {
  const { column, row } = tileAt(grid, longitude, latitude);
  return isSea(grid, column, row);
};

describe('ship speed', () => {
  const fullShip = (id: string): ShipState => {
    const type = world.ships.find((ship) => ship.id === id)!;
    return { type: id, hull: type.sturdiness, crew: type.crewNeeded };
  };
  const speed = (ship: ShipState, off: number, strength: number) =>
    speedKmPerDay(world, ship, 70, { toward: (70 + off) % 360, strength });

  it.each(world.ships.map((ship) => [ship.id, ship] as const))(
    '%s: with the wind beats across beats against',
    (id, type) => {
      for (const strength of [1, 1.5, 2, 2.5, 3, 3.5, 4]) {
        const [behind, across, against] = [0, 90, 180].map((off) => speed(fullShip(id), off, strength));
        expect(behind).toBeGreaterThan(across!);
        expect(across).toBeGreaterThan(against!);
        expect(against! / behind!).toBeCloseTo(type.windwardAbility, 2);
      }
    },
  );

  it('is the base speed with a moderate wind behind', () => {
    expect(speed(fullShip('sanbuq'), 0, 2)).toBeCloseTo(world.ships[0]!.baseSpeed, 9);
  });

  const anyShip = fc.record({
    type: fc.constantFrom(...world.ships.map((ship) => ship.id)),
    hull: fc.integer({ min: 0, max: 200 }),
    crew: fc.integer({ min: 0, max: 60 }),
  });
  const anyOff = fc.double({ min: 0, max: 180, noNaN: true });
  const anyStrength = fc.double({ min: 0, max: 4, noNaN: true });

  it('never falls below the floor', async () => {
    await fc.assert(
      fc.property(anyShip, anyOff, anyStrength, (ship, off, strength) => {
        expect(speed(ship, off, strength)).toBeGreaterThanOrEqual(sailing.minSpeedKmPerDay);
      }),
    );
  });

  it('is never faster with less hull or fewer crew, and extra crew change nothing', async () => {
    await fc.assert(
      fc.property(anyShip, anyOff, anyStrength, (ship, off, strength) => {
        const type = world.ships.find((entry) => entry.id === ship.type)!;
        const now = speed(ship, off, strength);
        expect(speed({ ...ship, hull: Math.max(0, ship.hull - 1) }, off, strength)).toBeLessThanOrEqual(now);
        expect(speed({ ...ship, crew: Math.max(0, ship.crew - 1) }, off, strength)).toBeLessThanOrEqual(now);
        const manned = { ...ship, crew: type.crewNeeded };
        expect(speed({ ...manned, crew: type.crewMaximum }, off, strength)).toBe(speed(manned, off, strength));
      }),
    );
  });

  it('holds to the floor exactly where it would otherwise be slower', () => {
    // Becalmed, dead against the wind, no hull and one person: far under the floor without it.
    const wreck = { type: 'sanbuq', hull: 0, crew: 1 };
    expect(speed(wreck, 180, 0)).toBe(sailing.minSpeedKmPerDay);
  });

  it('is slower with a damaged hull and a short crew', () => {
    const whole = fullShip('sanbuq');
    expect(speed({ ...whole, hull: 0 }, 0, 2)).toBeCloseTo(speed(whole, 0, 2) * sailing.hullSlowestFactor, 9);
    expect(speed({ ...whole, crew: 0 }, 0, 2)).toBeCloseTo(speed(whole, 0, 2) * sailing.crewSlowestFactor, 9);
  });

  it('loses to a short crew the share that the screens are told, and nothing with the crew it needs', () => {
    for (const type of world.ships) {
      const whole = fullShip(type.id);
      for (let crew = 0; crew <= type.crewMaximum; crew += 1) {
        const lost = crewSpeedLoss(world, { ...whole, crew });
        expect(speed({ ...whole, crew }, 0, 2)).toBeCloseTo(speed(whole, 0, 2) * (1 - lost), 9);
        expect(lost > 0).toBe(crew < type.crewNeeded);
      }
    }
  });
});

describe('the pilots’ sailing times', () => {
  const eastInApril = crossing(usual, 'mombasa', 'calicut', day(4, 24)).days;

  it('takes 20 to 30 days from Mombasa to Calicut leaving 24 April', () => {
    expect(eastInApril).toBeGreaterThanOrEqual(20);
    expect(eastInApril).toBeLessThanOrEqual(30);
  });

  it('takes far longer going back the same day', () => {
    expect(crossing(usual, 'calicut', 'mombasa', day(4, 24)).days).toBeGreaterThanOrEqual(2.5 * eastInApril);
  });

  it('takes 20 to 30 days from Calicut to Mombasa leaving 10 January', () => {
    const { days } = crossing(usual, 'calicut', 'mombasa', day(1, 10));
    expect(days).toBeGreaterThanOrEqual(20);
    expect(days).toBeLessThanOrEqual(30);
  });
});

describe('what a short crew costs as the ship goes', () => {
  const underWay = (crew: number) => {
    const state = inPort(usual, 'calicut', day(1, 10));
    send(usual, state, { type: 'steer', heading: 262 });
    state.ship.crew = crew;
    return state;
  };
  const speedWith = (w: World, state: GameState) => nextStepKm(w, state)! * stepsPerDay;
  const floorAt = (kmADay: number): World => ({ ...usual, sailing: { ...usual.sailing, minSpeedKmPerDay: kmADay } });

  it('is the share of speed lost, of which there is none with the crew it needs', () => {
    const short = underWay(9);
    expect(crewSlowing(usual, short)).toBeCloseTo(crewSpeedLoss(usual, short.ship), 9);
    expect(crewSlowing(usual, underWay(12))).toBe(0);
  });

  it('is nothing where the floor on speed leaves the crew costing nothing more', () => {
    expect(crewSlowing(floorAt(5000), underWay(9))).toBe(0);
  });

  it('is only what is lost down to the floor where the floor comes between', () => {
    const [full, short] = [speedWith(usual, underWay(12)), speedWith(usual, underWay(9))];
    const floor = (full + short) / 2;
    expect(crewSlowing(floorAt(floor), underWay(9))).toBeCloseTo(1 - floor / full, 9);
  });

  it('is reckoned along a course as along a heading, and in port as it will be at sea', () => {
    const state = inPort(usual, 'calicut', day(1, 10));
    state.ship.crew = 9;
    expect(crewSlowing(usual, state)).toBe(crewSpeedLoss(usual, state.ship));
    send(usual, state, sail(toPort('colombo')));
    expect(crewSlowing(floorAt(5000), state)).toBe(0);
    expect(crewSlowing(usual, state)).toBeCloseTo(crewSpeedLoss(usual, state.ship), 9);
  });

  it('is reckoned on the leg the ship is on, where the course has turned', () => {
    // North-east into the winter wind, then a long way back before it; the ship is on the second leg.
    const points = [{ longitude: 65, latitude: 10 }, { longitude: 66, latitude: 11 }, { longitude: 60, latitude: 5 }];
    const at = (crew: number) => {
      const state = inPort(usual, 'calicut', day(1, 10));
      state.ship.crew = crew;
      state.place = { kind: 'sea', position: pointAlong({ points }, 400) };
      state.course = { points, lengthKm: 1100, sailedKm: 400, destinationPort: null };
      return state;
    };
    const [full, short] = [speedWith(usual, at(12)), speedWith(usual, at(9))];
    const floor = (full + short) / 2;
    expect(crewSlowing(floorAt(floor), at(9))).toBeCloseTo(1 - floor / full, 9);
  });

  it('gives the days of stores as under one while there is anything aboard and no whole day', () => {
    expect(storesDaysWords(0, 5, 0)).toBe('under 1 day');
    expect(storesDaysWords(0, 0, 7)).toBe('under 1 day');
    expect(storesDaysWords(0, 0, 0)).toBe('0 days');
    expect(storesDaysWords(1, 20, 20)).toBe('1 day');
    expect(storesDaysWords(3, 40, 40)).toBe('3 days');
  });

  it('is named to the nearest whole percent, or not at all', () => {
    expect(shortOfCrewAtSeaWords(9, 12, 0.15000000000000002)).toBe('Short of crew: 9 of 12, 15% slower');
    expect(shortOfCrewAtSeaWords(10, 24, 0.35)).toBe('Short of crew: 10 of 24, 35% slower');
    expect(shortOfCrewAtSeaWords(9, 12, 0)).toBe('Short of crew: 9 of 12');
  });
});

describe('a short crew', () => {
  it('makes a real voyage take longer', () => {
    const full = crossing(usual, 'calicut', 'colombo', day(1, 10));
    const state = inPort(usual, 'calicut', day(1, 10));
    state.ship.crew = 5;
    send(usual, state, sail(toPort('colombo')));
    expect(voyage(usual, state)).toBeGreaterThan(full.days);
  });
});

describe('the closed coast', () => {
  it('keeps ships in Cambay, Goa, Calicut and Cochin in July, and no others', () => {
    for (const port of world.ports) {
      const state = inPort(usual, port.id, day(7, 15));
      const before = hashState(state);
      const elsewhere = port.id === 'colombo' ? 'aden' : 'colombo';
      const result = dispatch(state, sail(toPort(elsewhere)), usual);
      const closed = ['cambay', 'goa', 'calicut', 'cochin'].includes(port.id);
      expect(result.ok, port.id).toBe(!closed);
      if (!result.ok) {
        expect(result.reason).toMatch(/closed: no ship may leave/);
        expect(hashState(state)).toBe(before);
      }
    }
    expect(dispatch(inPort(usual, 'calicut', day(1, 15)), sail(toPort('colombo')), usual).ok).toBe(true);
  });

  it('has Cochin inside it and Malindi outside it', () => {
    const zones = (port: string) => closedZonesAt(usual, 1, shipPosition(usual, inPort(usual, port, day(7, 15))), day(7, 15));
    expect(zones('cochin').map((zone) => zone.id)).toEqual(['west-india']);
    expect(zones('malindi')).toEqual([]);
  });

  it('cannot be made for, but can be passed by', () => {
    const state = inPort(usual, 'aden', day(7, 15));
    const before = hashState(state);
    expect(dispatch(state, sail(toPort('calicut')), usual)).toEqual({
      ok: false,
      reason: 'The coast is closed: no course can be set into the West coast of India.',
    });
    expect(hashState(state)).toBe(before);

    send(usual, state, sail(toPort('colombo')));
    voyage(usual, state, () => {
      expect(closedZonesAt(usual, 1, shipPosition(usual, state), day(7, 15))).toEqual([]);
    });
  });

  it('damages a ship still on its way when the coast closes, and does not stop it', () => {
    const { closes } = closedSeason(usual, 1, 'west-india', 1481);
    const late = crossing(usual, 'aden', 'calicut', closes - 5);
    expect(late.state.place).toEqual(toPort('calicut'));
    expect(late.state.ship.hull).toBeLessThan(world.ships[0]!.sturdiness);
    const winter = crossing(usual, 'aden', 'calicut', day(1, 10));
    expect(winter.state.ship.hull).toBe(world.ships[0]!.sturdiness);
  });

  it('gives the same route between ports however often it is asked, and only for the zones closed', () => {
    const state = inPort(usual, 'aden', day(7, 15));
    const summer = estimateVoyage(usual, state, toPort('colombo'));
    expect(estimateVoyage(usual, state, toPort('colombo'))).toEqual(summer);
    // The remembered summer route must not be given in winter, when India is open.
    expect(estimateVoyage(usual, state, toPort('calicut')).ok).toBe(false);
    expect(estimateVoyage(usual, inPort(usual, 'aden', day(1, 15)), toPort('calicut')).ok).toBe(true);
    expect(estimateVoyage(usual, state, toPort('calicut')).ok).toBe(false);
  });

  it('lets a ship caught inside set a course out', () => {
    const state = inPort(usual, 'aden', day(7, 15));
    state.place = toSea(73.3, 15);
    send(usual, state, sail(toPort('aden')));
  });
});

describe('hull damage', () => {
  const only = (changes: Partial<typeof sailing>): World => ({ ...usual, sailing: { ...sailing, ...changes } });
  const galeOnly = only({ closedZoneDamagePerDay: 0, galeDamagePerDay: 3 });
  const zoneOnly = only({ galeDamagePerDay: 0, closedZoneDamagePerDay: 5 });

  const adrift = (w: World) => {
    const state = inPort(w, 'aden', day(7, 15));
    state.place = toSea(73.3, 15);
    return state;
  };

  it.each([
    ['gale', galeOnly, 3],
    ['closed zone', zoneOnly, 5],
  ])('costs exactly the %s damage for each day at sea', (_name, w, damage) => {
    const state = adrift(w);
    const start = state.ship.hull;
    send(w, state, { type: 'advanceTime', steps: stepsPerDay - 1 });
    expect(state.ship.hull).toBe(start);
    send(w, state, { type: 'advanceTime', steps: 1 });
    expect(state.ship.hull).toBe(start - damage);
    send(w, state, { type: 'advanceTime', steps: 2 * stepsPerDay });
    expect(state.ship.hull).toBe(start - 3 * damage);
  });

  it('is nothing in port', () => {
    const state = inPort(usual, 'calicut', day(7, 15));
    send(usual, state, { type: 'advanceTime', steps: 10 * stepsPerDay });
    expect(state.ship.hull).toBe(world.ships[0]!.sturdiness);
  });

  it('stops at nothing, and the ship still moves', () => {
    const state = adrift(usual);
    state.ship.hull = 1;
    send(usual, state, sail(toPort('aden')));
    send(usual, state, { type: 'advanceTime', steps: 3 * stepsPerDay });
    expect(state.ship.hull).toBe(0);
    expect(state.course!.sailedKm).toBeGreaterThan(0);
  });
});

describe('under way', () => {
  const seaTiles = grid.tiles.flatMap((line, row) =>
    [...line].flatMap((tile, column) => (tile === '0' ? [tileCentre(grid, column, row)] : [])),
  );
  const anyPort = fc.constantFrom(...world.ports.map((port) => port.id));
  const anyDestination: fc.Arbitrary<Place> = fc.oneof(
    anyPort.map(toPort),
    fc.integer({ min: 0, max: seaTiles.length - 1 }).map((i) => ({ kind: 'sea', position: seaTiles[i]! }) as const),
  );

  it('is never on land, and never gets further from where it is bound', { timeout: 30_000 }, async () => {
    await fc.assert(
      fc.property(anyPort, anyDestination, fc.integer({ min: 0, max: 700 }), fc.nat(1000), (from, to, today, seed) => {
        const state = inPort(world, from, today, seed);
        fc.pre(dispatch(state, sail(to), world).ok);
        const least = sailing.minSpeedKmPerDay / stepsPerDay;
        let remaining = state.course!.lengthKm;
        voyage(world, state, () => {
          expect(onSea(shipPosition(world, state))).toBe(true);
          if (state.course === null) return;
          const now = state.course.lengthKm - state.course.sailedKm;
          expect(remaining - now).toBeGreaterThanOrEqual(least - 1e-9);
          remaining = now;
        });
      }),
      { numRuns: 30, seed: 1480 },
    );
  });

  it('arrives in port, stopping the clock there', () => {
    const state = inPort(usual, 'calicut', day(1, 10));
    send(usual, state, sail(toPort('colombo')));
    const result = send(usual, state, { type: 'advanceTime', steps: maxStepsPerCommand });
    expect(result.events).toEqual([{ type: 'arrived', port: 'colombo' }]);
    expect(result.steps).toBeLessThan(maxStepsPerCommand);
    expect(state.step).toBe(day(1, 10) * stepsPerDay + result.steps);
    expect([state.place, state.course]).toEqual([toPort('colombo'), null]);
  });

  it('ends at a point at sea exactly there, without stopping the clock', () => {
    const state = inPort(usual, 'calicut', day(1, 10));
    const target = toSea(72.123, 9.456);
    send(usual, state, sail(target));
    const result = send(usual, state, { type: 'advanceTime', steps: 40 * stepsPerDay });
    expect(result).toEqual({ ok: true, steps: 40 * stepsPerDay, events: [{ type: 'reachedPoint' }] });
    expect([state.place, state.course]).toEqual([target, null]);
    expect(dispatch(state, sail(target), usual)).toEqual({ ok: false, reason: 'The ship is already there.' });
  });

  it('stays put with no course, while time passes', () => {
    const state = inPort(usual, 'calicut', 0);
    send(usual, state, { type: 'advanceTime', steps: 9 });
    expect([state.place, state.step]).toEqual([toPort('calicut'), 9]);
    const result = dispatch(state, { type: 'advanceTime', steps: maxStepsPerCommand + 1 }, usual);
    expect(result).toEqual({ ok: false, reason: `Time can pass at most ${maxStepsPerCommand} steps at once.` });
    expect(state.step).toBe(9);
  });

  it('can have its course cleared or changed at sea', () => {
    const state = inPort(usual, 'calicut', day(1, 10));
    send(usual, state, sail(toPort('mombasa')));
    send(usual, state, { type: 'advanceTime', steps: 5 * stepsPerDay });
    const here = structuredClone(shipPosition(usual, state));

    send(usual, state, sail(toPort('aden')));
    expect(state.course!.points[0]).toEqual(here);
    expect([state.course!.sailedKm, state.course!.destinationPort]).toEqual([0, 'aden']);
    expect(shipPosition(usual, state)).toEqual(here);

    send(usual, state, { type: 'clearCourse' });
    send(usual, state, { type: 'advanceTime', steps: stepsPerDay });
    expect([shipPosition(usual, state), state.course]).toEqual([here, null]);
  });

  it('gives the same result for the same seed, and after saving mid-voyage', () => {
    const run = (save: boolean) => {
      let state = inPort(world, 'mombasa', day(4, 20), 77);
      // Stores and silver that run out on the way, so deaths and debts are part of it.
      [state.food, state.water, state.silver] = [200, 250, 100];
      send(world, state, sail(toPort('calicut')));
      send(world, state, { type: 'advanceTime', steps: 30 });
      if (save) state = JSON.parse(JSON.stringify(state)) as GameState;
      voyage(world, state);
      return hashState(state);
    };
    expect(run(false)).toBe(run(false));
    expect(run(true)).toBe(run(false));
  });
});

describe('estimate of a voyage', () => {
  it('changes nothing, and is near the truth in a steady wind', () => {
    const state = inPort(usual, 'calicut', day(1, 10));
    const before = hashState(state);
    const estimate = estimateVoyage(usual, state, toPort('mombasa'));
    expect(hashState(state)).toBe(before);
    if (!estimate.ok) throw new Error(estimate.reason);
    const actual = crossing(usual, 'calicut', 'mombasa', day(1, 10)).days;
    expect(Math.abs(estimate.days - actual) / actual).toBeLessThan(0.15);
  });

  it('refuses just as setting a course does', () => {
    const state = inPort(usual, 'calicut', day(7, 15));
    const refused = dispatch(state, sail(toPort('aden')), usual);
    expect(refused.ok).toBe(false);
    expect(estimateVoyage(usual, state, toPort('aden'))).toEqual(refused);
  });
});

describe('an estimate goes by the usual wind of each coming day', () => {
  const daysTo = (w: World, today: number, seed = 1) => {
    const estimate = estimateVoyage(w, inPort(w, 'calicut', today, seed), toPort('aden'));
    if (!estimate.ok) throw new Error(estimate.reason);
    return estimate;
  };

  it.each([[10, 20], [11, 1], [11, 15]])('is near the voyage sailed in a year with no shift, leaving %i/%i', (month, date) => {
    const leaving = day(month, date, 1480);
    const actual = crossing(usual, 'calicut', 'aden', leaving).days;
    expect(Math.abs(daysTo(usual, leaving).days - actual) / actual).toBeLessThan(0.15);
  });

  it('never reads this year’s shift', () => {
    const other = [2, 3, 4, 5, 6].find((seed) => turnShifts(world, seed, 1480).autumn !== turnShifts(world, 1, 1480).autumn)!;
    expect(other).toBeDefined();
    const today = day(10, 20, 1480);
    expect(daysTo(world, today, other).days).toBe(daysTo(world, today, 1).days);
  });

  it('sees the turn coming: shorter than if the first day’s foul wind held', () => {
    const today = day(10, 5, 1480);
    const { days, route } = daysTo(usual, today);
    const state = inPort(usual, 'calicut', today);
    let km = 0;
    let steps = 0;
    while (km < route.lengthKm) {
      const wind = windAt(usual, state.seed, pointAlong(route, km), today);
      km += speedKmPerDay(usual, state.ship, headingAlong(route.points, km), wind) / stepsPerDay;
      steps += 1;
    }
    expect(days).toBeLessThan(steps / stepsPerDay);
  });
});

describe('the days left on a course go by the usual wind of each coming day', () => {
  // The estimates are reckoned in coarser steps than the ship sails by.
  const { reckoningStepsPerDay: per } = world.config;
  // Days along the route from its start, the wind of each step asked of `w` on the day `dayOfStep` gives.
  const sailedBy = (w: World, state: GameState, dayOfStep: (step: number) => number) => {
    const { points, lengthKm } = state.course!;
    let km = 0;
    let steps = 0;
    while (km < lengthKm) {
      const wind = windAt(w, state.seed, pointAlong({ points }, km), dayOfStep(steps));
      const step = speedKmPerDay(w, state.ship, headingAlong(points, km), wind) / per;
      steps += Math.min(1, (lengthKm - km) / step);
      km += step;
    }
    return steps / per;
  };

  it('not by today’s wind held, nor by this year’s shifted turn', () => {
    const today = day(10, 5, 1480);
    const seed = [1, 2, 3, 4, 5, 6, 7, 8].find((each) => turnShifts(world, each, 1480).autumn >= 7)!;
    expect(seed).toBeDefined();
    const state = inPort(world, 'calicut', today, seed);
    send(world, state, sail(toPort('aden')));
    const coming = (step: number) => today + Math.floor(step) / per;
    const expected = sailedBy(usual, state, coming);
    // The three ways of reckoning are far enough apart here to be told from one another.
    expect(Math.abs(sailedBy(usual, state, () => today) - expected)).toBeGreaterThan(2);
    expect(Math.abs(sailedBy(world, state, coming) - expected)).toBeGreaterThan(2);
    expect(courseDaysLeft(world, state)).toBeCloseTo(expected, 6);
  });
});

describe('a new game', () => {
  it('starts in the default port with the starter ship, whole', () => {
    const state = newState(fixedWorld(), 1);
    expect(state.ship).toEqual({ type: 'sanbuq', hull: 100, crew: 12 });
    expect([state.place, state.course]).toEqual([toPort('calicut'), null]);
  });
});

describe('why the hull was hurt', () => {
  const coast = 'West coast of India';
  const worn = (changes: Partial<typeof sailing>) => {
    const w: World = { ...usual, sailing: { ...sailing, ...changes } };
    const state = inPort(w, 'aden', day(7, 15));
    state.place = toSea(73.3, 15);
    return send(w, state, { type: 'advanceTime', steps: stepsPerDay }).events.filter((event) => event.type === 'hullDamaged');
  };

  it.each([
    ['a gale', { closedZoneDamagePerDay: 0 }, { points: 2, cause: 'gale' }],
    ['a closed coast', { galeDamagePerDay: 0 }, { points: 2, cause: 'closed', coast }],
    ['both on one day', {}, { points: 4, cause: 'both', coast }],
  ])('names %s', (_name, changes, told) => {
    expect(worn(changes)).toEqual([{ type: 'hullDamaged', ...told }]);
  });
});

describe('what a course may do to the hull', () => {
  const total = (w: World, state: GameState, port: string) => {
    const estimate = estimateVoyage(w, state, toPort(port));
    if (!estimate.ok) throw new Error(estimate.reason);
    return voyagePerils(w, state, estimate.route, true);
  };
  const sum = (perils: readonly { points: number }[]) => perils.reduce((all, peril) => all + peril.points, 0);

  it.each([[5, 17], [5, 23], [5, 31]])('expects just what is then lost in a usual year, leaving on %i/%i', (month, date) => {
    const state = inPort(usual, 'aden', day(month, date));
    const before = hashState(state);
    const perils = total(usual, state, 'calicut');
    expect(hashState(state)).toBe(before);
    send(usual, state, sail(toPort('calicut')));
    voyage(usual, state);
    expect(sum(perils)).toBeGreaterThan(0);
    expect(sum(perils)).toBe(world.ships[0]!.sturdiness - state.ship.hull);
  });

  it('parts the days by cause, and counts the points of each', () => {
    const perils = total(usual, inPort(usual, 'aden', day(5, 27)), 'calicut');
    expect(perils.map(({ cause, coast }) => [cause, coast])).toEqual([
      ['gale', undefined], ['both', 'West coast of India'],
    ]);
    expect(perils.map(({ points, days }) => points / days)).toEqual([2, 4]);
  });

  it('expects nothing in the fair season', () => {
    expect(total(world, inPort(world, 'aden', day(1, 10)), 'calicut')).toEqual([]);
  });

  it('goes by the usual dates and winds, not by this year’s', () => {
    const state = inPort(world, 'aden', day(5, 10));
    const perils = total(world, state, 'calicut');
    for (const seed of [2, 3, 4]) expect(total(world, { ...state, seed }, 'calicut')).toEqual(perils);
  });

  it('expects no more than the hull has left, and nothing of a hull at nothing', () => {
    const state = inPort(usual, 'aden', day(5, 25));
    state.ship.hull = 3;
    expect(sum(total(usual, state, 'calicut'))).toBe(3);
    state.ship.hull = 0;
    expect(total(usual, state, 'calicut')).toEqual([]);
  });
});

describe('a worn hull', () => {
  it('is one below the share in the data of a new one', () => {
    const state = inPort(world, 'calicut', day(1, 10));
    const whole = world.ships[0]!.sturdiness;
    const at = (hull: number) => hullWorn(world, { ...state.ship, hull });
    expect([at(whole), at(whole * sailing.hullWarnBelow), at(whole * sailing.hullWarnBelow - 1), at(0)])
      .toEqual([false, false, true, true]);
  });
});

describe('what the sailing screen asks', () => {
  const underWay = () => {
    const state = inPort(world, 'mombasa', day(4, 20), 5);
    send(world, state, sail(toPort('calicut')));
    send(world, state, { type: 'advanceTime', steps: 9 });
    return state;
  };

  it('how far the next step goes: exactly as far as it then goes, changing nothing', () => {
    const state = underWay();
    for (let i = 0; i < 12; i += 1) {
      const before = hashState(state);
      const km = nextStepKm(world, state)!;
      expect(hashState(state)).toBe(before);
      const sailed = state.course!.sailedKm;
      send(world, state, { type: 'advanceTime', steps: 1 });
      expect(state.course!.sailedKm - sailed).toBeCloseTo(km, 9);
    }
  });

  it('how long is left of the course, agreeing with the estimate as it is set', () => {
    const state = inPort(usual, 'calicut', day(1, 10));
    const estimate = estimateVoyage(usual, state, toPort('mombasa'));
    send(usual, state, sail(toPort('mombasa')));
    const whole = courseDaysLeft(usual, state)!;
    expect(estimate.ok && estimate.days).toBeCloseTo(whole, 9);
    send(usual, state, { type: 'advanceTime', steps: 5 * stepsPerDay });
    expect(Math.abs(whole - 5 - courseDaysLeft(usual, state)!)).toBeLessThan(2);
  });

  it('has neither with no course', () => {
    const state = inPort(usual, 'calicut', day(1, 10));
    expect([nextStepKm(usual, state), courseDaysLeft(usual, state)]).toEqual([null, null]);
  });

  it('reports the points the hull loses in a day, and none when it has none to lose', () => {
    const rough: World = { ...usual, sailing: { ...sailing, galeDamagePerDay: 0, closedZoneDamagePerDay: 5 } };
    const state = inPort(rough, 'aden', day(7, 15));
    state.place = toSea(73.3, 15);
    state.ship.hull = 7;
    const passDay = () => send(rough, state, { type: 'advanceTime', steps: stepsPerDay }).events.filter((event) => event.type === 'hullDamaged');
    const closed = { type: 'hullDamaged', cause: 'closed', coast: 'West coast of India' };
    expect(passDay()).toEqual([{ ...closed, points: 5 }]);
    expect(passDay()).toEqual([{ ...closed, points: 2 }]);
    expect(passDay()).toEqual([]);
  });
});
