// Games that put the shipyard in each of its states, loaded through a save.

import { holdUsed, shipType, type GameState } from '../../src/sim';
import { dayOn, onDay } from './career-states';
import { captain, done, holding, JOBS, stand, world } from './patron-states';
import { arrived } from './port-states';

/** At Kilwa, where a smaller ship is sold, with the hull whole. */
export const soundHull = () => captain('kilwa');

export function damagedHull(hull = 64, port = 'kilwa', silver = 5000): GameState {
  const state = captain(port, silver);
  state.ship.hull = hull;
  return state;
}

/** At Cambay, where the ship for sale is larger, long-named and costs more than yours fetches. */
export const largerForSale = () => captain('cambay', 20_000);

/** A large merchantman of your own, offered the mtepe: every difference goes the other way round. */
export function ownMerchantman(): GameState {
  const state = captain('kilwa');
  Object.assign(state.ship, { type: 'gujarati-merchantman', hull: 160, crew: 12 });
  return state;
}

/** More hands aboard than the mtepe holds. */
export function tooManyCrew(): GameState {
  const state = captain('kilwa');
  state.ship.crew = 20;
  return state;
}

/** Rice bought up to this many units of the hold used, besides what else is aboard. */
function laden(state: GameState, used: number): GameState {
  state.food = 0;
  state.water = 0;
  while (holdUsed(world, state) < used) state.cargo['rice'] = (state.cargo['rice'] ?? 0) + 1;
  state.cargoFrom['rice'] = { colombo: state.cargo['rice']! };
  return state;
}

const mtepeHold = () => shipType(world, { type: 'mtepe' }).holdSpace;

export const tooMuchCargo = () => laden(captain('kilwa'), mtepeHold() + 1);

/** A hold that would fit the mtepe but for the envoy\u2019s party. */
export const tooMuchWithEnvoy = () =>
  laden(holding(captain('kilwa'), 'calicut', JOBS.envoy), mtepeHold() + 1);

export const tooLittleSilver = () => captain('cambay', 100);

/** A course set and the ship still in port. */
export function boundWithDamage(): GameState {
  const state = damagedHull();
  if (!done(state, { type: 'setCourse', destination: { kind: 'port', port: 'mombasa' } })) throw new Error('No course.');
  return state;
}

/** Favored by the port\u2019s house, so that repairs and ships cost less. */
export function favoredHere(): GameState {
  return stand(damagedHull(), 'kilwa', 70);
}

/**
 * All the yard can show at once: a damaged hull, the long name at a discount and to be paid
 * for, silver for one point of repair and no more, so that once it is done the repair and the
 * purchase are both refused under the line that says what was done. There is cargo aboard, so
 * that no merchant advances silver to a captain left with none.
 */
export function fullestYard(): GameState {
  const state = stand(damagedHull(64, 'cambay', 4), 'cambay', 70);
  return Object.assign(state, { cargo: { rice: 2 }, cargoFrom: { rice: { colombo: 2 } } });
}

/** The last day of the last year, at Calicut with a damaged hull: a day of repair ends the career. */
export const repairPastTheCareer = () => arrived(onDay(damagedHull(64, 'calicut'), dayOn(1520, 12, 31)));

/**
 * For a yard made to sell the merchantman beside the mtepe: favored, damaged, an envoy\u2019s party
 * that the mtepe has no room for, and too little silver for the merchantman.
 */
export function crowdedYard(): GameState {
  const state = stand(tooMuchWithEnvoy(), 'kilwa', 70);
  state.ship.hull = 64;
  return state;
}
