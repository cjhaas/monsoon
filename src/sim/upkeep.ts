// Supplies, hold space, wages and port charges. All amounts are whole numbers.

import type { SimEvent } from './events.ts';
import type { Ship } from './schemas.ts';
import { dayNumber, type GameState } from './state.ts';
import type { World } from './world.ts';

export function shipType(world: World, ship: { type: string }): Ship {
  const type = world.ships.find((entry) => entry.id === ship.type);
  if (type === undefined) throw new RangeError(`Unknown ship type "${ship.type}"`);
  return type;
}

function supplySpace(world: World, food: number, water: number): number {
  return (
    Math.ceil(food / world.upkeep.foodRationsPerHoldUnit) +
    Math.ceil(water / world.upkeep.waterRationsPerHoldUnit)
  );
}

function cargoSpace(world: World, state: GameState): number {
  return world.goods.reduce((sum, good) => sum + (state.cargo[good.id] ?? 0) * good.holdSpace, 0);
}

/** Hold units taken up by what is aboard, supplies and cargo together. */
export function holdUsed(world: World, state: GameState): number {
  return supplySpace(world, state.food, state.water) + cargoSpace(world, state);
}

export function holdFree(world: World, state: GameState): number {
  return shipType(world, state.ship).holdSpace - holdUsed(world, state);
}

/** `holdUsed`, shared out. Food and water are each rounded up to whole units of space. */
export function holdParts(world: World, state: GameState): { cargo: number; food: number; water: number } {
  return { cargo: cargoSpace(world, state), food: supplySpace(world, state.food, 0), water: supplySpace(world, 0, state.water) };
}

/** Silver that falls due for one day: wages, and in port the crew's keep as well. */
export function dailyCost(world: World, state: GameState): number {
  return crewCost(world, state.ship.crew, state.place.kind);
}

/** A day's cost of this many hands, lying in port or at sea. */
export function crewCost(world: World, crew: number, where: 'port' | 'sea'): number {
  const { wagePerCrewPerDay, portUpkeepPerCrewPerDay } = world.upkeep;
  return crew * (wagePerCrewPerDay + (where === 'port' ? portUpkeepPerCrewPerDay : 0));
}

/** Whole days the food aboard will feed the present crew. */
export function foodDays(world: World, state: GameState): number {
  return Math.floor(state.food / (state.ship.crew * world.upkeep.foodPerCrewPerDay));
}

export function waterDays(world: World, state: GameState): number {
  return Math.floor(state.water / (state.ship.crew * world.upkeep.waterPerCrewPerDay));
}

/** Takes up to `count` people off the crew, never below the minimum, and returns how many. */
function loseCrew(world: World, state: GameState, count: number): number {
  const lost = Math.max(0, Math.min(count, state.ship.crew - world.upkeep.minimumCrew));
  state.ship.crew -= lost;
  return lost;
}

function eatAndDrink(world: World, state: GameState, events: SimEvent[]): void {
  const { upkeep } = world;
  const foodNeeded = state.ship.crew * upkeep.foodPerCrewPerDay;
  const waterNeeded = state.ship.crew * upkeep.waterPerCrewPerDay;
  const hungry = state.food < foodNeeded;
  const thirsty = state.water < waterNeeded;
  state.food = Math.max(0, state.food - foodNeeded);
  state.water = Math.max(0, state.water - waterNeeded);

  const shortages = [
    { short: hungry, deaths: upkeep.deathsPerDayWithoutFood, cause: 'hunger' },
    { short: thirsty, deaths: upkeep.deathsPerDayWithoutWater, cause: 'thirst' },
  ] as const;
  for (const { short, deaths, cause } of shortages) {
    const count = short ? loseCrew(world, state, deaths) : 0;
    if (count > 0) events.push({ type: 'crewDied', count, cause });
  }
}

/**
 * A captain in port with nothing to trade with is advanced a little by a merchant,
 * who also settles everything owed.
 */
function advanceStake(world: World, state: GameState, events: SimEvent[]): void {
  const { stakeSilver: silver, stakeMinDaysApart } = world.harbour;
  if (state.silver !== 0 || Object.values(state.cargo).some((units) => units > 0)) return;
  const day = dayNumber(state, world);
  if (state.lastStakeDay !== null && day - state.lastStakeDay < stakeMinDaysApart) return;
  state.silver += silver;
  state.stakes += 1;
  state.lastStakeDay = day;
  const settled = state.owed;
  state.owed = 0;
  events.push({ type: 'stakeGiven', silver, settled });
}

/** The day's eating, charges and desertions. The ship counts as where it is as the day ends. */
export function upkeepDayEnd(world: World, state: GameState, events: SimEvent[]): void {
  const atSea = state.place.kind === 'sea';
  if (atSea) eatAndDrink(world, state, events);

  state.owed += dailyCost(world, state);
  const paid = Math.min(state.silver, state.owed);
  state.silver -= paid;
  state.owed -= paid;

  if (state.owed > 0) {
    events.push({ type: 'wagesUnpaid', owed: state.owed });
    if (!atSea) {
      const count = loseCrew(world, state, world.upkeep.crewLeavingPerDayWhenOwed);
      if (count > 0) events.push({ type: 'crewLeft', count });
    }
  }
  if (!atSea) advanceStake(world, state, events);
}

export function purchaseCost(world: World, food: number, water: number): number {
  const { foodPricePer100, waterPricePer100 } = world.upkeep;
  return Math.ceil((food * foodPricePer100) / 100) + Math.ceil((water * waterPricePer100) / 100);
}

// Each of these says why a command in port would be refused, or null if it would be done.

export function hireRefusal(world: World, state: GameState, count: number): string | null {
  if (state.place.kind !== 'port') return 'The ship is at sea: crew can be hired only in port.';
  if (state.owed > 0) return 'The crew will not sign on while wages are owed.';
  const { crewMaximum } = shipType(world, state.ship);
  if (state.ship.crew + count > crewMaximum) return `The ship holds no more than ${crewMaximum} crew.`;
  if (count * world.upkeep.hireCostPerCrew > state.silver) return 'There is not enough silver to hire them.';
  return null;
}

export function dismissRefusal(world: World, state: GameState, count: number): string | null {
  if (state.place.kind !== 'port') return 'The ship is at sea: crew can be dismissed only in port.';
  const { minimumCrew } = world.upkeep;
  if (state.ship.crew - count < minimumCrew) return `The ship cannot do with fewer than ${minimumCrew} crew.`;
  return null;
}

export function suppliesRefusal(world: World, state: GameState, food: number, water: number): string | null {
  if (state.place.kind !== 'port') return 'The ship is at sea: supplies can be bought only in port.';
  if (food === 0 && water === 0) return 'Nothing was asked for.';
  if (purchaseCost(world, food, water) > state.silver) return 'There is not enough silver for these supplies.';
  const needed = supplySpace(world, state.food + food, state.water + water) + cargoSpace(world, state);
  if (needed > shipType(world, state.ship).holdSpace) {
    return 'There is not room in the hold for these supplies.';
  }
  return null;
}
