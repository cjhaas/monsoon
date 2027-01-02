// Time passes one fixed step at a time: the ship moves, and each day's end has its costs.

import { noteVoyage } from './career.ts';
import type { SimEvent } from './events.ts';
import { favourArrival, favoursDayEnd } from './favours.ts';
import { yieldDayEnd } from './grants.ts';
import { appear, insideSquall, meetingsStep, squallDayEnd, bearingTo } from './meetings.ts';
import { reefKnown, reefPosition } from './reefs.ts';
import { notePatronCall, patronsDayEnd } from './patrons.ts';
import { dayWear, sail, shipPosition } from './sailing.ts';
import { settlementKnown, settlementsDayEnd } from './settlements.ts';
import { see } from './sight.ts';
import type { GameState } from './state.ts';
import { marketDayEnd, recordArrival, recordPrices } from './trade.ts';
import { upkeepDayEnd } from './upkeep.ts';
import type { World } from './world.ts';

/** A day at sea in a gale or on a closed coast wears the hull. */
function hullDamage(world: World, state: GameState, events: SimEvent[]): void {
  if (state.place.kind === 'port') return;
  const day = state.step / world.config.stepsPerDay - 1; // the day that has ended
  const position = shipPosition(world, state);
  const wear = dayWear(world, state.seed, position, day);
  if (wear === null) return;
  const points = Math.min(state.ship.hull, wear.points);
  state.ship.hull -= points;
  if (points > 0) events.push({ type: 'hullDamaged', ...wear, points });
}

/**
 * Passes up to `steps` time steps, stopping early on arrival, when a sail, a squall or a reef
 * first comes into sight, and when the ship is caught; none passes while she is. `through`
 * passes the whole of them past any sighting: the days lost to pirates.
 */
export function passTime(world: World, state: GameState, steps: number, through = false) {
  const events: SimEvent[] = [];
  let taken = 0;
  while (taken < steps && state.meetings.caughtBy === null) {
    const before = events.length;
    const wasInSquall = state.meetings.things.length > 0 && insideSquall(world, state, shipPosition(world, state));
    state.step += 1;
    taken += 1;
    sail(world, state, events);
    const unsighted = world.settlements.filter((entry) => !settlementKnown(world, state, entry.id));
    const unseenReefs = world.reefs.filter((reef) => !reefKnown(world, state, reef));
    see(world, state.seen, shipPosition(world, state));
    for (const reef of unseenReefs) {
      if (reefKnown(world, state, reef)) {
        events.push({ type: 'sighted', what: 'reef', bearing: bearingTo(shipPosition(world, state), reefPosition(reef)) });
      }
    }
    for (const { id } of unsighted) {
      if (settlementKnown(world, state, id)) events.push({ type: 'settlementSighted', settlement: id });
    }
    // A call at a settlement stops the clock as arriving does, but is no voyage made and no port called at.
    const stopped = events.some((event) => event.type === 'arrived' || event.type === 'calledAt');
    if (events.some((event) => event.type === 'arrived')) {
      noteVoyage(state);
      recordArrival(world, state);
      notePatronCall(world, state);
      favourArrival(world, state, events);
    }
    meetingsStep(world, state, events);
    if (state.meetings.things.length > 0 && state.place.kind !== 'port' && insideSquall(world, state, shipPosition(world, state))) {
      state.meetings.squallWear += world.meetings.squall.damagePerDay;
      if (!wasInSquall) events.push({ type: 'inSquall' });
    }
    if (state.step % world.config.stepsPerDay === 0) {
      // Before the day's charges, so that the year's yield can meet them.
      yieldDayEnd(world, state, events);
      upkeepDayEnd(world, state, events);
      hullDamage(world, state, events);
      squallDayEnd(world, state, events);
      marketDayEnd(world, state);
      settlementsDayEnd(world, state, state.step / world.config.stepsPerDay);
      patronsDayEnd(world, state, events);
      favoursDayEnd(world, state, events);
      // After the standings, which the prices go by.
      recordPrices(world, state);
      appear(world, state, state.step / world.config.stepsPerDay);
    }
    const here = events.slice(before);
    // In port nothing stops the days: a reef off the harbor is only marked as they pass.
    if (stopped || (!through && state.place.kind === 'sea' && here.some((event) => event.type === 'sighted'))) break;
  }
  return { steps: taken, events };
}
