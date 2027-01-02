// Games for the pictures and tests of the captain's ship from above: each type of ship, under
// way with the wind on each side, into the wind and in port; and one stopped at the closed line.

import { checkInvariants, dispatch, toDayNumber, windAt, type GameState } from '../../src/sim';
import { newState, testWorld } from '../rules/helpers';
import { expect } from './fixtures';
import { HERE } from './meetings-states';
import { underHeading } from './sea-states';

const world = testWorld();

export const TYPES = ['sanbuq', 'mtepe', 'gujarati-merchantman'] as const;
/** A day of the north-east monsoon. */
const FAIR = 420;

function aboard(state: GameState, type: string): GameState {
  const found = world.ships.find((ship) => ship.id === type)!;
  state.ship = { type, hull: found.sturdiness, crew: found.crewNeeded };
  expect(checkInvariants(world, state)).toEqual([]);
  return state;
}

/** The sails each gives, and the side: on a beam wind they are away from it, and into it slack. */
export const SEA_LOOKS = [
  ['wind-to-port', 90, 'full', 'starboard'],
  ['wind-to-starboard', -90, 'full', 'port'],
  ['slack', 10, 'slack', 'starboard'],
] as const;

/** Under way on a heading this many degrees clockwise from where the wind comes from. */
export function underWay(type: string, off: number): GameState {
  const from = windAt(world, 1, HERE, FAIR).toward + 180;
  const heading = Math.round((from + off + 360) % 360);
  return aboard(underHeading(HERE.longitude, HERE.latitude, heading, FAIR), type);
}

export function moored(type: string): GameState {
  return aboard(newState(world, 1), type);
}

/** Held east toward the west coast of India in July until the ship stops at the closed line. */
export function stoppedAtLine(): GameState {
  const day = toDayNumber({ year: 1481, month: 7, day: 5 }, world.config.startDate);
  const state = underHeading(68, 17, 90, day);
  for (let passed = 0; passed < 20 && state.heading !== null; passed += 1) {
    expect(dispatch(state, { type: 'advanceTime', steps: world.config.stepsPerDay }, world).ok).toBe(true);
    state.meetings.things = [];
  }
  expect(state.heading).toBeNull();
  expect(state.place.kind).toBe('sea');
  return state;
}
