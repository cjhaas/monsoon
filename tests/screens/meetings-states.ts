// Games with things at sea, built as the rules would leave them, for the screen tests.

import {
  checkInvariants, dispatch, see, type GameState, type Pirates, type Position, type Squall, type Thing, type Trader,
} from '../../src/sim';
import { newState, testWorld } from '../rules/helpers';
import { expect } from './fixtures';
import { underHeading } from './sea-states';

const world = testWorld();
const KM_PER_DEGREE = (6371 * Math.PI) / 180;

/** Where the ship lies in these games: open sea west of India. */
export const HERE = { longitude: 68, latitude: 11 };

export function away(east: number, north: number, from: Position = HERE): Position {
  return {
    longitude: from.longitude + east / (KM_PER_DEGREE * Math.cos((from.latitude * Math.PI) / 180)),
    latitude: from.latitude + north / KM_PER_DEGREE,
  };
}

export const trader = (position: Position, known = false): Omit<Trader, 'id'> =>
  ({ kind: 'trader', position, sighted: true, heading: 0, known });

export const pirates = (position: Position, over: Partial<Pirates> = {}): Omit<Pirates, 'id'> =>
  ({ kind: 'pirates', position, sighted: true, heading: 0, known: false, men: 20, chasedFrom: null, gaveUp: false, ...over });

export const squall = (position: Position, ends = 100_000): Omit<Squall, 'id'> =>
  ({ kind: 'squall', position, sighted: true, ends });

export function put(state: GameState, ...things: (Omit<Trader, 'id'> | Omit<Pirates, 'id'> | Omit<Squall, 'id'>)[]): GameState {
  for (const thing of things) state.meetings.things.push({ ...thing, id: state.meetings.next++ } as Thing);
  expect(checkInvariants(world, state)).toEqual([]);
  return state;
}

/** Holding west-south-west with these things about. */
export function with_(...things: Parameters<typeof put>[1][]): GameState {
  return put(underHeading(HERE.longitude, HERE.latitude, 250), ...things);
}

/** Pirates alongside, with this silver and these goods bought at Calicut aboard. */
export function caught(silver: number, goods: Record<string, number> = {}): GameState {
  const state = newState(world, 1);
  state.silver = 100_000;
  for (const [good, quantity] of Object.entries(goods)) {
    expect(dispatch(state, { type: 'buy', good, quantity }, world).ok).toBe(true);
  }
  state.silver = silver;
  state.place = { kind: 'sea', position: HERE };
  state.departed = { port: 'calicut', day: 0 };
  state.meetings.caughtBy = state.meetings.next;
  return put(state, pirates(away(-6, 3), { known: true, chasedFrom: 0 }));
}

/** Holding east a little short of a reef not yet seen, `km` west of its middle. */
export function byReef(km: number, id = 'laccadive-north'): GameState {
  const reef = world.reefs.length > 0 ? world.reefs.find((each) => each.id === id) : undefined;
  const middle = reef ?? { longitude: 72.5, latitude: 11.6 };
  const from = away(-km, 0, middle);
  return underHeading(from.longitude, from.latitude, 90);
}

/** A reef found, and the ship since gone from its sight. */
export function reefAstern(): GameState {
  const state = underHeading(HERE.longitude, 11.6, 270);
  see(world, state.seen, { longitude: 72.3, latitude: 11.6 });
  return state;
}
