// What must be true of every game state. Used by the tests and the soak test.

import { isSea, tileAt } from './grid.ts';
import { assertPlain } from './hash.ts';
import type { GameState } from './state.ts';
import { askingPrice, marketOf, midPrice } from './trade.ts';
import { holdUsed } from './upkeep.ts';
import type { World } from './world.ts';

const exact = (value: number) => Math.round(value * 1e9) / 1e9;

/** Plain sentences saying what is wrong with a state; none when all is well. */
export function checkInvariants(world: World, state: GameState): string[] {
  const problems: string[] = [];
  const whole = (name: string, value: number | undefined, least = 0) => {
    if (value === undefined || !Number.isInteger(value) || value < least) {
      problems.push(`${name} is ${value}: it must be a whole number of at least ${least}.`);
      return false;
    }
    return true;
  };

  whole('Silver', state.silver);
  whole('The silver owed', state.owed);
  whole('Food', state.food);
  whole('Water', state.water);
  whole('The step', state.step);
  for (const [good, units] of Object.entries(state.cargo)) whole(`The cargo of ${good}`, units);

  const { minPriceFactor, maxPriceFactor } = world.economy;
  for (const port of world.ports) {
    for (const good of world.goods) {
      const stock = state.markets[port.id]?.[good.id];
      if (!whole(`The stock of ${good.id} at ${port.id}`, stock, 1)) continue;
      const market = marketOf(world, port.id, good.id);
      const sell = midPrice(world.economy, market, stock as number);
      const buy = askingPrice(world.economy, sell);
      const inside = sell >= exact(market.price * minPriceFactor) && sell <= exact(market.price * maxPriceFactor);
      if (!inside) problems.push(`The price of ${good.id} at ${port.id}, ${sell}, is outside its limits.`);
      if (!(buy > sell)) {
        problems.push(`At ${port.id} the buying price of ${good.id}, ${buy}, is not above the selling price, ${sell}.`);
      }
    }
  }

  const type = world.ships.find((entry) => entry.id === state.ship.type);
  if (type === undefined) {
    problems.push(`There is no ship type called "${state.ship.type}".`);
  } else {
    const used = holdUsed(world, state);
    if (used > type.holdSpace) problems.push(`Cargo and supplies take ${used} of a hold of ${type.holdSpace}.`);
    const { minimumCrew } = world.upkeep;
    const { crew, hull } = state.ship;
    if (!Number.isInteger(crew) || crew < minimumCrew || crew > type.crewMaximum) {
      problems.push(`The crew is ${crew}: it must be from ${minimumCrew} to ${type.crewMaximum}.`);
    }
    if (!Number.isInteger(hull) || hull < 0 || hull > type.sturdiness) {
      problems.push(`The hull is ${hull}: it must be from 0 to ${type.sturdiness}.`);
    }
  }

  const { place, course } = state;
  if (place.kind === 'port') {
    if (!world.ports.some((port) => port.id === place.port)) {
      problems.push(`The ship is in an unknown port, "${place.port}".`);
    }
  } else {
    const { longitude, latitude } = place.position;
    const { column, row } = tileAt(world.grid, longitude, latitude);
    if (!isSea(world.grid, column, row)) {
      problems.push(`The ship is not on a sea tile: longitude ${longitude}, latitude ${latitude}.`);
    }
  }
  if (course !== null && !(course.sailedKm >= 0 && course.sailedKm <= course.lengthKm)) {
    problems.push(`The course has ${course.sailedKm} km sailed of ${course.lengthKm}.`);
  }

  // Plain data is what JSON keeps exactly, so a state that passes survives a save.
  try {
    assertPlain(state);
  } catch (error) {
    problems.push(`The state cannot be saved as JSON and read back: ${(error as Error).message}`);
  }
  return problems;
}
