// Games at and near the settlements, built with the rules and loaded from a save.

import { dispatch, estimateVoyage, hashState, see, settlementAnchorage, toDayNumber, voyagePerils, type GameState } from '../../src/sim';
import { newState, testWorld } from '../rules/helpers';

const world = testWorld();

/** Lying at a settlement already sighted, with stores for weeks. */
export function lyingAt(id: string, silver = 5000): GameState {
  const state = newState(world, 1);
  see(world, state.seen, settlementAnchorage(world, id));
  state.place = { kind: 'settlement', settlement: id };
  state.departed = { port: 'calicut', day: 0 };
  state.silver = silver;
  state.food = state.water = 400;
  return state;
}

/** At sea a day or so off Barawa, which has been sighted. */
export function offBarawa(): GameState {
  const state = lyingAt('barawa');
  state.place = { kind: 'sea', position: { longitude: 45.2, latitude: 0.2 } };
  return state;
}

/** As a game is left a moment before Barawa first comes into sight. */
export function aboutToSight(): GameState {
  let state = newState(world, 1);
  state.place = { kind: 'sea', position: { longitude: 46.5, latitude: -0.5 } };
  state.departed = { port: 'calicut', day: 0 };
  state.food = state.water = 400;
  if (!dispatch(state, { type: 'steer', heading: 297 }, world).ok) throw new Error('no heading');
  for (;;) {
    const before = structuredClone(state);
    const result = dispatch(state, { type: 'advanceTime', steps: 1 }, world);
    if (!result.ok || hashState(state) === hashState(before)) throw new Error('Barawa is never sighted');
    if (result.events.some((event) => event.type === 'settlementSighted' && event.settlement === 'barawa')) return before;
  }
}

/** All that was to be had is gone, and all that was wanted has been brought. */
export function cleanedOut(): GameState {
  const state = lyingAt('kismayo');
  state.settlements['kismayo'] = { stock: 0, wants: { 'cotton-cloth': 0, pepper: 0 }, restockOn: 15, wantsOn: { 'cotton-cloth': 10, pepper: 10 } };
  return state;
}

/** The most there is to show: both goods bought there aboard, the hold full, a large purse. */
export function fullAt(): GameState {
  const state = lyingAt('kismayo', 1_234_567);
  state.food = 160;
  state.water = 200;
  state.cargo['cotton-cloth'] = 12;
  state.cargoFrom['cotton-cloth'] = { cambay: 12 };
  state.cargo['pepper'] = 12;
  state.cargoFrom['pepper'] = { calicut: 12 };
  return state;
}

/** At Barawa with every settlement on the chart sighted. */
export function allSighted(): GameState {
  const state = offBarawa();
  for (const { id } of world.settlements) see(world, state.seen, settlementAnchorage(world, id));
  return state;
}

/** At sea on a settlement's own anchorage, with every settlement sighted. */
export function offEvery(id: string): GameState {
  const state = allSighted();
  state.place = { kind: 'sea', position: settlementAnchorage(world, id) };
  return state;
}

/** Lying at Lahari Bandar with its coast closed. */
export function closedIn(): GameState {
  const state = lyingAt('lahari-bandar');
  state.step = toDayNumber({ year: 1481, month: 7, day: 10 }, world.config.startDate) * world.config.stepsPerDay;
  return state;
}

/** At Barawa with one unit of rice to be had and none of the cloth it wants aboard but one. */
export function lastOne(): GameState {
  const state = lyingAt('barawa');
  state.settlements['barawa'] = { stock: 1, wants: { 'cotton-cloth': 1 }, restockOn: 10, wantsOn: { 'cotton-cloth': 10 } };
  state.cargo['cotton-cloth'] = 2;
  state.cargoFrom['cotton-cloth'] = { cambay: 2 };
  return state;
}

/** At sea late in May, far enough from Lahari Bandar to arrive after its coast closes. */
export function beforeTheClosing(): GameState {
  for (let day = 20; day <= 31; day += 1) {
    const state = lyingAt('lahari-bandar');
    state.place = { kind: 'sea', position: { longitude: 61, latitude: 20 } };
    state.departed = { port: 'aden', day: 0 };
    state.step = toDayNumber({ year: 1481, month: 5, day }, world.config.startDate) * world.config.stepsPerDay;
    const estimate = estimateVoyage(world, state, { kind: 'settlement', settlement: 'lahari-bandar' });
    if (estimate.ok && voyagePerils(world, state, estimate.route, false).some((peril) => peril.coast !== undefined)) return state;
  }
  throw new Error('No day in late May runs into the closed season');
}
