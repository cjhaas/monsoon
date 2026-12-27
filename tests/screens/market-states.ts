// Games that put the market in each of its states, loaded through a save.

import { dispatch, holdFree, toDayNumber, turnShifts, type GameState } from '../../src/sim';
import { newState } from '../rules/helpers';
import { captain, done, holding, JOBS, stand, world } from './patron-states';

/** A new game at Calicut: nothing aboard but food and water, and no port visited before. */
export const freshStart = () => newState(world, 1);

/** This good loaded as far as it goes, and then food until just `leave` units of space are free. */
function fill(state: GameState, good: string, leave: number): GameState {
  const each = world.goods.find((entry) => entry.id === good)!.holdSpace;
  while (holdFree(world, state) - each >= leave) state.cargo[good] = (state.cargo[good] ?? 0) + 1;
  state.cargoFrom[good] = { colombo: state.cargo[good]! };
  while (holdFree(world, state) > leave) state.food += world.upkeep.foodRationsPerHoldUnit;
  return state;
}

/** One unit of space free, with cinnamon the only good aboard. */
export const fullHold = () => fill(captain(), 'cinnamon', 1);

/** Goods aboard and silver for none of the dear ones. */
export function littleSilver(): GameState {
  const state = captain('calicut', 3);
  Object.assign(state.cargo, { rice: 2 });
  state.cargoFrom['rice'] = { colombo: 2 };
  return state;
}

/** The port visited before, when pepper was cheaper, gold dearer and rice as now, to buy and to sell. */
export function visitedBefore(): GameState {
  const state = captain();
  const before = world.goods.map((good) => [good.id, state.ledger['calicut']!.prices[good.id]!] as const);
  const shift: Record<string, number> = { pepper: -12, gold: 30, ivory: -7 };
  state.ledger['calicut']!.before = {
    day: state.ledger['calicut']!.day,
    prices: Object.fromEntries(before.map(([id, price]) => [id, { buy: price.buy + (shift[id] ?? 0), sell: price.sell + (shift[id] ?? 0) }])),
  };
  return state;
}

/** Rice and cinnamon aboard: the cinnamon comes first in the table. */
export function twoAboard(): GameState {
  const state = captain();
  Object.assign(state.cargo, { rice: 3, cinnamon: 2 });
  state.cargoFrom = { rice: { colombo: 3 }, cinnamon: { colombo: 2 } };
  return state;
}

/** One envoy\u2019s party aboard. */
export const oneEnvoy = () => holding(captain(), 'calicut', JOBS.envoy);

/** Food and water for no days, and silver for none of the lengths on offer. */
export function noSilverForSupplies(): GameState {
  const state = captain('calicut', 1);
  Object.assign(state.cargo, { rice: 1 });
  state.cargoFrom['rice'] = { colombo: 1 };
  return state;
}

/** At Colombo with a word given to stay away from it. */
export const stayAway = () => holding(captain('colombo'), 'calicut', JOBS.stayAway);

/** Calicut in late February of a year whose spring turn comes early. */
export function beforeAnEarlyTurn(): GameState {
  let seed = 1;
  while (turnShifts(world, seed, 1481).spring > -10) seed += 1;
  const state = newState(world, seed);
  state.step = toDayNumber({ year: 1481, month: 2, day: 24 }, world.config.startDate) * world.config.stepsPerDay;
  return state;
}

export function boundFor(state: GameState, port: string): GameState {
  if (!dispatch(state, { type: 'setCourse', destination: { kind: 'port', port } }, world).ok) throw new Error('No course.');
  return state;
}

/**
 * The most the market can show at once: words given to two houses to stay away, an envoy\u2019s
 * party aboard, a course set whose voyage a change of the wind may lengthen, and a hold with
 * so little room and silver that buying and every length of supplies are refused.
 */
export function fullestMarket(): GameState {
  const state = beforeAnEarlyTurn();
  holding(state, 'aden', { ...JOBS.stayAway, port: 'calicut' });
  holding(state, 'cochin', { ...JOBS.stayAway, port: 'calicut' });
  holding(state, 'kilwa', { ...JOBS.envoy, port: 'mombasa' });
  stand(state, 'calicut', 50);
  state.food = state.water = 0;
  fill(state, 'cinnamon', 1);
  state.silver = 400;
  return boundFor(state, 'aden');
}

/** Words given to three houses, all broken by one trade: the longest question and news. */
export function threeWords(): GameState {
  const state = captain('colombo');
  for (const patron of ['calicut', 'aden', 'cochin']) {
    stand(state, patron, 41);
    holding(state, patron, JOBS.stayAway);
  }
  return state;
}

export { done };
