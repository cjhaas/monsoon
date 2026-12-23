// Time passes one fixed step at a time: the ship moves, and each day's end has its costs.

import { noteVoyage } from './career.ts';
import type { SimEvent } from './events.ts';
import { favourArrival, favoursDayEnd } from './favours.ts';
import { yieldDayEnd } from './grants.ts';
import { notePatronCall, patronsDayEnd } from './patrons.ts';
import { closedZonesAt, sail } from './sailing.ts';
import type { GameState } from './state.ts';
import { marketDayEnd, recordArrival, recordPrices } from './trade.ts';
import { upkeepDayEnd } from './upkeep.ts';
import { windAt } from './wind.ts';
import type { World } from './world.ts';

/** A day at sea in a gale or on a closed coast wears the hull. */
function hullDamage(world: World, state: GameState, events: SimEvent[]): void {
  if (state.place.kind !== 'sea') return;
  const day = state.step / world.config.stepsPerDay - 1; // the day that has ended
  const { position } = state.place;
  const { sailing } = world;
  let damage = 0;
  if (windAt(world, state.seed, position, day).name === sailing.galeStrengthName) {
    damage += sailing.galeDamagePerDay;
  }
  if (closedZonesAt(world, state.seed, position, day).length > 0) damage += sailing.closedZoneDamagePerDay;
  const points = Math.min(state.ship.hull, damage);
  state.ship.hull -= points;
  if (points > 0) events.push({ type: 'hullDamaged', points });
}

/** Passes up to `steps` time steps, stopping early on arrival in a port. */
export function passTime(world: World, state: GameState, steps: number) {
  const events: SimEvent[] = [];
  let taken = 0;
  while (taken < steps) {
    state.step += 1;
    taken += 1;
    sail(world, state, events);
    const arrived = events.some((event) => event.type === 'arrived');
    if (arrived) {
      noteVoyage(state);
      recordArrival(world, state);
      notePatronCall(world, state);
      favourArrival(world, state, events);
    }
    if (state.step % world.config.stepsPerDay === 0) {
      // Before the day's charges, so that the year's yield can meet them.
      yieldDayEnd(world, state, events);
      upkeepDayEnd(world, state, events);
      hullDamage(world, state, events);
      marketDayEnd(world, state);
      patronsDayEnd(world, state, events);
      favoursDayEnd(world, state, events);
      // After the standings, which the prices go by.
      recordPrices(world, state);
    }
    if (arrived) break;
  }
  return { steps: taken, events };
}
