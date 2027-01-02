// What can be done in port: the wind changes to wait for and their forecast, repairs,
// changing ships and the tavern rumour. Nothing here changes the state.

import { fromDayNumber } from './calendar.ts';
import { hashState } from './hash.ts';
import { standsAt } from './patrons.ts';
import { nextFraction, nextInt, seedRandom, type RandomState } from './random.ts';
import { buyPrice, sellIncome, sellsGood } from './trade.ts';
import { dayNumber, type GameState } from './state.ts';
import { envoyParties, envoySpace, holdUsed, shipType } from './upkeep.ts';
import { closedSeason, isClosed, turnDays, usualDay } from './wind.ts';
import type { World } from './world.ts';

/** A generator of its own for the given facts, so the game's is not touched. */
function randomFor(...facts: (string | number)[]): RandomState {
  return seedRandom(Number.parseInt(hashState(facts).slice(0, 8), 16));
}

// Drops the binary-fraction error of a product before it is rounded down.
const exact = (value: number) => Math.round(value * 1e9) / 1e9;

// --- Wind changes ---

export interface WindChange {
  id: string;
  name: string;
  /** The day it truly happens. The screens must not show this: see `windForecast`. */
  day: number;
}

interface Occurrence extends WindChange {
  year: number;
  /** The day it would fall on with no yearly shift. */
  usual: number;
}

function changesIn(world: World, seed: number, year: number): Occurrence[] {
  const { turns, closedZones } = world.wind;
  const { springTurnName, autumnTurnName } = world.harbour;
  const days = turnDays(world, seed, year);
  const changes = [
    { id: 'spring-turn', name: springTurnName, day: days.spring, usual: usualDay(world, year, turns.spring) },
    { id: 'autumn-turn', name: autumnTurnName, day: days.autumn, usual: usualDay(world, year, turns.autumn) },
  ];
  for (const zone of closedZones) {
    const season = closedSeason(world, seed, zone.id, year);
    const coast = `The ${zone.name.charAt(0).toLowerCase()}${zone.name.slice(1)}`;
    changes.push(
      { id: `closes:${zone.id}`, name: `${coast} closes`, day: season.closes, usual: usualDay(world, year, zone.closes) },
      { id: `opens:${zone.id}`, name: `${coast} opens`, day: season.opens, usual: usualDay(world, year, zone.opens) },
    );
  }
  return changes.map((change) => ({ ...change, year }));
}

/** The next time each change happens after today, soonest first. */
function occurrences(world: World, state: GameState): Occurrence[] {
  const today = dayNumber(state, world);
  const { year } = fromDayNumber(today, world.config.startDate);
  const next = new Map<string, Occurrence>();
  for (const offset of [0, 1]) {
    for (const change of changesIn(world, state.seed, year + offset)) {
      if (change.day > today && !next.has(change.id)) next.set(change.id, change);
    }
  }
  return [...next.values()].sort((a, b) => a.day - b.day);
}

export function comingChanges(world: World, state: GameState): WindChange[] {
  return occurrences(world, state).map(({ id, name, day }) => ({ id, name, day }));
}

/**
 * The last turn of the wind to have come, today's included: its wind is the one now
 * blowing. It goes by the true turn days, which once past are no secret.
 */
export function lastTurn(world: World, state: GameState): string {
  const today = dayNumber(state, world);
  const { year } = fromDayNumber(today, world.config.startDate);
  const passed = [year - 1, year]
    .flatMap((each) => changesIn(world, state.seed, each))
    .filter((change) => change.id.endsWith('-turn') && change.day <= today)
    .sort((a, b) => b.day - a.day);
  return passed[0]!.id;
}

// The screens and the tests ask every day, and hashing is slow, so each draw is kept.
const placeCache = new WeakMap<World, Map<string, number>>();

/** Where in its forecast span a change sits this year, from 0 up to 1. */
function placeInSpan(world: World, seed: number, id: string, year: number): number {
  let cache = placeCache.get(world);
  if (cache === undefined) placeCache.set(world, (cache = new Map()));
  const key = `${seed} ${year} ${id}`;
  let place = cache.get(key);
  if (place === undefined) cache.set(key, (place = nextFraction(randomFor('forecast', seed, id, year))));
  return place;
}

export interface ForecastEntry {
  id: string;
  name: string;
  earliest: number;
  latest: number;
}

/**
 * For each coming change, a span of days that holds the true day. It narrows as the
 * day nears, and where the true day sits in it is different each year.
 */
export function windForecast(world: World, state: GameState): ForecastEntry[] {
  const today = dayNumber(state, world);
  const { maxShiftDays } = world.wind;
  const { forecastMaxWidthDays, forecastWidthPerDayAhead } = world.harbour;
  return occurrences(world, state)
    .map(({ id, name, day, usual, year }) => {
      const width = Math.min(forecastMaxWidthDays, Math.floor(exact((day - today) * forecastWidthPerDayAhead)));
      const before = Math.round(width * placeInSpan(world, state.seed, id, year));
      return {
        id,
        name,
        earliest: Math.max(today + 1, usual - maxShiftDays, day - before),
        latest: Math.min(usual + maxShiftDays, day + (width - before)),
      };
    })
    .sort((a, b) => a.earliest - b.earliest || a.latest - b.latest);
}

/** Days from `from` up to but not on `to`. */
export interface ClosedSpan {
  from: number;
  to: number;
}

/**
 * The days this coast may be closed, this season and the next, as the captain can know them,
 * each taken at its worst: a closed coast opens on the latest day forecast, an open one
 * closes on the earliest. A season not yet forecast is taken at the furthest the turns come.
 */
export function closedSpans(world: World, state: GameState, zoneId: string): ClosedSpan[] {
  const zone = world.wind.closedZones.find((entry) => entry.id === zoneId)!;
  const today = dayNumber(state, world);
  const forecast = windForecast(world, state);
  const closes = forecast.find((entry) => entry.id === `closes:${zoneId}`)!;
  const opens = forecast.find((entry) => entry.id === `opens:${zoneId}`)!;
  const { maxShiftDays } = world.wind;
  const yearOf = (day: number) => fromDayNumber(day, world.config.startDate).year;
  const opening = (year: number) => usualDay(world, year, zone.opens) + maxShiftDays;
  if (isClosed(world, state.seed, zoneId, today)) {
    // The next closing forecast is the season after this one.
    return [{ from: today, to: opens.latest }, { from: closes.earliest, to: opening(yearOf(closes.earliest)) }];
  }
  const after = yearOf(closes.earliest) + 1;
  return [
    { from: closes.earliest, to: opens.latest },
    { from: usualDay(world, after, zone.closes) - maxShiftDays, to: opening(after) },
  ];
}

// --- Commands in port ---

// Time spent in port would carry off a ship with a course or a heading, so it must be dropped first.
function stayRefusal(state: GameState, what: string): string | null {
  if (state.place.kind !== 'port') return `The ship is at sea: ${what} only in port.`;
  if (state.course !== null) return 'A course is set: clear it before staying in port.';
  if (state.heading !== null) return 'A heading is held: drop it before staying in port.';
  return null;
}

export function sleepRefusal(state: GameState): string | null {
  // A day may be waited out at a settlement too, eating from the hold as at sea.
  const there: GameState = state.place.kind === 'settlement' ? { ...state, place: { kind: 'port', port: '' } } : state;
  return stayRefusal(there, 'a day can be slept away');
}

export function waitRefusal(world: World, state: GameState, change: string): string | null {
  if (state.place.kind === 'settlement') return 'At a settlement the wind is waited for only a day at a time.';
  const reason = stayRefusal(state, 'you can wait for the wind');
  if (reason !== null) return reason;
  if (!comingChanges(world, state).some((entry) => entry.id === change)) {
    return `There is no wind change called "${change}".`;
  }
  return null;
}

/**
 * A price at the present port: less the discount where its patron favours the captain.
 * Rounded up, so that work bought in parts is never cheaper than bought whole.
 */
function priceHere(world: World, state: GameState, price: number): number {
  const favoured = state.place.kind === 'port' && standsAt(world, state, state.place.port, world.patrons.favouredFromBand);
  return favoured ? Math.ceil(exact(price * (1 - world.patrons.favouredDiscount))) : price;
}

export function repairQuote(world: World, state: GameState, points: number) {
  const { repairSilverPerHullPoint, repairHullPointsPerDay } = world.harbour;
  return {
    silver: priceHere(world, state, points * repairSilverPerHullPoint),
    days: Math.ceil(points / repairHullPointsPerDay),
  };
}

export function repairRefusal(world: World, state: GameState, points: number): string | null {
  if (state.place.kind === 'settlement') return 'A settlement has no shipyard.';
  const reason = stayRefusal(state, 'the hull can be repaired');
  if (reason !== null) return reason;
  const missing = shipType(world, state.ship).sturdiness - state.ship.hull;
  if (missing === 0) return 'The hull needs no repair.';
  if (points > missing) return `Only ${missing} points of hull need repair.`;
  if (repairQuote(world, state, points).silver > state.silver) return 'There is not enough silver for the repair.';
  return null;
}

/**
 * `net` is the change to the captain's silver: the trade-in less the price. The trade-in is a
 * share of the old ship's undiscounted price, the same in every port; the data check keeps
 * that share no more than a discounted ship costs.
 */
export function shipQuote(world: World, state: GameState, type: string) {
  const price = priceHere(world, state, shipType(world, { type }).price);
  const old = shipType(world, state.ship);
  const tradeIn = Math.floor(exact((old.price * world.harbour.tradeInFraction * state.ship.hull) / old.sturdiness));
  return { price, tradeIn, net: tradeIn - price };
}

export function buyShipRefusal(world: World, state: GameState, type: string): string | null {
  if (state.place.kind === 'settlement') return 'A settlement has no shipyard.';
  if (state.place.kind !== 'port') return 'The ship is at sea: ships can be bought only in port.';
  const ship = world.ships.find((entry) => entry.id === type);
  if (ship === undefined) return `There is no ship called "${type}".`;
  if (!ship.soldAt.includes(state.place.port)) return `No ${ship.name} is for sale here.`;
  if (ship.id === state.ship.type) return 'You already own one.';
  if (state.ship.crew > ship.crewMaximum) return `Dismiss crew first: she holds no more than ${ship.crewMaximum}.`;
  const used = holdUsed(world, state);
  if (used > ship.holdSpace) {
    // Named when it is the parties that make the difference.
    if (used - envoySpace(world, state) > ship.holdSpace) return 'The cargo and supplies will not fit in her hold.';
    const who = envoyParties(state) === 1 ? 'envoy\u2019s party' : 'envoys\u2019 parties';
    return `The cargo, supplies and the ${who} will not fit in her hold.`;
  }
  if (state.silver + shipQuote(world, state, type).net < 0) return 'There is not enough silver to buy her.';
  return null;
}

// --- The tavern ---

export interface Rumour {
  port: string;
  good: string;
  /** What the good fetches there now. */
  sell: number;
}

/**
 * What one unit bought here would do best with there, if one unit of anything sold there
 * now would fetch more than one unit costs here now.
 */
function bestAt(world: World, state: GameState, here: string, there: string): Rumour | null {
  let best: Rumour | null = null;
  let bestRatio = 1;
  for (const good of world.goods) {
    // Nothing is told of that cannot be bought here.
    if (!sellsGood(world, here, good.id)) continue;
    const sell = sellIncome(world, state, there, good.id, 1);
    const ratio = sell / buyPrice(world, state, here, good.id);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = { port: there, good: good.id, sell };
    }
  }
  return best;
}

/**
 * The order in which the other ports are thought of in one period of talk. It rests only
 * on the seed, the port and the period.
 */
export function rumourOrder(world: World, seed: number, here: string, period: number): string[] {
  const others = world.ports.map((port) => port.id).filter((id) => id !== here);
  const random = randomFor('rumour', seed, here, period);
  const order: string[] = [];
  // Ports are drawn without putting any back.
  while (others.length > 0) order.push(...others.splice(nextInt(random, 0, others.length - 1), 1));
  return order;
}

/**
 * Talk of one other port: what bought here would do best there. The port told is the first
 * in the period's order that pays, so there is talk whenever any port pays. Within a period
 * it may change, when an earlier port in the order starts to pay or the one told of stops.
 */
export function tavernRumour(world: World, state: GameState): Rumour | null {
  if (state.place.kind !== 'port') return null;
  const here = state.place.port;
  const period = Math.floor(dayNumber(state, world) / world.harbour.rumourDays);
  for (const there of rumourOrder(world, state.seed, here, period)) {
    const rumour = bestAt(world, state, here, there);
    if (rumour !== null) return rumour;
  }
  return null;
}
