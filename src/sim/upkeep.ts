// Supplies, hold space, wages and port charges. All amounts are whole numbers.

import type { SimEvent } from './events.ts';
import { settlementHere } from './settlements.ts';
import type { Ship } from './schemas.ts';
import { dayNumber, type GameState } from './state.ts';
import type { World } from './world.ts';

export function shipType(world: World, ship: { type: string }): Ship {
  const type = world.ships.find((entry) => entry.id === ship.type);
  if (type === undefined) throw new RangeError(`Unknown ship type "${ship.type}"`);
  return type;
}

/** Hold units taken by this much food and water. */
export function supplySpace(world: World, food: number, water: number): number {
  return (
    Math.ceil(food / world.upkeep.foodRationsPerHoldUnit) +
    Math.ceil(water / world.upkeep.waterRationsPerHoldUnit)
  );
}

function cargoSpace(world: World, state: GameState): number {
  return world.goods.reduce((sum, good) => sum + (state.cargo[good.id] ?? 0) * good.holdSpace, 0);
}

/** The envoys\u2019 parties aboard. */
export function envoyParties(state: GameState): number {
  return state.favours.filter((favour) => favour.kind === 'envoy' && favour.party === 'aboard').length;
}

/** Hold units the envoys\u2019 parties take. */
export function envoySpace(world: World, state: GameState): number {
  return envoyParties(state) * world.patrons.envoyHoldUnits;
}

/** Those who eat and drink at sea: the crew, and the envoys\u2019 parties, who do no work and draw no wage. */
export function mouths(world: World, state: GameState): number {
  return state.ship.crew + envoyParties(state) * world.patrons.envoyPartySize;
}

/** Rations of food and of water that those aboard get through in a day at sea. */
export function seaRations(world: World, state: GameState): { food: number; water: number } {
  const { foodPerCrewPerDay, waterPerCrewPerDay } = world.upkeep;
  return { food: mouths(world, state) * foodPerCrewPerDay, water: mouths(world, state) * waterPerCrewPerDay };
}

/** Hold units taken up by what is aboard: supplies, cargo and envoys\u2019 parties. */
export function holdUsed(world: World, state: GameState): number {
  return supplySpace(world, state.food, state.water) + cargoSpace(world, state) + envoySpace(world, state);
}

export function holdFree(world: World, state: GameState): number {
  return shipType(world, state.ship).holdSpace - holdUsed(world, state);
}

/** `holdUsed`, shared out. Food and water are each rounded up to whole units of space. */
export function holdParts(world: World, state: GameState): { cargo: number; food: number; water: number; envoys: number } {
  return {
    cargo: cargoSpace(world, state), food: supplySpace(world, state.food, 0), water: supplySpace(world, 0, state.water),
    envoys: envoySpace(world, state),
  };
}

/** Silver that falls due for one day: wages, and in port the crew's keep as well. */
export function dailyCost(world: World, state: GameState): number {
  return crewCost(world, state.ship.crew, state.place.kind === 'port' ? 'port' : 'sea');
}

/** A day's cost of this many hands, lying in port or at sea. */
export function crewCost(world: World, crew: number, where: 'port' | 'sea'): number {
  const { wagePerCrewPerDay, portUpkeepPerCrewPerDay } = world.upkeep;
  return crew * (wagePerCrewPerDay + (where === 'port' ? portUpkeepPerCrewPerDay : 0));
}

/** Whole days the food aboard will feed those now aboard, at sea. */
export function foodDays(world: World, state: GameState): number {
  return Math.floor(state.food / seaRations(world, state).food);
}

export function waterDays(world: World, state: GameState): number {
  return Math.floor(state.water / seaRations(world, state).water);
}

/** Takes up to `count` people off the crew, never below the minimum, and returns how many. */
function loseCrew(world: World, state: GameState, count: number): number {
  const lost = Math.max(0, Math.min(count, state.ship.crew - world.upkeep.minimumCrew));
  state.ship.crew -= lost;
  return lost;
}

function eatAndDrink(world: World, state: GameState, events: SimEvent[]): void {
  const { upkeep } = world;
  // The parties eat as the crew does; only the crew die of a shortage.
  const { food: foodNeeded, water: waterNeeded } = seaRations(world, state);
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
  // A ship at a settlement is at sea for all of this.
  const atSea = state.place.kind !== 'port';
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

/** What this food and water costs where the ship lies: dearer at a settlement. */
export function suppliesCost(world: World, state: GameState, food: number, water: number): number {
  const here = settlementHere(world, state);
  if (here === undefined) return purchaseCost(world, food, water);
  return Math.ceil((food * here.foodPricePer100) / 100) + Math.ceil((water * here.waterPricePer100) / 100);
}

/** Days of food and water aboard, a part day counted as one: the most that can be put ashore. */
export function daysToPutAshore(world: World, state: GameState): number {
  const aDay = seaRations(world, state);
  return Math.max(Math.ceil(state.food / aDay.food), Math.ceil(state.water / aDay.water));
}

/**
 * What putting `days` of food and water ashore would take from each, and the hold units it would
 * free. Where one of the two runs out first, all that is left of it goes and no more.
 */
export function putAshoreAmounts(world: World, state: GameState, days: number): { food: number; water: number; room: number } {
  const aDay = seaRations(world, state);
  const food = Math.min(state.food, days * aDay.food);
  const water = Math.min(state.water, days * aDay.water);
  const room = supplySpace(world, state.food, state.water) - supplySpace(world, state.food - food, state.water - water);
  return { food, water, room };
}

export function putAshoreRefusal(world: World, state: GameState, days: number): string | null {
  if (state.place.kind === 'sea') return 'The ship is at sea: supplies can be put ashore only in port.';
  if (days === 0) return 'Nothing was asked for.';
  if (days > daysToPutAshore(world, state)) return 'There is not that much aboard.';
  return null;
}

// Each of these says why a command in port would be refused, or null if it would be done.

export function hireRefusal(world: World, state: GameState, count: number): string | null {
  if (state.place.kind === 'settlement') return 'A settlement has no crew for hire.';
  if (state.place.kind !== 'port') return 'The ship is at sea: crew can be hired only in port.';
  if (state.owed > 0) return 'The crew will not sign on while wages are owed.';
  const { crewMaximum } = shipType(world, state.ship);
  if (state.ship.crew + count > crewMaximum) return `The ship holds no more than ${crewMaximum} crew.`;
  if (count * world.upkeep.hireCostPerCrew > state.silver) return 'There is not enough silver to hire them.';
  return null;
}

export function dismissRefusal(world: World, state: GameState, count: number): string | null {
  if (state.place.kind === 'settlement') return 'Crew cannot be paid off at a settlement: only in port.';
  if (state.place.kind !== 'port') return 'The ship is at sea: crew can be dismissed only in port.';
  const { minimumCrew } = world.upkeep;
  if (state.ship.crew - count < minimumCrew) return `The ship cannot do with fewer than ${minimumCrew} crew.`;
  return null;
}

export function suppliesRefusal(world: World, state: GameState, food: number, water: number): string | null {
  if (state.place.kind === 'sea') return 'The ship is at sea: supplies can be bought only in port.';
  if (food === 0 && water === 0) return 'Nothing was asked for.';
  if (suppliesCost(world, state, food, water) > state.silver) return 'There is not enough silver for these supplies.';
  const needed = supplySpace(world, state.food + food, state.water + water) + cargoSpace(world, state) + envoySpace(world, state);
  if (needed > shipType(world, state.ship).holdSpace) {
    return 'There is not room in the hold for these supplies.';
  }
  return null;
}
