// Steering by a held heading, the days out, and what has been seen of the sea.

import { describe, expect, it } from 'vitest';
import {
  anchorageOf, checkInvariants, closedZonesAt, daysOut, dispatch, distanceKm, hashState, inSight, isSea, legalCommands,
  positionSeen, seenLostFaults, shipPosition, speedKmPerDay, tileAt, tileCentre, tileSeen, toDayNumber, windAt,
  type Command, type GameState, type Position, type SimEvent, type World,
} from '../../src/sim';
import { eventWords, headingWords } from '../../src/ui/sailing-words';
import { newState, testWorld } from './helpers';

const world = testWorld();
const { grid } = world;
const { stepsPerDay } = world.config;
const RADIANS = Math.PI / 180;

const day = (month: number, date: number, year = 1481) => toDayNumber({ year, month, day: date }, world.config.startDate);
const FAIR = day(12, 1, 1480);
/** The west coast of India is closed. */
const SHUT = day(7, 1);

function send(state: GameState, command: Command, w: World = world): SimEvent[] {
  const result = dispatch(state, command, w);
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

function inPort(port: string, today = FAIR, seed = 1): GameState {
  const state = newState(world, seed);
  state.step = today * stepsPerDay;
  state.food = state.water = 500;
  state.place = { kind: 'port', port };
  state.portsCalled = [...new Set([...state.portsCalled, port])];
  state.voyages = state.portsCalled.length - 1;
  return state;
}

/** A ship already at sea, out of Calicut since that morning. */
function atSea(longitude: number, latitude: number, today = FAIR): GameState {
  const state = inPort('calicut', today);
  state.place = { kind: 'sea', position: { longitude, latitude } };
  state.departed = { port: 'calicut', day: today };
  return state;
}

const onSea = ({ longitude, latitude }: Position) => {
  const { column, row } = tileAt(grid, longitude, latitude);
  return isSea(grid, column, row);
};

const steer = (heading: number): Command => ({ type: 'steer', heading });
const step: Command = { type: 'advanceTime', steps: 1 };
const oneDay: Command = { type: 'advanceTime', steps: stepsPerDay };

/** Steps until the ship heaves to, giving why; every position on the way must be open sea. */
function untilHoveTo(state: GameState): Extract<SimEvent, { type: 'hoveTo' }> {
  for (let i = 0; i < 4000; i += 1) {
    const events = send(state, step);
    expect(onSea(shipPosition(world, state))).toBe(true);
    expect(checkInvariants(world, state)).toEqual([]);
    const hoveTo = events.find((event) => event.type === 'hoveTo');
    if (hoveTo) return hoveTo;
  }
  throw new Error('the ship never hove to');
}

describe('a held heading', () => {
  it.each([70, 200, 315.5])('of %s degrees runs as one straight line on the chart', (heading) => {
    const state = atSea(62, 10);
    send(state, steer(heading));
    const start = { longitude: 62, latitude: 10 };
    const east = Math.sin(heading * RADIANS) / Math.cos(start.latitude * RADIANS);
    const north = Math.cos(heading * RADIANS);
    let gone = 0;
    for (let i = 0; i < 24; i += 1) {
      send(state, step);
      const at = shipPosition(world, state);
      const [x, y] = [at.longitude - start.longitude, at.latitude - start.latitude];
      expect(x * north - y * east).toBeCloseTo(0, 9);
      expect(x * east + y * north).toBeGreaterThan(gone);
      gone = x * east + y * north;
    }
    expect(state.heading?.degrees).toBe(heading);
  });

  it.each([0, 90, 137.25, 270])('makes the speed of the one speed rule on %s degrees', (heading) => {
    const state = atSea(62, 10);
    send(state, steer(heading));
    for (let i = 0; i < 12; i += 1) {
      const from = shipPosition(world, state);
      const wind = windAt(world, state.seed, from, state.step / stepsPerDay);
      const expected = speedKmPerDay(world, state.ship, heading, wind) / stepsPerDay;
      send(state, step);
      expect(distanceKm(from, shipPosition(world, state)) / expected).toBeCloseTo(1, 3);
    }
  });

  it('is steered from a port, the ship leaving from the anchorage', () => {
    const state = inPort('calicut');
    send(state, steer(270));
    expect(state.place).toEqual({ kind: 'port', port: 'calicut' });
    send(state, step);
    expect(state.place.kind).toBe('sea');
    expect(shipPosition(world, state).longitude).toBeLessThan(anchorageOf(world, 'calicut').longitude);
  });

  it('heaves to short of land, without damage', () => {
    const state = atSea(46.5, 2);
    send(state, steer(270));
    const hull = state.ship.hull;
    expect(untilHoveTo(state)).toEqual({ type: 'hoveTo', why: 'land' });
    expect(state.heading).toBeNull();
    expect(state.ship.hull).toBe(hull);
    const at = shipPosition(world, state);
    // Hard against it: a little farther on is land.
    expect(onSea({ longitude: at.longitude - 0.02, latitude: at.latitude })).toBe(false);
    send(state, oneDay);
    expect(shipPosition(world, state)).toEqual(at);
  });

  it('heaves to at the edge of the chart', () => {
    const state = atSea(40.69, -12.9);
    send(state, steer(180));
    expect(untilHoveTo(state)).toEqual({ type: 'hoveTo', why: 'edge' });
    expect(shipPosition(world, state).latitude).toBeCloseTo(grid.origin.latitude - grid.rows * grid.tileSize, 3);
  });

  it('heaves to before a closed zone, and names it', () => {
    const state = atSea(65.8, 12, SHUT);
    send(state, steer(90));
    expect(untilHoveTo(state)).toEqual({ type: 'hoveTo', why: 'closed', zone: 'West coast of India' });
    expect(closedZonesAt(world, state.seed, shipPosition(world, state), SHUT)).toEqual([]);
  });

  it('lets a ship inside a closed zone move within it, and steer out of it', () => {
    const state = atSea(74.2, 12.5, SHUT);
    send(state, steer(160));
    expect(send(state, oneDay).filter((event) => event.type === 'hoveTo')).toEqual([]);
    expect(shipPosition(world, state).longitude).toBeGreaterThan(74.2);
    expect(closedZonesAt(world, state.seed, shipPosition(world, state), SHUT)).toHaveLength(1);
    send(state, steer(270));
    for (let i = 0; i < 10 * stepsPerDay && shipPosition(world, state).longitude > 72; i += 1) {
      expect(send(state, step).filter((event) => event.type === 'hoveTo')).toEqual([]);
    }
    expect(closedZonesAt(world, state.seed, shipPosition(world, state), SHUT)).toEqual([]);
  });

  it('never enters a port, though it runs over the anchorage', () => {
    const anchorage = anchorageOf(world, 'calicut');
    const state = atSea(anchorage.longitude - 1, anchorage.latitude);
    state.departed = { port: 'aden', day: FAIR };
    send(state, steer(90));
    let passed = false;
    for (let i = 0; i < 100 && state.heading !== null; i += 1) {
      const events = send(state, step);
      expect(events.filter((event) => event.type === 'arrived')).toEqual([]);
      passed ||= shipPosition(world, state).longitude >= anchorage.longitude;
      expect(state.place.kind).toBe('sea');
    }
    expect(passed).toBe(true);
    expect(state.voyages).toBe(0);
  });

  it('costs food, water and the hull as a course does', () => {
    const state = atSea(68, 12, SHUT);
    send(state, steer(180));
    const [food, water, hull] = [state.food, state.water, state.ship.hull];
    send(state, oneDay);
    expect([food - state.food, water - state.water]).toEqual([state.ship.crew, state.ship.crew]);
    expect(state.ship.hull).toBeLessThan(hull);
  });
});

describe('the steer command', () => {
  it('drops a course, and a course drops the heading, and clearing drops whichever is set', () => {
    const state = inPort('calicut');
    send(state, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } });
    send(state, steer(270));
    expect([state.course, state.heading?.degrees]).toEqual([null, 270]);
    send(state, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } });
    expect(state.heading).toBeNull();
    expect(state.course).not.toBeNull();
    send(state, { type: 'clearCourse' });
    send(state, steer(270));
    send(state, { type: 'clearCourse' });
    expect([state.course, state.heading]).toEqual([null, null]);
    expect(refused(state, { type: 'clearCourse' })).toBe('No course is set.');
  });

  it('is refused from a port on a closed coast, with the words a course gets', () => {
    const state = inPort('calicut', SHUT);
    const reason = refused(state, steer(270));
    expect(reason).toBe(refused(state, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } }));
    expect(reason).toMatch(/closed: no ship may leave/);
    expect(legalCommands(state, world).map((command) => command.type)).not.toContain('steer');
  });

  it('is refused when the career is over, in port or at sea, and after retiring', () => {
    const late = day(1, 5, world.career.careerLastYear + 1);
    for (const state of [inPort('calicut', late), atSea(62, 10, late)]) {
      expect(refused(state, steer(270))).toMatch(/sailing days are over/);
      expect(legalCommands(state, world).map((command) => command.type)).not.toContain('steer');
    }
    const state = inPort('calicut');
    send(state, { type: 'retire' });
    expect(refused(state, steer(270))).toMatch(/\S/);
  });

  it('is dropped by retiring, when the ship has not yet moved', () => {
    const state = inPort('calicut');
    send(state, steer(270));
    send(state, { type: 'retire' });
    expect(state.heading).toBeNull();
    expect(checkInvariants(world, state)).toEqual([]);
    state.heading = { degrees: 270, latitude: 11 };
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(/heading is held in retirement/));
  });

  it('is listed once when allowed, in port and at sea', () => {
    for (const state of [inPort('calicut'), atSea(62, 10)]) {
      expect(legalCommands(state, world).filter((command) => command.type === 'steer')).toHaveLength(1);
    }
  });

  it('keeps the ship from sleeping, waiting or repairing in port while a heading is held', () => {
    const state = inPort('calicut');
    state.ship.hull -= 1;
    send(state, steer(270));
    for (const command of [{ type: 'sleep' }, { type: 'waitForWind', change: 'spring-turn' }, { type: 'repair', points: 1 }] as const) {
      expect(refused(state, command)).toBe('A heading is held: drop it before staying in port.');
    }
  });

  it('gives the same game for the same seed and commands', () => {
    const play = () => {
      const state = inPort('calicut', FAIR, 7);
      for (const command of [steer(265), oneDay, oneDay, steer(12.5), oneDay, steer(90), oneDay]) send(state, command);
      return hashState(state);
    };
    expect(play()).toBe(play());
  });
});

describe('days out', () => {
  it('counts from the day of leaving, under a heading and under a course, and ends in port', () => {
    for (const leave of [steer(270), { type: 'setCourse', destination: { kind: 'port', port: 'aden' } } as const]) {
      const state = inPort('calicut');
      expect(daysOut(state, world)).toBeNull();
      send(state, leave);
      // Not yet gone.
      expect(state.departed).toBeNull();
      send(state, step);
      expect(state.departed).toEqual({ port: 'calicut', day: FAIR });
      expect(daysOut(state, world)).toEqual({ day: 1, port: 'calicut' });
      send(state, oneDay);
      send(state, oneDay);
      expect(daysOut(state, world)).toEqual({ day: 3, port: 'calicut' });
      // A new way of sailing at sea does not begin the count again.
      send(state, steer(260));
      send(state, step);
      expect(daysOut(state, world)).toEqual({ day: 3, port: 'calicut' });
    }
  });

  it('is cleared on arriving', () => {
    const state = inPort('calicut');
    send(state, { type: 'setCourse', destination: { kind: 'port', port: 'cochin' } });
    while (state.course !== null) send(state, oneDay);
    expect([state.place, state.departed, daysOut(state, world)]).toEqual([{ kind: 'port', port: 'cochin' }, null, null]);
  });

  it('is reported when it names no port, or a day not yet come', () => {
    const state = atSea(62, 10);
    state.departed = { port: 'lisbon', day: FAIR + 1 };
    const faults = checkInvariants(world, state);
    expect(faults).toContainEqual(expect.stringMatching(/left an unknown port/));
    expect(faults).toContainEqual(expect.stringMatching(/day not yet come/));
  });

  it('must be recorded at sea, unless the record is from before there was one', () => {
    const state = atSea(62, 10);
    state.departed = null;
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(/no record of the port it left/));
    state.departureUnknown = true;
    expect(checkInvariants(world, state)).toEqual([]);
    expect(daysOut(state, world)).toBeNull();
  });
});

describe('sight and the seen sea', () => {
  const near = { ...world, sailing: { ...world.sailing, sightKm: 40 } };
  /** By hand: every sea tile whose center is within `km` of any of these positions. */
  function within(km: number, ...positions: Position[]): string[] {
    const found: string[] = [];
    for (let row = 0; row < grid.rows; row += 1) {
      for (let column = 0; column < grid.columns; column += 1) {
        const center = tileCentre(grid, column, row);
        if (isSea(grid, column, row) && positions.some((at) => distanceKm(at, center) <= km)) found.push(`${column},${row}`);
      }
    }
    return found;
  }
  function seenTiles(state: GameState): string[] {
    const found: string[] = [];
    for (let row = 0; row < grid.rows; row += 1) {
      for (let column = 0; column < grid.columns; column += 1) if (tileSeen(state, column, row)) found.push(`${column},${row}`);
    }
    return found;
  }

  it('sees 150 km, and a new game has seen the sea round its start port', () => {
    expect(world.sailing.sightKm).toBe(150);
    const state = newState(world, 1);
    const expected = within(150, anchorageOf(world, 'calicut'));
    expect(expected.length).toBeGreaterThan(20);
    expect(seenTiles(state)).toEqual(expected);
  });

  it('holds just the tiles within sight of where the ship has been, and only grows', () => {
    const started = newState(near, 1);
    expect(seenTiles(started)).toEqual(within(40, anchorageOf(near, 'calicut')));
    const state = structuredClone(started);
    send(state, steer(270), near);
    const been = [anchorageOf(near, 'calicut')];
    let before = [...state.seen];
    for (let i = 0; i < 12; i += 1) {
      send(state, step, near);
      been.push(shipPosition(near, state));
      expect(seenLostFaults(near, before, state.seen)).toEqual([]);
      before = [...state.seen];
    }
    expect(seenTiles(state)).toEqual(within(40, ...been));
    send(state, steer(90), near);
    send(state, step, near);
    expect(seenLostFaults(near, before, state.seen)).toEqual([]);
    expect(checkInvariants(near, state)).toEqual([]);
  });

  it('reports a tile lost, and a record that is not of sea tiles', () => {
    const state = newState(world, 1);
    const row = state.seen.findIndex((line) => line !== '');
    const forgotten = [...state.seen];
    forgotten[row] = '';
    expect(seenLostFaults(world, state.seen, forgotten)).toContainEqual(expect.stringMatching(/no longer/));
    for (const line of ['/'.repeat(43), 'AAA', '!'.repeat(43)]) {
      // Row 0 is partly land, or the line is no record at all.
      const broken = { ...state, seen: state.seen.map((each, i) => (i === 0 ? line : each)) };
      expect(checkInvariants(world, broken)).toContainEqual(expect.stringMatching(/seen sea/));
    }
    expect(checkInvariants(world, { ...state, seen: [] })).toContainEqual(expect.stringMatching(/seen sea/));
  });

  it('tells what is in sight now from what has only been seen', () => {
    const state = inPort('calicut');
    const anchorage = anchorageOf(world, 'calicut');
    expect(inSight(world, state, anchorage)).toBe(true);
    send(state, steer(270));
    for (let i = 0; i < 5; i += 1) send(state, oneDay);
    expect(inSight(world, state, anchorage)).toBe(false);
    expect(positionSeen(world, state, anchorage)).toBe(true);
    expect(positionSeen(world, state, { longitude: 50, latitude: -5 })).toBe(false);
    expect(inSight(world, state, shipPosition(world, state))).toBe(true);
  });
});

describe('the other invariants of steering', () => {
  it('report a course with a heading, a heading out of range, and a departure in port', () => {
    const state = inPort('calicut');
    send(state, { type: 'setCourse', destination: { kind: 'port', port: 'aden' } });
    state.heading = { degrees: 400, latitude: 11 };
    state.departed = { port: 'calicut', day: 0 };
    const faults = checkInvariants(world, state);
    expect(faults).toContainEqual(expect.stringMatching(/course and a heading are both set/));
    expect(faults).toContainEqual(expect.stringMatching(/heading is 400/));
    expect(faults).toContainEqual(expect.stringMatching(/in port and still recorded as away/));
  });

  it('report a ship at sea outside the grid', () => {
    const state = atSea(120, 10);
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(/not on a sea tile/));
  });
});

describe('what is said of a held heading', () => {
  it('names the nearest of sixteen points', () => {
    expect([0, 11.2, 11.3, 225, 247.5, 348.8].map(headingWords))
      .toEqual(['north', 'north', 'north-north-east', 'south-west', 'west-south-west', 'north']);
  });

  it('says why the ship hove to', () => {
    expect(eventWords({ type: 'hoveTo', why: 'land' }).text).toBe('Hove to: land ahead.');
    expect(eventWords({ type: 'hoveTo', why: 'edge' }).text).toBe('Hove to: the edge of the chart.');
    expect(eventWords({ type: 'hoveTo', why: 'closed', zone: 'West coast of India' }).text)
      .toBe('Hove to: the West coast of India is closed.');
  });
});
