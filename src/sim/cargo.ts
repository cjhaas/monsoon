// The cargo aboard and where it was bought: `state.cargo` says how much of each good there
// is, and `state.cargoFrom` shares that out by the port each unit came from.

import type { GameState } from './state.ts';
import type { World } from './world.ts';

/** The origin of cargo loaded before origins were kept. */
export const UNKNOWN_ORIGIN = 'unknown';

export function addCargo(state: GameState, good: string, origin: string, units: number): void {
  state.cargo[good] = (state.cargo[good] ?? 0) + units;
  const lots = (state.cargoFrom[good] ??= {});
  lots[origin] = (lots[origin] ?? 0) + units;
}

/** The units of a good aboard that were not bought at this port. An origin may be a settlement. */
export function unitsNotFrom(state: GameState, good: string, port: string): number {
  return (state.cargo[good] ?? 0) - (state.cargoFrom[good]?.[port] ?? 0);
}

/**
 * Takes units off: the lot of `first` before any other, then the largest lot first, ties by
 * the order of the ports in the data with the unknown origin after them all. The lot of
 * `never` is left alone. The caller has checked that there are enough.
 *
 * A sale (no `never`) puts before all that order the number of held deliveries of the good
 * a lot counts for, fewest first: a unit counts unless bought in the patron's own port.
 */
export function takeCargo(
  world: World, state: GameState, good: string, units: number, { first, never }: { first?: string; never?: string },
): void {
  state.cargo[good] = (state.cargo[good] ?? 0) - units;
  const lots = (state.cargoFrom[good] ??= {});
  const order = [...world.ports.map((port) => port.id), ...world.settlements.map((entry) => entry.id), UNKNOWN_ORIGIN];
  const rank = (origin: string) => (origin === first ? 0 : 1);
  // A hand-over to a patron keeps the plain order.
  const homes = never !== undefined ? [] : state.favours.flatMap((favour) =>
    favour.kind === 'deliver' && favour.good === good
      ? [world.patrons.patrons.find((patron) => patron.id === favour.patron)!.port] : []);
  const wanted = (origin: string) => homes.filter((home) => home !== origin).length;
  const origins = Object.keys(lots)
    .filter((origin) => origin !== never)
    .sort((a, b) => wanted(a) - wanted(b) || rank(a) - rank(b) || lots[b]! - lots[a]! || order.indexOf(a) - order.indexOf(b));
  let left = units;
  for (const origin of origins) {
    const taken = Math.min(left, lots[origin]!);
    lots[origin] = lots[origin]! - taken;
    if (lots[origin] === 0) delete lots[origin];
    left -= taken;
  }
}
