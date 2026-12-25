// What must be true of every game state. Used by the tests and the simulated careers.

import { isSea, tileAt } from './grid.ts';
import { assertPlain } from './hash.ts';
import { fromDayNumber } from './calendar.ts';
import { UNKNOWN_ORIGIN } from './cargo.ts';
import { changeIds, type Errand } from './favours.ts';
import { PROPERTY_TIERS } from './patrons-schema.ts';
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
  for (const good of new Set([...Object.keys(state.cargo), ...Object.keys(state.cargoFrom)])) {
    let sum = 0;
    for (const [origin, units] of Object.entries(state.cargoFrom[good] ?? {})) {
      if (origin !== UNKNOWN_ORIGIN && !world.ports.some((port) => port.id === origin)) {
        problems.push(`Some ${good} aboard was bought at an unknown port, "${origin}".`);
      }
      whole(`The ${good} from ${origin}`, units, 1);
      sum += units;
    }
    const aboard = state.cargo[good] ?? 0;
    if (sum !== aboard) problems.push(`The origins of ${good} add up to ${sum}, but ${aboard} are aboard.`);
  }

  const today = Math.floor(state.step / world.config.stepsPerDay);
  const yearOf = (day: number) => fromDayNumber(day, world.config.startDate).year;
  const { bands, patrons } = world.patrons;
  const changes = changeIds(world);
  /** What holds of a favour whether it is on offer or accepted. */
  const errand = (name: string, offer: Errand) => {
    if (offer.kind === 'deliver' || offer.kind === 'houseGoods') {
      if (!world.goods.some((good) => good.id === offer.good)) problems.push(`${name} asks for an unknown good, "${offer.good}".`);
      whole(`The units of ${name}`, offer.units, 1);
    } else if (!world.ports.some((port) => port.id === offer.port)) {
      problems.push(`${name} names an unknown port, "${offer.port}".`);
    }
    if (offer.kind === 'houseGoods') whole(`The sum of ${name}`, offer.sum, 1);
    else if (offer.kind !== 'stayAway') whole(`The payment for ${name}`, offer.payment);
    whole(`The last day of ${name}`, offer.lastDay);
    if (offer.firstDay !== null && (!whole(`The first day of ${name}`, offer.firstDay) || offer.firstDay > offer.lastDay)) {
      problems.push(`${name} opens after its last day.`);
    }
    if (!changes.includes(offer.change)) problems.push(`${name} hangs on an unknown wind change, "${offer.change}".`);
  };

  for (const id of Object.keys(state.patrons)) {
    if (!patrons.some((patron) => patron.id === id)) problems.push(`There is no patron called "${id}".`);
  }
  for (const { id } of patrons) {
    const entry = state.patrons[id];
    if (entry === undefined) {
      problems.push(`There is no standing with the patron "${id}".`);
      continue;
    }
    const { standing, highestBand, lastCallDay, giftYear, giftsGiven } = entry;
    const highest = bands.findIndex((band) => band.id === highestBand);
    if (highest < 0) problems.push(`The highest band held with ${id} is "${highestBand}": there is no such band.`);
    if (whole(`The standing with ${id}`, standing)) {
      if (standing > 100) problems.push(`The standing with ${id} is ${standing}: it must be at most 100.`);
    }
    if (lastCallDay !== null && whole(`The day of the last call on ${id}`, lastCallDay) && lastCallDay > today) {
      problems.push(`The day of the last call on ${id} is ${lastCallDay}: it has not yet come.`);
    }
    // The step may itself be broken, which is reported above.
    if (Number.isInteger(today) && !(Number.isInteger(giftYear) && giftYear >= yearOf(0) && giftYear <= yearOf(today))) {
      problems.push(`The year of the last gift to ${id} is ${giftYear}: it must be from the start of the game to now.`);
    }
    whole(`The gifts given to ${id} in a year`, giftsGiven);
    const { offer, offerUntil, favoursDone, greatFavoursDone, favoursFailed } = entry;
    if (offerUntil !== null) whole(`The day the offer of ${id} runs out`, offerUntil);
    if (offer !== null) {
      if (offerUntil === null) problems.push(`The offer of ${id} has no day on which it runs out.`);
      if (offer.patron !== id) problems.push(`The offer of ${id} is in the name of "${offer.patron}".`);
      errand(`The offer of ${id}`, offer);
      if (whole(`The last day to accept the offer of ${id}`, offer.acceptBy)) {
        if (offer.acceptBy > offer.lastDay) problems.push(`The offer of ${id} can be accepted after its last day.`);
        if (offerUntil !== null && offer.acceptBy >= offerUntil) {
          problems.push(`The offer of ${id} can be accepted after it has run out.`);
        }
      }
    }
    whole(`The favours done for ${id}`, favoursDone);
    whole(`The great favours done for ${id}`, greatFavoursDone);
    whole(`The favours failed for ${id}`, favoursFailed);
    if (greatFavoursDone > favoursDone) problems.push(`More great favours than favours have been done for ${id}.`);
    whole(`The debt to ${id}`, entry.debt);
    // What was given or bought is kept, whatever the data now asks for it.
    if (typeof entry.title !== 'boolean') problems.push(`It is not said whether ${id} has given a title.`);
    const tiers = new Set<string>();
    for (const { tier, day } of entry.property) {
      const name = `The ${tier} from ${id}`;
      if (!PROPERTY_TIERS.includes(tier)) {
        problems.push(`Property of an unknown tier, "${tier}", is held from ${id}.`);
        continue;
      }
      if (tiers.has(tier)) problems.push(`${name} is held twice.`);
      tiers.add(tier);
      if (whole(`The day ${name} was bought`, day) && day > today) problems.push(`${name} was bought on a day not yet come.`);
    }
    if (entry.debt > 0 && offer !== null) problems.push(`Something is on offer from ${id}, to whom silver is owed.`);
  }

  whole('The next favour id', state.nextFavourId, 1);
  const ids = new Set<number>();
  const served = new Set<string>();
  for (const favour of state.favours) {
    const name = `Favour ${favour.id}`;
    whole(`The id of a favour`, favour.id, 1);
    if (ids.has(favour.id)) problems.push(`Two favours have the id ${favour.id}.`);
    ids.add(favour.id);
    if (favour.id >= state.nextFavourId) problems.push(`${name} has an id not yet given out.`);
    if (!patrons.some((patron) => patron.id === favour.patron)) {
      problems.push(`${name} is for a patron who is not, "${favour.patron}".`);
    }
    if (served.has(favour.patron)) problems.push(`A second favour is held for "${favour.patron}".`);
    served.add(favour.patron);
    errand(name, favour);
    if (favour.kind === 'envoy' && favour.party !== 'aboard' && favour.party !== 'ashore') {
      problems.push(`The envoy's party of ${name} is neither aboard nor ashore.`);
    }
    if (favour.kind === 'houseGoods' && typeof favour.calledElsewhere !== 'boolean') {
      problems.push(`${name} does not say whether the ship has called at another port.`);
    }
    if (whole(`The day ${name} was accepted`, favour.acceptedDay)) {
      if (favour.acceptedDay > today) problems.push(`${name} was accepted on a day not yet come.`);
      if (favour.acceptedDay > favour.lastDay) problems.push(`${name} was accepted after its last day.`);
    }
    if (favour.lastDay < today) problems.push(`${name} is still held after its last day.`);
  }

  for (const port of world.ports) {
    const day = state.lastTradeDay[port.id];
    if (day === null) continue;
    if (whole(`The day of the last trade at ${port.id}`, day) && (day as number) > today) {
      problems.push(`The day of the last trade at ${port.id} is ${day}: it has not yet come.`);
    }
  }
  for (const port of Object.keys(state.lastTradeDay)) {
    if (!world.ports.some((entry) => entry.id === port)) problems.push(`A trade is noted at an unknown port, "${port}".`);
  }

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

  const { place, course, portsCalled, voyages, retired } = state;
  whole('The count of voyages', voyages);
  if (new Set(portsCalled).size !== portsCalled.length) problems.push('A port is counted twice among those called at.');
  for (const id of portsCalled) {
    if (!world.ports.some((port) => port.id === id)) problems.push(`An unknown port, "${id}", is counted as called at.`);
  }
  if (place.kind === 'port' && !portsCalled.includes(place.port)) {
    problems.push(`The ship is in ${place.port}, which is not counted among the ports called at.`);
  }
  if (voyages < portsCalled.length - 1) {
    problems.push(`Only ${voyages} voyages are counted for ${portsCalled.length} ports called at.`);
  }
  if (retired !== null) {
    if (whole('The day of retirement', retired.day) && retired.day > today) problems.push('The captain retired on a day not yet come.');
    if (state.favours.length > 0) problems.push('A favour is still held in retirement.');
    if (Object.values(state.patrons).some((entry) => entry.offer !== null)) problems.push('A favour is still on offer in retirement.');
    if (place.kind !== 'port') problems.push('The captain has retired at sea.');
    if (course !== null) problems.push('A course is set in retirement.');
  }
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
