// The small places on the coast. None is known until its anchorage has been within sight, which
// the seen sea records, so nothing more is kept for it. Each sells food and water and one good,
// and buys a little, at prices that do not move; its stock and appetite are counted by the unit
// and come back one at a time, each after its days counted from when it was taken.

import { addCargo, takeCargo } from './cargo.ts';
import type { Position } from './grid.ts';
import { tileCentre } from './grid.ts';
import type { Settlement } from './settlements-schema.ts';
import { positionSeen } from './sight.ts';
import { dayNumber, type GameState } from './state.ts';
import { holdFree } from './upkeep.ts';
import type { World } from './world.ts';

export function settlementOf(world: World, id: string): Settlement | undefined {
  return world.settlements.find((entry) => entry.id === id);
}

/** The settlement the ship lies at, or none. */
export function settlementHere(world: World, state: Pick<GameState, 'place'>): Settlement | undefined {
  return state.place.kind === 'settlement' ? settlementOf(world, state.place.settlement) : undefined;
}

export function settlementAnchorage(world: World, id: string): Position {
  const found = settlementOf(world, id);
  if (found === undefined) throw new RangeError(`Unknown settlement "${id}"`);
  return tileCentre(world.grid, found.anchorage.column, found.anchorage.row);
}

/** Whether it has ever been within sight: until then it is not drawn, named or to be made for. */
export function settlementKnown(world: World, state: Pick<GameState, 'seen'>, id: string): boolean {
  return positionSeen(world, state, settlementAnchorage(world, id));
}

export function knownSettlements(world: World, state: Pick<GameState, 'seen'>): Settlement[] {
  return world.settlements.filter((entry) => settlementKnown(world, state, entry.id));
}

/** What is left to be had at each, and how much of each good it will still take. */
export function freshSettlements(world: World): GameState['settlements'] {
  return Object.fromEntries(world.settlements.map((entry) => [entry.id, {
    stock: entry.sells.stock,
    wants: Object.fromEntries(entry.buys.map((row) => [row.good, row.units])),
    restockOn: null,
    wantsOn: {},
  }]));
}

/**
 * Fits a loaded game to the settlements as the data now has them: one added since is given its
 * full stock, one gone is dropped, and no figure is left above what the data now allows.
 */
export function fitSettlements(world: World, state: GameState): void {
  const fresh = freshSettlements(world);
  for (const [id, full] of Object.entries(fresh)) {
    const held = state.settlements[id];
    if (held === undefined) continue;
    if (held.stock < full.stock) {
      full.stock = held.stock;
      full.restockOn = held.restockOn;
    }
    for (const [good, units] of Object.entries(full.wants)) {
      const wanted = held.wants[good] ?? units;
      if (wanted >= units) continue;
      full.wants[good] = wanted;
      const due = held.wantsOn[good];
      if (due !== undefined) full.wantsOn[good] = due;
    }
  }
  state.settlements = fresh;
}

/**
 * `day` is the number of the day now beginning. A unit comes back on the day set for it, and the
 * next is due that many days later, until there are as many as the data allows.
 */
export function settlementsDayEnd(world: World, state: GameState, day: number): void {
  for (const entry of world.settlements) {
    const held = state.settlements[entry.id]!;
    const { stock, restockDays } = entry.sells;
    if (held.stock < stock) {
      // With no day set, as when the data has raised the most since, the count begins today.
      held.restockOn ??= day + restockDays;
      if (day >= held.restockOn) {
        held.stock += 1;
        held.restockOn = held.stock < stock ? day + restockDays : null;
      }
    }
    for (const row of entry.buys) {
      if (held.wants[row.good]! >= row.units) continue;
      const due = (held.wantsOn[row.good] ??= day + row.recoverDays);
      if (day < due) continue;
      held.wants[row.good]! += 1;
      if (held.wants[row.good]! < row.units) held.wantsOn[row.good] = day + row.recoverDays;
      else delete held.wantsOn[row.good];
    }
  }
}

// --- Trade ---

const goodNamed = (world: World, good: string) => world.goods.find((entry) => entry.id === good);

export const wantsNoMoreWords = (name: string) => `${name} wants no more just now.`;

export function settlementBuyRefusal(world: World, state: GameState, good: string, quantity: number): string | null {
  const here = settlementHere(world, state)!;
  const entry = goodNamed(world, good);
  if (entry === undefined) return `There is no good called "${good}".`;
  if (good !== here.sells.good) return `${here.name} does not sell ${entry.name.toLowerCase()}.`;
  const { stock } = state.settlements[here.id]!;
  if (stock === 0) return 'There is none to be had just now.';
  if (quantity > stock) return `There ${stock === 1 ? 'is only 1' : `are only ${stock}`} to be had.`;
  if (quantity * here.sells.price > state.silver) return 'There is not enough silver to buy that.';
  if (quantity * entry.holdSpace > holdFree(world, state)) return 'There is not room in the hold for that.';
  return null;
}

export function settlementSellRefusal(world: World, state: GameState, good: string, quantity: number): string | null {
  const here = settlementHere(world, state)!;
  const entry = goodNamed(world, good);
  if (entry === undefined) return `There is no good called "${good}".`;
  if (!here.buys.some((row) => row.good === good)) return `${here.name} does not buy ${entry.name.toLowerCase()}.`;
  const aboard = state.cargo[good] ?? 0;
  if (quantity > aboard) {
    if (aboard === 0) return 'There is none aboard to sell.';
    return aboard === 1 ? 'There is only 1 aboard to sell.' : `There are only ${aboard} aboard to sell.`;
  }
  const wanted = state.settlements[here.id]!.wants[good]!;
  if (wanted === 0) return wantsNoMoreWords(here.name);
  if (quantity > wanted) return `${here.name} will take only ${wanted} more.`;
  return null;
}

export function settlementMostBuyable(world: World, state: GameState, good: string): number {
  const here = settlementHere(world, state)!;
  if (good !== here.sells.good) return 0;
  const { stock } = state.settlements[here.id]!;
  const room = Math.floor(holdFree(world, state) / goodNamed(world, good)!.holdSpace);
  return Math.max(0, Math.min(stock, room, Math.floor(state.silver / here.sells.price)));
}

/** Call only when `settlementBuyRefusal` gives null. */
export function settlementBuy(world: World, state: GameState, good: string, quantity: number): void {
  const here = settlementHere(world, state)!;
  state.silver -= quantity * here.sells.price;
  const held = state.settlements[here.id]!;
  held.stock -= quantity;
  held.restockOn ??= dayNumber(state, world) + here.sells.restockDays;
  addCargo(state, good, here.id, quantity);
}

/** Call only when `settlementSellRefusal` gives null. */
export function settlementSell(world: World, state: GameState, good: string, quantity: number): void {
  const here = settlementHere(world, state)!;
  const row = here.buys.find((each) => each.good === good)!;
  state.silver += quantity * row.price;
  const held = state.settlements[here.id]!;
  held.wants[good]! -= quantity;
  held.wantsOn[good] ??= dayNumber(state, world) + row.recoverDays;
  takeCargo(world, state, good, quantity, { first: here.id });
}
