// Games that put the port screen in each of its states, loaded through a save.

import { dispatch, type GameState } from '../../src/sim';
import { burdened, dayOn, onDay } from './career-states';
import { captain, holding, JOBS, world } from './patron-states';

/** The captain has come in on the day of the state, so that the days in port are few. */
export function arrived(state: GameState): GameState {
  if (state.place.kind !== 'port') throw new Error('Only a ship in port has arrived.');
  state.ledger[state.place.port]!.arrived = Math.floor(state.step / world.config.stepsPerDay);
  return state;
}

export const noPatron = () => captain('mogadishu');

/** A ruler\u2019s port with a favor held: Market, Audience, Tavern, Shipyard and Favors. */
export const fiveInTown = () => holding(captain('calicut'), 'aden', JOBS.stayAway);

export function debtOnly(): GameState {
  const state = captain('calicut');
  state.patrons['calicut']!.debt = 920;
  return state;
}

/** No silver, and cargo aboard, so that no merchant advances any: a day\u2019s end leaves wages owed. */
export function owing(): GameState {
  return Object.assign(captain('calicut', 0), { cargo: { rice: 2 }, cargoFrom: { rice: { colombo: 2 } } });
}

export function shortCrew(): GameState {
  const state = captain();
  state.ship.crew = 9;
  return state;
}

export const closedCoast = () => arrived(onDay(captain(), dayOn(1481, 7, 15)));
export const lastYear = () => arrived(onDay(captain(), dayOn(1520, 3, 1)));

export function afterCareer(): GameState {
  const state = onDay(burdened(), dayOn(1521, 1, 2));
  state.favours.forEach((favour) => (favour.lastDay = dayOn(1521, 6, 1)));
  return arrived(state);
}

/** More hands than the ship needs. */
export function fullCrew(): GameState {
  const state = captain();
  state.ship.crew = 20;
  return state;
}

/** Wages owed with this much silver in hand. */
export function owes(owed: number, silver: number): GameState {
  return Object.assign(captain('calicut', silver), { owed });
}

/** A course set from the chart and the ship still in port. */
export function bound(): GameState {
  const state = captain();
  const result = dispatch(state, { type: 'setCourse', destination: { kind: 'port', port: 'colombo' } }, world);
  if (!result.ok) throw new Error(result.reason);
  return state;
}

/**
 * The most the port has to show at once, once days are slept: five in town, the last year, the
 * coast closed, wages owed and the crew leaving. A failed save is added by the test.
 */
export function fullestPort(): GameState {
  const state = onDay(owing(), dayOn(1520, 6, 1));
  for (const patron of ['aden', 'kilwa', 'cochin']) {
    holding(state, patron, JOBS.stayAway, {});
  }
  state.favours.forEach((favour) => (favour.lastDay = dayOn(1521, 6, 1)));
  return arrived(state);
}
