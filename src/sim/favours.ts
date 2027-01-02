// Favours: what a patron asks at an audience, the rules that keep an offer fair, and how
// one is finished or fails. There are four kinds: bring goods to the patron's port; sell the
// house's goods and bring back the sum named; carry an envoy and bring back the reply; and
// stay away from a rival port.

import { addCargo, takeCargo, unitsNotFrom } from './cargo.ts';
import { favourDeadline } from './deadline.ts';
import type { SimEvent } from './events.ts';
import { closedSpans, comingChanges, windForecast } from './harbour.ts';
import { giveTitle } from './grants.ts';
import { applyFavourStanding, bandFrom, debtRefusal, patronAt } from './patrons.ts';
import type { DeadlineKind, FavourRow, Patron } from './patrons-schema.ts';
import { nextFraction, nextInt } from './random.ts';
import { canReach } from './reach.ts';
import { fromDayNumber } from './calendar.ts';
import { findRoute, portRoute, type RouteResult } from './routes.ts';
import {
  anchorageOf, courseDaysLeft, estimateVoyage, shipPosition, shownVoyageDays, usualVoyageDays, wayRound, zonesOfPort,
} from './sailing.ts';
import { dayNumber, type GameState } from './state.ts';
import { marketOf, sellsGood } from './trade.ts';
import { envoyParties, envoySpace, holdFree, shipType, supplySpace } from './upkeep.ts';
import { isClosed, usualDay } from './wind.ts';
import type { World } from './world.ts';

/** What every kind of favour has. */
interface Terms {
  patron: string;
  /** The first day it can be finished, or null if any day up to the last will do. */
  firstDay: number | null;
  lastDay: number;
  deadline: DeadlineKind;
  /**
   * The wind change the deadline hangs on. The screens speak of this: the days above are
   * true ones, worked out from changes the captain can only forecast.
   */
  change: string;
  great: boolean;
}

/** What is asked, by kind. */
type Job =
  /** `payment` is the silver paid when it is done. */
  | { kind: 'deliver'; good: string; units: number; payment: number }
  /** `sum` is the silver to be brought back for the goods. */
  | { kind: 'houseGoods'; good: string; units: number; sum: number }
  | { kind: 'envoy'; port: string; payment: number }
  | { kind: 'stayAway'; port: string };

export type Errand = Terms & Job;

/** So many units of a good, asked by a patron by a day. */
export interface GoodsAsk {
  patron: string;
  good: string;
  units: number;
  lastDay: number;
}

/** A favour as offered. */
export type Offer = Errand & {
  /** The last day it may be accepted: after it the errand can no longer be done with days to spare. */
  acceptBy: number;
};

type HeldJob =
  | Exclude<Job, { kind: 'envoy' } | { kind: 'houseGoods' }>
  /** The sum is taken only once the ship has called at another port than the patron's. */
  | (Extract<Job, { kind: 'houseGoods' }> & { calledElsewhere: boolean })
  /** Once the party is ashore the reply is aboard. */
  | (Extract<Job, { kind: 'envoy' }> & { party: 'aboard' | 'ashore' });

/** A favour accepted and not yet finished or failed. */
export type Favour = Terms & HeldJob & { id: number; acceptedDay: number };

// Drops the binary-fraction error of a product before it is rounded down.
const exact = (value: number) => Math.round(value * 1e9) / 1e9;
const roundDown = (value: number) => Math.floor(exact(value));

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** The ids of the wind changes there are, as `comingChanges` gives them. */
export function changeIds(world: World): string[] {
  return ['spring-turn', 'autumn-turn', ...world.wind.closedZones.flatMap((zone) => [`closes:${zone.id}`, `opens:${zone.id}`])];
}

// --- The web rule ---

/** The ports that supply a good for a patron: elsewhere, selling it, cheaper than at the patron's port, and reachable. */
export function suppliers(world: World, patron: Pick<Patron, 'port'>, good: string): string[] {
  const { price } = marketOf(world, patron.port, good);
  const home = world.grid.anchorages[patron.port]!;
  return world.ports
    .map((port) => port.id)
    .filter((id) => id !== patron.port && sellsGood(world, id, good) && marketOf(world, id, good).price < price)
    .filter((id) => canReach(world, [], world.grid.anchorages[id]!, home));
}

/** The price a house names for each unit of its goods, before the sum is rounded. */
const floorPrice = (world: World, port: string, good: string) => world.patrons.houseFloorFactor * priceAt(world, port, good);

/** The other ports where a unit of a house's goods usually sells for more than the price it names, and reachable. */
export function payingPorts(world: World, patron: Pick<Patron, 'port'>, good: string): string[] {
  const floor = exact(floorPrice(world, patron.port, good));
  const home = world.grid.anchorages[patron.port]!;
  return world.ports
    .map((port) => port.id)
    .filter((id) => id !== patron.port && priceAt(world, id, good) > floor)
    .filter((id) => canReach(world, [], home, world.grid.anchorages[id]!));
}

/** The most that may be asked: a share of the second largest resting stock among the suppliers. */
export function supplyCap(world: World, patron: Pick<Patron, 'port'>, good: string): number {
  const stocks = suppliers(world, patron, good)
    .map((port) => marketOf(world, port, good).stock)
    .sort((a, b) => b - a);
  return roundDown(world.patrons.stockShare * (stocks[1] ?? 0));
}

/** The base price of a good at a port. */
const priceAt = (world: World, port: string, good: string) => marketOf(world, port, good).price;

/** The suppliers, cheapest first; equal prices keep the order of the ports. */
function cheapestFirst(world: World, patron: Pick<Patron, 'port'>, good: string): string[] {
  return suppliers(world, patron, good).sort((a, b) => priceAt(world, a, good) - priceAt(world, b, good));
}

/** The units of a good the captain's share of silver buys at this port's base price. */
function affordable(world: World, state: GameState, port: string, good: string): number {
  return roundDown((world.patrons.silverShare * state.silver) / priceAt(world, port, good));
}

// --- Deadlines ---

/** The days a row would have if it were offered today, or null if it has none. */
export function deadlineFor(
  world: World, state: GameState, patron: Pick<Patron, 'port'>, row: Pick<FavourRow, 'deadline' | 'follows'>,
): Pick<Offer, 'firstDay' | 'lastDay' | 'change'> | null {
  const coming = comingChanges(world, state);
  // Soonest first, and one of each, so the second turn is the turn after next.
  const turns = coming.filter((change) => change.id.endsWith('-turn'));
  switch (row.deadline) {
    case 'beforeClose': {
      const zone = zonesOfPort(world, patron.port)[0];
      const closing = coming.find((change) => change.id === `closes:${zone?.id}`);
      return closing === undefined ? null : { firstDay: null, lastDay: closing.day - 1, change: closing.id };
    }
    case 'thisSeason':
      return { firstDay: null, lastDay: turns[0]!.day - 1, change: turns[0]!.id };
    case 'roundTrip':
      return { firstDay: null, lastDay: turns[1]!.day - 1, change: turns[1]!.id };
    case 'firstArrivals': {
      const opening = coming.find((change) => change.id === row.follows);
      if (opening === undefined) return null;
      return { firstDay: opening.day, lastDay: opening.day + world.patrons.firstArrivalDays, change: opening.id };
    }
  }
}

// --- The fairness rule ---

/** The days on which, in a year with no shift, the wind changes or a coast closes or opens. */
function usualChangeDays(world: World, from: number, before: number): number[] {
  const { turns, closedZones } = world.wind;
  const dates = [turns.spring, turns.autumn, ...closedZones.flatMap((zone) => [zone.closes, zone.opens])];
  const days: number[] = [];
  const { year } = fromDayNumber(from, world.config.startDate);
  for (let each = year; usualDay(world, each, { month: 1, day: 1 }) < before; each += 1) {
    for (const date of dates) {
      const day = usualDay(world, each, date);
      if (day > from && day < before) days.push(day);
    }
  }
  return days.sort((a, b) => a - b);
}

function routeFromShip(world: World, state: GameState, port: string): RouteResult {
  if (state.place.kind === 'port') return portRoute(world, state.place.port, port);
  return findRoute(world.grid, shipPosition(world, state), anchorageOf(world, port));
}

/**
 * The days, counted from the start of the game, on which the errand is done with the supplier
 * and on which it is home, and the days under sail on each leg, which the supplies are for.
 */
interface Voyage {
  there: number;
  home: number;
  outDays: number;
  backDays: number;
}

/**
 * Null if it cannot be made: no way by sea. It may also be null if it would not be home by
 * the end of the day `limit`; a voyage given may still be later than that, so the caller looks.
 */
type Sail = (supplier: string, start: number, limit: number) => Voyage | null;

/** The coasts as the captain must take them: see `closedSpans`. */
function coastsShut(world: World, state: GameState) {
  const spans = new Map(world.wind.closedZones.map((zone) => [zone.id, closedSpans(world, state, zone.id)]));
  /** The span holding this time, if this coast may be shut then. */
  const shut = (zone: string, at: number) => spans.get(zone)!.find(({ from, to }) => from <= Math.floor(at) && Math.floor(at) < to);
  /** The first time from `time` on at which no coast of these ports may be shut. */
  const open = (ports: readonly string[], time: number) => {
    const zones = ports.flatMap((port) => zonesOfPort(world, port));
    let at = time;
    for (;;) {
      const span = zones.map((zone) => shut(zone.id, at)).find((each) => each !== undefined);
      if (span === undefined) return at;
      at = span.to;
    }
  };
  return { spans, shut, open };
}

/**
 * The errand from where the ship lies to a supplier and on to the patron\u2019s port, with the
 * ship\u2019s type sound and manned by the crew it needs, by the usual winds. A closed coast is
 * waited for until the latest day it is forecast to open: before leaving it, on reaching the
 * supplier\u2019s, and on reaching the patron\u2019s. Voyages once worked out are kept.
 */
function voyages(world: World, state: GameState, patron: Pick<Patron, 'port'>): Sail {
  const type = shipType(world, state.ship);
  const ship = { type: type.id, hull: type.sturdiness, crew: type.crewNeeded };
  const from = state.place.kind === 'port' ? state.place.port : null;
  const { open } = coastsShut(world, state);

  const sail: Sail = (supplier, start, limit) => {
    const leaves = from === null ? start : open([from], start);
    const out = routeFromShip(world, state, supplier);
    const back = portRoute(world, supplier, patron.port);
    if (!out.ok || !back.ok || leaves >= limit + 1) return null;
    // Each leg is given up as soon as it runs into the day after the limit.
    const outDays = usualVoyageDays(world, ship, state.seed, out.route, leaves, limit + 1);
    if (outDays === Infinity) return null;
    const there = open([supplier], leaves + outDays);
    if (there >= limit + 1) return null;
    const backDays = usualVoyageDays(world, ship, state.seed, back.route, there, limit + 1);
    if (backDays === Infinity) return null;
    return { there, home: open([patron.port], there + backDays), outDays, backDays };
  };

  // A voyage made stands for any limit; a null only for limits no later than the one asked.
  const known = new Map<string, { limit: number; voyage: Voyage | null }>();
  return (supplier, start, limit) => {
    const key = `${supplier} ${start}`;
    const kept = known.get(key);
    if (kept !== undefined && (kept.voyage !== null || limit <= kept.limit)) return kept.voyage;
    const voyage = sail(supplier, start, limit);
    known.set(key, { limit, voyage });
    return voyage;
  };
}

/** A coast that keeps the captain from where an errand would send him. */
export interface CoastInTheWay {
  /** The closed zone\u2019s name. */
  coast: string;
  /** Whether it is closed today; if not, it will be by the time the ship is there. */
  closed: boolean;
  /** When it is forecast to open. */
  opens: { earliest: number; latest: number };
}

/**
 * The closed coast an errand, offered or held, runs into: one behind which every port it must
 * still go to for some one thing lies, shut now or by the time the ship would be in, or the one
 * shutting the ship in the port where she lies; null if there is none, or for an errand that
 * goes nowhere.
 */
export function coastInTheWay(world: World, state: GameState, errand: Errand | Favour): CoastInTheWay | null {
  if (errand.kind === 'stayAway') return null;
  const patron = findPatron(world, errand.patron);
  const buyers = () => errand.kind === 'houseGoods' ? payingPorts(world, patron, errand.good)
    : errand.kind === 'deliver' ? suppliers(world, patron, errand.good) : [];
  const here = state.place.kind === 'port' ? state.place.port : null;
  // Each list is of ports any one of which will do for one thing still to be done.
  let needs: string[][];
  if (!('id' in errand)) needs = [errand.kind === 'envoy' ? [errand.port] : buyers()];
  else {
    needs = [[patron.port]];
    if (errand.kind === 'deliver' && unitsNotFrom(state, errand.good, patron.port) < errand.units) needs.unshift(buyers());
    if (errand.kind === 'houseGoods' && state.silver < errand.sum) needs.unshift(buyers());
    if (errand.kind === 'envoy' && errand.party === 'aboard') needs.unshift([errand.port]);
    needs = needs.filter((ports) => here === null || !ports.includes(here));
  }
  const { shut } = coastsShut(world, state);
  const now = state.step / world.config.stepsPerDay;
  const shutting = (port: string, at: number) =>
    zonesOfPort(world, port).find((each) => shut(each.id, now) ?? shut(each.id, at))?.id;
  /** The coast keeping all these ports from the ship, or null if any can be gone to. */
  const blocking = (ports: readonly string[]): string | null => {
    let found: string | null = null;
    for (const port of ports) {
      const way = routeFromShip(world, state, port);
      if (!way.ok) continue;
      const zone = shutting(port, now + usualVoyageDays(world, state.ship, state.seed, way.route, now));
      if (zone === undefined) return null;
      found ??= zone;
    }
    return found;
  };
  let found: string | null = null;
  // A ship shut in port with somewhere else to go is the first thing in the way.
  if ('id' in errand && needs.length > 0 && here !== null) found = shutting(here, now) ?? null;
  for (const ports of needs) found ??= blocking(ports);
  if (found === null) return null;
  const opens = windForecast(world, state).find((entry) => entry.id === `opens:${found}`)!;
  return {
    coast: world.wind.closedZones.find((zone) => zone.id === found)!.name,
    closed: isClosed(world, state.seed, found, dayNumber(state, world)),
    opens: { earliest: opens.earliest, latest: opens.latest },
  };
}

/** The last day the fairness rule lets an errand offered today end on. */
function fitLimit(world: World, state: GameState, lastDay: number): number {
  const today = dayNumber(state, world);
  return today + roundDown(world.patrons.fitShare * (lastDay - today));
}

/** The days an errand may set out on: now, or a later day of change before the limit. */
function startsBefore(world: World, state: GameState, limit: number): number[] {
  return [state.step / world.config.stepsPerDay, ...usualChangeDays(world, dayNumber(state, world), limit)];
}

/**
 * The hold units left beside the food and water for a leg of this many days, with the days of
 * margin: for the crew the ship needs, the parties aboard and `extra` more mouths.
 */
function roomFor(world: World, state: GameState, legDays: number, extra = 0): number {
  const { holdSpace, crewNeeded } = shipType(world, state.ship);
  const { foodPerCrewPerDay, waterPerCrewPerDay } = world.upkeep;
  const eating = crewNeeded + envoyParties(state) * world.patrons.envoyPartySize + extra;
  const rations = eating * (Math.ceil(exact(legDays)) + world.patrons.supplyMarginDays);
  return holdSpace - envoySpace(world, state) - supplySpace(world, rations * foodPerCrewPerDay, rations * waterPerCrewPerDay);
}

const goodSpace = (world: World, good: string) => world.goods.find((entry) => entry.id === good)!.holdSpace;

/**
 * The most units, up to `wanted`, that can be carried on an errand to a port and home,
 * ending by `limit` and setting out on one of `starts`: they must lie in the hold with the
 * supplies for one leg, the one on which the goods are aboard.
 */
function bringable(
  world: World, state: GameState, sail: Sail, port: string, good: string, starts: number[], limit: number, wanted: number,
  aboard: 'out' | 'home' = 'home',
): number {
  let most = 0;
  for (const start of starts) {
    if (most >= wanted) break;
    const voyage = sail(port, start, limit);
    if (voyage === null || Math.floor(voyage.home) > limit) continue;
    const leg = aboard === 'out' ? voyage.outDays : voyage.backDays;
    most = Math.max(most, Math.min(wanted, Math.floor(roomFor(world, state, leg) / goodSpace(world, good))));
  }
  return most;
}

/**
 * Whether an envoy can be taken to a port and the reply brought home by `limit`, setting out
 * at `start`. The party takes room on the way out; supplies are reckoned for it on both legs.
 */
function envoyFits(world: World, state: GameState, sail: Sail, port: string, start: number, limit: number): boolean {
  const voyage = sail(port, start, limit);
  if (voyage === null || Math.floor(voyage.home) > limit) return false;
  const { envoyHoldUnits, envoyPartySize } = world.patrons;
  return roomFor(world, state, voyage.outDays, envoyPartySize) >= envoyHoldUnits
    && roomFor(world, state, voyage.backDays, envoyPartySize) >= 0;
}

/**
 * The suppliers from which the errand can be done in time and in the hold, cheapest first:
 * see `voyages` and `bringable`. No more than `enough` are looked for.
 */
export function fairSuppliers(
  world: World, state: GameState, offer: GoodsAsk, enough = Infinity,
  sail: Sail = voyages(world, state, findPatron(world, offer.patron)),
): string[] {
  const limit = fitLimit(world, state, offer.lastDay);
  const starts = startsBefore(world, state, limit);
  const found: string[] = [];
  for (const supplier of cheapestFirst(world, findPatron(world, offer.patron), offer.good)) {
    if (found.length >= enough) break;
    if (bringable(world, state, sail, supplier, offer.good, starts, limit, offer.units) >= offer.units) found.push(supplier);
  }
  return found;
}

/**
 * The largest number of units, up to `wanted`, that as many suppliers as must be in reach can
 * each bring by `limit`, and that the silver reaches to at the price of the last of those,
 * cheapest first; 0 if there is none.
 */
function fairUnits(
  world: World, state: GameState, sail: Sail, patron: Patron, good: string, limit: number, wanted: number,
): number {
  const starts = startsBefore(world, state, limit);
  const need = world.patrons.minSuppliersInReach;
  // The loads of the suppliers so far, the cheapest looked at first, the largest first.
  const loads: number[] = [];
  let best = 0;
  for (const supplier of cheapestFirst(world, patron, good)) {
    const reach = affordable(world, state, supplier, good);
    // Dearer ports follow, so the silver reaches no further from here on.
    if (reach <= best) break;
    loads.push(bringable(world, state, sail, supplier, good, starts, limit, wanted));
    loads.sort((a, b) => b - a);
    const load = loads[need - 1] ?? 0;
    best = Math.max(best, Math.min(load, reach));
    if (load >= wanted) break;
  }
  return best;
}

/** As `fairSuppliers`, for a house's goods: the ports that pay more, and can be reached with them. */
export function fairBuyers(
  world: World, state: GameState, offer: GoodsAsk, enough = Infinity,
  sail: Sail = voyages(world, state, findPatron(world, offer.patron)),
): string[] {
  const limit = fitLimit(world, state, offer.lastDay);
  const starts = startsBefore(world, state, limit);
  const found: string[] = [];
  for (const port of payingPorts(world, findPatron(world, offer.patron), offer.good)) {
    if (found.length >= enough) break;
    if (bringable(world, state, sail, port, offer.good, starts, limit, offer.units, 'out') >= offer.units) found.push(port);
  }
  return found;
}

/**
 * The largest number of a house's goods, up to `wanted`, that as many paying ports as must be
 * in reach can each be reached with; 0 if none.
 */
function houseUnits(
  world: World, state: GameState, sail: Sail, patron: Patron, good: string, limit: number, wanted: number,
): number {
  const starts = startsBefore(world, state, limit);
  const need = world.patrons.minBuyersInReach;
  // The loads of the ports so far, the largest first.
  const loads: number[] = [];
  for (const port of payingPorts(world, patron, good)) {
    if ((loads[need - 1] ?? 0) >= wanted) break;
    loads.push(bringable(world, state, sail, port, good, starts, limit, wanted, 'out'));
    loads.sort((a, b) => b - a);
  }
  return loads[need - 1] ?? 0;
}

/**
 * The latest day, no later than `latest`, on which at least `need` of these ports each serve
 * the errand, setting out then or waiting for a later change; or null. A port's good days
 * are not one unbroken run, so the day itself is asked about.
 */
function lastGoodDay(
  world: World, state: GameState, ports: string[], need: number,
  serves: (port: string, start: number) => boolean, limit: number, latest: number,
): number | null {
  const today = dayNumber(state, world);
  const top = Math.min(latest, limit);
  const now = state.step / world.config.stepsPerDay;
  const changes = usualChangeDays(world, today, limit).reverse();
  // Accepted the day before a change at the latest, the errand may wait for it: every day up
  // to then serves. A day before today is none.
  const until: number[] = [];
  for (const port of ports) {
    const change = changes.find((day) => serves(port, day));
    until.push(change === undefined ? today - 1 : Math.min(top, change - 1));
    if (until.filter((day) => day >= top).length >= need) return top;
  }
  const floor = [...until].sort((a, b) => b - a)[need - 1] ?? today - 1;
  for (let day = top; day > floor; day -= 1) {
    let found = 0;
    for (let index = 0; index < ports.length && found + ports.length - index >= need; index += 1) {
      if (day <= until[index]! || serves(ports[index]!, day === today ? now : day)) found += 1;
      if (found >= need) return day;
    }
  }
  return floor < today ? null : floor;
}

/** The last day, no later than `latest`, on which accepting still passes the errand's rule, or null. */
function lastAcceptDay(
  world: World, state: GameState, sail: Sail, patron: Patron, errand: Errand, latest: number,
): number | null {
  const today = dayNumber(state, world);
  const { acceptMarginDays, minDaysToOffer, stayAwayOnlyIfTradedWithinDays } = world.patrons;
  if (errand.kind === 'stayAway') {
    const traded = state.lastTradeDay[errand.port] ?? -Infinity;
    const day = Math.min(
      latest, errand.lastDay - Math.max(acceptMarginDays, minDaysToOffer), traded + stayAwayOnlyIfTradedWithinDays,
    );
    return day < today ? null : day;
  }
  const limit = errand.lastDay - acceptMarginDays;
  // Shortest errand first: the answer is the same in any order, but the sooner enough ports
  // are found, the fewer days are tried for the rest.
  const length = (port: string) => {
    const out = portRoute(world, patron.port, port);
    const back = portRoute(world, port, patron.port);
    return out.ok && back.ok ? out.route.lengthKm + back.route.lengthKm : Infinity;
  };
  const shortest = (ports: string[]) => ports.sort((a, b) => length(a) - length(b));
  if (errand.kind === 'envoy') {
    const serves = (port: string, start: number) => envoyFits(world, state, sail, port, start, limit);
    return lastGoodDay(world, state, [errand.port], 1, serves, limit, latest);
  }
  const { good, units } = errand;
  const aboard = errand.kind === 'houseGoods' ? 'out' : 'home';
  const serves = (port: string, start: number) =>
    bringable(world, state, sail, port, good, [start], limit, units, aboard) >= units;
  const ports = errand.kind === 'houseGoods' ? payingPorts(world, patron, good) : suppliers(world, patron, good);
  const need = errand.kind === 'houseGoods' ? world.patrons.minBuyersInReach : world.patrons.minSuppliersInReach;
  return lastGoodDay(world, state, shortest(ports), need, serves, limit, latest);
}

/** The most units any of the patron's rows like this offer may ask. */
function rowMost(patron: Patron, offer: { kind: 'deliver' | 'houseGoods'; good: string; deadline: DeadlineKind }): number {
  const most = patron.favours.flatMap((row) =>
    row.kind === offer.kind && row.good === offer.good && row.deadline === offer.deadline ? [row.maxUnits ?? Infinity] : []);
  return most.length === 0 ? Infinity : Math.max(...most);
}

const houseSum = (world: World, patron: Patron, good: string, units: number) =>
  Math.round(exact(units * floorPrice(world, patron.port, good)));

/** The rule of one kind, apart from the days left and the last day to accept. */
function kindFault(world: World, state: GameState, patron: Patron, offer: Errand, sail: Sail): string | null {
  const rules = world.patrons;
  const { standing } = state.patrons[patron.id]!;
  switch (offer.kind) {
    case 'deliver': {
      if (sellsGood(world, patron.port, offer.good)) return 'the patron\u2019s own port sells the good';
      if (suppliers(world, patron, offer.good).length < 2) return 'fewer than two ports supply the good';
      if (offer.units < rules.minUnits) return 'too few units are asked for';
      if (offer.units > supplyCap(world, patron, offer.good)) return 'more is asked for than the suppliers hold';
      if (offer.units > rowMost(patron, offer)) return 'more is asked for than the row allows';
      const need = rules.minSuppliersInReach;
      const fair = fairSuppliers(world, state, offer, need, sail);
      if (fair.length < need) return 'too few suppliers can be reached and back in time with room for the supplies';
      if (offer.units > affordable(world, state, fair[need - 1]!, offer.good)) {
        return 'the silver does not reach to it at the dearest of the fair suppliers that must be in reach';
      }
      return null;
    }
    case 'houseGoods': {
      if (standing < bandFrom(world, rules.houseGoodsFromBand)) return 'the captain is not trusted with the house\u2019s goods';
      if (!sellsGood(world, patron.port, offer.good)) return 'the patron\u2019s port does not sell the good';
      if (payingPorts(world, patron, offer.good).length < 2) return 'fewer than two ports pay more for the good';
      const least = Math.max(rules.minUnits, unitsIn(world, state, offer.good, rules.minHoldShare));
      if (offer.units < least) return 'too few units are put aboard';
      if (offer.units > unitsIn(world, state, offer.good, offer.great ? rules.greatHoldShare : rules.maxHoldShare)) {
        return 'more is put aboard than the share of the hold';
      }
      if (offer.units > rowMost(patron, offer)) return 'more is asked for than the row allows';
      if (offer.sum !== houseSum(world, patron, offer.good, offer.units)) return 'the sum is not the price named for each unit';
      if (fairBuyers(world, state, offer, rules.minBuyersInReach, sail).length < rules.minBuyersInReach) {
        return 'too few paying ports can be reached and back in time with room for the supplies';
      }
      return null;
    }
    case 'envoy': {
      if (standing < bandFrom(world, rules.envoyFromBand)) return 'the captain is not known well enough to carry an envoy';
      if (!patron.favours.some((row) => row.kind === 'envoy' && row.to.includes(offer.port))) {
        return 'no envoy of this patron goes to that port';
      }
      if (offer.great) return 'an errand of this kind is never a great favor';
      if (offer.payment !== rules.envoyFee) return 'the fee is not the one set';
      const limit = fitLimit(world, state, offer.lastDay);
      const fits = startsBefore(world, state, limit).some((start) => envoyFits(world, state, sail, offer.port, start, limit));
      return fits ? null : 'the port cannot be reached and left in time with room for the party and the supplies';
    }
    case 'stayAway': {
      if (!patron.favours.some((row) => row.kind === 'stayAway' && row.port === offer.port)) {
        return 'this patron does not ask that of that port';
      }
      if (offer.great) return 'an errand of this kind is never a great favor';
      const traded = state.lastTradeDay[offer.port];
      if (traded === null || traded === undefined || dayNumber(state, world) - traded > rules.stayAwayOnlyIfTradedWithinDays) {
        return 'the captain has not traded there lately';
      }
      return null;
    }
  }
}

/**
 * Why an offer made now would break a rule, or null if it keeps them all. The tests and the
 * simulated careers ask this of offers from outside the generator. A last day to accept, if the
 * offer has one, is looked at only in the patron's port, against the stand the state holds, or
 * one beginning today.
 */
export function offerFault(
  world: World, state: GameState, offer: Errand & { acceptBy?: number },
  sail: Sail = voyages(world, state, findPatron(world, offer.patron)),
): string | null {
  const patron = findPatron(world, offer.patron);
  if (offer.lastDay - dayNumber(state, world) < world.patrons.minDaysToOffer) return 'there are too few days before its last day';
  const fault = kindFault(world, state, patron, offer, sail);
  if (fault !== null) return fault;
  if (offer.acceptBy !== undefined && state.place.kind === 'port' && state.place.port === patron.port) {
    const today = dayNumber(state, world);
    const stands = state.patrons[patron.id]!.offerUntil;
    const until = stands !== null && stands > today ? stands : today + world.patrons.offerStandsDays;
    if (offer.acceptBy !== lastAcceptDay(world, state, sail, patron, offer, until - 1)) {
      return 'the last day to accept it is not the day the rule gives';
    }
  }
  return null;
}

// --- Drawing an offer ---

function findPatron(world: World, id: string): Patron {
  const patron = world.patrons.patrons.find((entry) => entry.id === id);
  if (patron === undefined) throw new RangeError(`There is no patron "${id}"`);
  return patron;
}

const payment = (world: World, patron: Patron, good: string, units: number) =>
  roundDown(units * world.patrons.deliverPremium * marketOf(world, patron.port, good).price);

/** How many units of a good fill this share of the present ship's hold. */
function unitsIn(world: World, state: GameState, good: string, share: number): number {
  return roundDown((share * shipType(world, state.ship).holdSpace) / goodSpace(world, good));
}

/** A row that passes its rule: what it may offer, and for goods how it is made great. */
interface Open {
  errands: Errand[];
  great?: () => Errand | null;
}

/** What one row may offer today, or null if it passes no rule. `share` is the ordinary size of a delivery. */
function openRow(world: World, state: GameState, patron: Patron, row: FavourRow, share: number, sail: Sail): Open | null {
  const rules = world.patrons;
  const days = deadlineFor(world, state, patron, row);
  if (days === null) return null;
  // Fair now, and still to be done if accepted now.
  const limit = Math.min(fitLimit(world, state, days.lastDay), days.lastDay - rules.acceptMarginDays);
  const terms = { patron: patron.id, ...days, deadline: row.deadline, great: false };
  const passes = (errand: Errand) => offerFault(world, state, errand, sail) === null;

  if (row.kind === 'envoy') {
    const starts = startsBefore(world, state, limit);
    const errands = row.to
      .filter((port) => starts.some((start) => envoyFits(world, state, sail, port, start, limit)))
      .map((port): Errand => ({ ...terms, kind: row.kind, port, payment: rules.envoyFee }))
      .filter(passes);
    return errands.length === 0 ? null : { errands };
  }
  if (row.kind === 'stayAway') {
    const errand: Errand = { ...terms, kind: row.kind, port: row.port };
    // Refused here if the last day to accept it has already gone.
    return passes(errand) && lastAcceptDay(world, state, sail, patron, errand, dayNumber(state, world)) !== null
      ? { errands: [errand] }
      : null;
  }

  const { good, kind } = row;
  const most = row.maxUnits ?? Infinity;
  let size: (wanted: number) => number;
  let make: (units: number) => Errand;
  let ordinary: number;
  if (kind === 'deliver') {
    const cap = Math.min(supplyCap(world, patron, good), most);
    size = (wanted) => fairUnits(world, state, sail, patron, good, limit, Math.min(wanted, cap));
    make = (units) => ({ ...terms, kind, good, units, payment: payment(world, patron, good, units) });
    ordinary = unitsIn(world, state, good, share);
  } else {
    size = (wanted) => houseUnits(world, state, sail, patron, good, limit, Math.min(wanted, most));
    make = (units) => ({ ...terms, kind, good, units, sum: houseSum(world, patron, good, units) });
    ordinary = unitsIn(world, state, good, rules.maxHoldShare);
    if (state.patrons[patron.id]!.standing < bandFrom(world, rules.houseGoodsFromBand)) return null;
  }
  const units = size(ordinary);
  const errand = make(units);
  if (!passes(errand)) return null;
  const great = () => {
    const wanted = unitsIn(world, state, good, rules.greatHoldShare);
    // A great size the suppliers cannot fill, or one cut to no more than the ordinary, leaves it ordinary.
    const larger = kind === 'deliver' && wanted > supplyCap(world, patron, good) ? 0 : size(wanted);
    return larger > units ? { ...make(larger), great: true } : null;
  };
  return { errands: [errand], great };
}

/**
 * One of the patron's rows that passes every rule, or null. Draws from the game's random
 * source. Call only in the patron's port.
 */
export function drawOffer(world: World, state: GameState, patron: Patron): Offer | null {
  const rules = world.patrons;
  const share = rules.minHoldShare + nextFraction(state.random) * (rules.maxHoldShare - rules.minHoldShare);
  const sail = voyages(world, state, patron);
  const open = patron.favours.flatMap((row) => openRow(world, state, patron, row, share, sail) ?? []);
  if (open.length === 0) return null;
  const chosen = open[nextInt(state.random, 0, open.length - 1)]!;
  let errand = chosen.errands[chosen.errands.length > 1 ? nextInt(state.random, 0, chosen.errands.length - 1) : 0]!;
  if (
    chosen.great !== undefined && state.patrons[patron.id]!.standing >= bandFrom(world, rules.greatFavourFromBand)
    && nextFraction(state.random) < rules.greatFavourChance
  ) {
    errand = chosen.great() ?? errand;
  }
  const latest = dayNumber(state, world) + rules.offerStandsDays - 1;
  // Fair today, so there is such a day.
  return { ...errand, acceptBy: lastAcceptDay(world, state, sail, patron, errand, latest)! };
}

/** The offer a patron has standing today, if any. One past its last day to accept stands no longer. */
export function standingOffer(world: World, state: GameState, patronId: string): Offer | null {
  const entry = state.patrons[patronId];
  if (entry === undefined || entry.offer === null || entry.offerUntil === null) return null;
  const today = dayNumber(state, world);
  return today < entry.offerUntil && today <= entry.offer.acceptBy ? entry.offer : null;
}

// --- Commands ---

/** The patron of the port the ship lies in. */
function host(world: World, state: GameState): Patron | undefined {
  return state.place.kind === 'port' ? patronAt(world, state.place.port) : undefined;
}

export function audienceRefusal(world: World, state: GameState): string | null {
  if (state.place.kind === 'settlement') return 'A settlement has no ruler to see.';
  if (state.place.kind !== 'port') return 'The ship is at sea: an audience can be had only in port.';
  if (host(world, state) === undefined) return 'No ruler here gives audiences.';
  return null;
}

const holds = (state: GameState, patron: Patron) => state.favours.some((favour) => favour.patron === patron.id);

/** Call only when `audienceRefusal` gives null. Draws an offer when one is due. */
export function askAudience(world: World, state: GameState): SimEvent[] {
  const patron = host(world, state)!;
  const entry = state.patrons[patron.id]!;
  const today = dayNumber(state, world);
  const holding = holds(state, patron);
  const shownAs = patron.shownAs;
  if (entry.debt > 0) return [{ type: 'audience', patron: patron.id, shownAs, offer: null, holding, debt: entry.debt }];
  if (!holding && (entry.offerUntil === null || today >= entry.offerUntil)) {
    entry.offer = drawOffer(world, state, patron);
    entry.offerUntil = today + world.patrons.offerStandsDays;
  }
  const offer = standingOffer(world, state, patron.id);
  return [{ type: 'audience', patron: patron.id, shownAs, offer: offer && { ...offer }, holding }, ...giveTitle(world, state, patron)];
}

export function declineRefusal(world: World, state: GameState): string | null {
  const reason = audienceRefusal(world, state);
  if (reason !== null) return reason;
  const patron = host(world, state)!;
  if (standingOffer(world, state, patron.id) === null) return `${capital(patron.shownAs)} has nothing on offer.`;
  return null;
}

export function acceptRefusal(world: World, state: GameState): string | null {
  const reason = audienceRefusal(world, state);
  if (reason !== null) return reason;
  const patron = host(world, state)!;
  const { debt } = state.patrons[patron.id]!;
  if (debt > 0) return debtRefusal(patron.shownAs, debt);
  if (holds(state, patron)) return `You already hold a favor for ${patron.shownAs}.`;
  const offer = standingOffer(world, state, patron.id);
  if (offer === null) return `${capital(patron.shownAs)} has nothing on offer.`;
  const most = world.patrons.maxFavoursHeld;
  if (state.favours.length >= most) return `You already hold ${most} favors, as many as you may: finish one first.`;
  switch (offer.kind) {
    case 'deliver':
      // The goods need not fit today, only in this ship beside any party aboard.
      if (offer.units * goodSpace(world, offer.good) > shipType(world, state.ship).holdSpace - envoySpace(world, state)) {
        return 'This ship cannot carry so much.';
      }
      return null;
    case 'houseGoods': {
      const wanted = offer.units * goodSpace(world, offer.good);
      return wanted > holdFree(world, state) ? `There is not room in the hold for the goods: they take ${wanted} units.` : null;
    }
    case 'envoy': {
      const wanted = world.patrons.envoyHoldUnits;
      return wanted > holdFree(world, state)
        ? `There is not room in the hold for the envoy\u2019s party: it takes ${wanted} units.`
        : null;
    }
    case 'stayAway':
      return null;
  }
}

/** Call only when `acceptRefusal` gives null. */
export function acceptFavour(world: World, state: GameState): SimEvent[] {
  const patron = host(world, state)!;
  const entry = state.patrons[patron.id]!;
  const id = state.nextFavourId;
  const { acceptBy: _, ...errand } = entry.offer!;
  const given = { id, acceptedDay: dayNumber(state, world) };
  const who = { patron: patron.id, shownAs: patron.shownAs, favour: id };
  const events: SimEvent[] = [{ type: 'favourAccepted', ...who }];
  if (errand.kind === 'envoy') state.favours.push({ ...errand, ...given, party: 'aboard' });
  else if (errand.kind === 'houseGoods') state.favours.push({ ...errand, ...given, calledElsewhere: false });
  else state.favours.push({ ...errand, ...given });
  if (errand.kind === 'envoy') events.push({ type: 'envoyAboard', ...who, port: errand.port });
  if (errand.kind === 'houseGoods') {
    // As if bought here, so they are no use for a delivery to this port.
    const { good, units, sum } = errand;
    addCargo(state, good, patron.port, units);
    events.push({ type: 'goodsAboard', ...who, good, units, sum });
  }
  state.nextFavourId += 1;
  entry.offer = null;
  return events;
}

/** Call only when `declineRefusal` gives null. */
export function declineFavour(world: World, state: GameState): SimEvent[] {
  const patron = host(world, state)!;
  state.patrons[patron.id]!.offer = null;
  return [{ type: 'favourDeclined', patron: patron.id, shownAs: patron.shownAs }];
}

/** When a favour not yet wanted will be, in words that give no true day away. */
function openingWords(change: string): string {
  if (change.startsWith('opens:')) return 'the coast has opened';
  return `the ${change === 'spring-turn' ? 'spring' : 'autumn'} turn of the wind`;
}

const portName = (world: World, id: string) => world.ports.find((entry) => entry.id === id)!.name;

export function completeRefusal(world: World, state: GameState, id: number): string | null {
  const favour = state.favours.find((entry) => entry.id === id);
  if (favour === undefined) return 'You hold no such favor.';
  if (favour.kind === 'stayAway') return 'There is nothing to hand in: it ends by itself on its last day.';
  const patron = findPatron(world, favour.patron);
  if (state.place.kind !== 'port' || state.place.port !== patron.port) {
    return `That favor can be finished only in ${portName(world, patron.port)}.`;
  }
  const today = dayNumber(state, world);
  if (today > favour.lastDay) return 'The last day for that favor has passed.';
  if (favour.firstDay !== null && today < favour.firstDay) {
    const what = favour.kind === 'deliver' ? 'these goods' : 'this';
    return `It is too soon: ${patron.shownAs} will not take ${what} before ${openingWords(favour.change)}.`;
  }
  if (favour.kind === 'houseGoods') {
    if (!favour.calledElsewhere) return 'The house expects its goods sold abroad before it is paid.';
    return state.silver < favour.sum ? `There is not enough silver to pay the ${favour.sum} named for the goods.` : null;
  }
  if (favour.kind === 'envoy') {
    return favour.party === 'aboard'
      ? `There is no reply yet: the envoy\u2019s party must first go ashore at ${portName(world, favour.port)}.`
      : null;
  }
  const aboard = state.cargo[favour.good] ?? 0;
  const fetched = unitsNotFrom(state, favour.good, patron.port);
  if (fetched < favour.units) {
    if (fetched === aboard) {
      const good = world.goods.find((entry) => entry.id === favour.good)!.name.toLowerCase();
      return `Not enough ${good} is aboard: ${favour.units} wanted, ${aboard} aboard.`;
    }
    const carried = fetched === 1 ? '1 aboard that was' : `${fetched === 0 ? 'none' : fetched} aboard that ${fetched === 0 ? 'was' : 'were'}`;
    return `These must come from another port: ${favour.units} wanted, ${carried} not bought here.`;
  }
  return null;
}

/** Takes a favour off the list and gives it back. */
function remove(state: GameState, id: number): Favour {
  return state.favours.splice(state.favours.findIndex((entry) => entry.id === id), 1)[0]!;
}

/** The standing a favour of this kind brings. */
function standingFor(world: World, favour: Favour): number {
  const rules = world.patrons;
  const base = {
    deliver: rules.deliverStanding, houseGoods: rules.houseGoodsStanding, envoy: rules.envoyStanding,
    stayAway: rules.stayAwayStanding,
  }[favour.kind];
  return base * (favour.great ? rules.greatStandingFactor : 1);
}

/** Counts a favour as done, and gives the standing it brings. */
function countDone(world: World, state: GameState, favour: Favour): SimEvent[] {
  const entry = state.patrons[favour.patron]!;
  entry.favoursDone += 1;
  if (favour.great) entry.greatFavoursDone += 1;
  return applyFavourStanding(world, state, favour.patron, standingFor(world, favour));
}

/** Call only when `completeRefusal` gives null. */
export function completeFavour(world: World, state: GameState, id: number): SimEvent[] {
  const favour = remove(state, id);
  const patron = findPatron(world, favour.patron);
  const who = { patron: patron.id, shownAs: patron.shownAs, favour: id };
  const standing = standingFor(world, favour);
  let event: SimEvent;
  switch (favour.kind) {
    case 'deliver':
      takeCargo(world, state, favour.good, favour.units, { never: patron.port });
      state.silver += favour.payment;
      event = { type: 'favourDone', ...who, payment: favour.payment, standing };
      break;
    case 'houseGoods':
      state.silver -= favour.sum;
      event = { type: 'favourDone', ...who, payment: 0, paid: favour.sum, standing };
      break;
    case 'envoy':
      state.silver += favour.payment;
      event = { type: 'replyDelivered', ...who, payment: favour.payment, standing };
      break;
    case 'stayAway':
      throw new RangeError('A favor to stay away ends by itself');
  }
  return [event, ...countDone(world, state, favour)];
}

/** Counts a favour as failed, with the standing it costs. A house's goods unpaid for become a debt. */
function fail(world: World, state: GameState, favour: Favour, events: SimEvent[]): void {
  const patron = findPatron(world, favour.patron);
  const entry = state.patrons[patron.id]!;
  const standing = favour.kind === 'houseGoods' ? world.patrons.houseGoodsFailStanding : world.patrons.failStanding;
  const who = { patron: patron.id, shownAs: patron.shownAs, favour: favour.id, standing };
  entry.favoursFailed += 1;
  if (favour.kind === 'envoy') events.push({ type: 'envoyFailed', ...who, partyAboard: favour.party === 'aboard' });
  else if (favour.kind === 'stayAway') events.push({ type: 'stayAwayBroken', ...who, port: favour.port });
  else events.push({ type: 'favourFailed', ...who });
  events.push(...applyFavourStanding(world, state, patron.id, -standing));
  if (favour.kind === 'houseGoods') {
    entry.debt += favour.sum;
    entry.offer = null;
    events.push({ type: 'debtBegun', patron: patron.id, shownAs: patron.shownAs, silver: favour.sum });
  }
}

/** The end of a day: every favour whose last day has gone by is over. One to stay away is then done; the rest fail. */
export function favoursDayEnd(world: World, state: GameState, events: SimEvent[]): void {
  const today = dayNumber(state, world);
  for (const { id } of state.favours.filter((favour) => favour.lastDay < today)) {
    const favour = remove(state, id);
    if (favour.kind !== 'stayAway') {
      fail(world, state, favour, events);
      continue;
    }
    const { shownAs } = findPatron(world, favour.patron);
    const kept = { patron: favour.patron, shownAs, favour: id, port: favour.port, standing: standingFor(world, favour) };
    events.push({ type: 'stayAwayKept', ...kept }, ...countDone(world, state, favour));
  }
}

/** The held favours that buying or selling in the present port would fail. */
export function favoursBrokenByTradeHere(world: World, state: GameState): Favour[] {
  if (state.place.kind !== 'port') return [];
  const { port } = state.place;
  return state.favours.filter((favour) => favour.kind === 'stayAway' && favour.port === port);
}

/** Call after something has been bought or sold. */
export function breakByTrade(world: World, state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  for (const { id } of favoursBrokenByTradeHere(world, state)) fail(world, state, remove(state, id), events);
  return events;
}

/**
 * Call on reaching a port: an envoy bound there goes ashore, and the reply is aboard; and a
 * house's goods have been abroad if the port is not the house's.
 */
export function favourArrival(world: World, state: GameState, events: SimEvent[]): void {
  if (state.place.kind !== 'port') return;
  const { port } = state.place;
  for (const favour of state.favours) {
    if (favour.kind === 'houseGoods' && findPatron(world, favour.patron).port !== port) favour.calledElsewhere = true;
    if (favour.kind !== 'envoy' || favour.party !== 'aboard' || favour.port !== port) continue;
    favour.party = 'ashore';
    const { shownAs } = findPatron(world, favour.patron);
    events.push({ type: 'envoyAshore', patron: favour.patron, shownAs, favour: favour.id, port });
  }
}

export function payDebtRefusal(world: World, state: GameState, patronId: string): string | null {
  const patron = world.patrons.patrons.find((entry) => entry.id === patronId);
  if (patron === undefined) return `There is no patron called "${patronId}".`;
  if (state.place.kind !== 'port' || state.place.port !== patron.port) {
    return `What is owed to ${patron.shownAs} can be paid only in ${portName(world, patron.port)}.`;
  }
  const { debt } = state.patrons[patron.id]!;
  if (debt === 0) return `You owe ${patron.shownAs} nothing.`;
  if (debt > state.silver) return `There is not enough silver to pay the ${debt} you owe.`;
  return null;
}

/** Call only when `payDebtRefusal` gives null. */
export function payDebt(world: World, state: GameState, patronId: string): SimEvent[] {
  const patron = findPatron(world, patronId);
  const entry = state.patrons[patronId]!;
  const silver = entry.debt;
  state.silver -= silver;
  entry.debt = 0;
  return [{ type: 'debtPaid', patron: patronId, shownAs: patron.shownAs, silver }];
}

// --- The way still to go ---

/** What has to be done before the favour can be finished, apart from the sailing. */
export type StillToDo =
  /** A house\u2019s goods are not taken back until the ship has called at another port. */
  | { kind: 'callElsewhere' }
  /** Not enough of the goods that count are aboard. */
  | { kind: 'goods'; aboard: number; wanted: number }
  /** The ship is where it is finished, and it is not yet taken. */
  | { kind: 'tooSoon' }
  /** The ship is in the house\u2019s port without the silver of the sum. */
  | { kind: 'silver'; wanted: number };

export interface FavourVoyage {
  /** The ports still to be reached, in order; the favour is finished at the last. */
  ports: string[];
  /** The ship lies in the port where it is finished, with nowhere to go first. */
  here: boolean;
  before: StillToDo | null;
  /**
   * Whole days from today until the ship can be at the last of them, by the usual winds. For
   * a house\u2019s goods too late to be sold abroad, the days by the nearest other port.
   */
  days: number;
  /** How many of those days are spent waiting for a closed coast to open. */
  waiting: number;
  /**
   * Against what may be known of the last day: the ship is there by the earliest it may be,
   * with days in hand or with fewer than `voyageTightDays`; only by the latest; or not even by
   * then.
   */
  fit: 'inTime' | 'tight' | 'maybe' | 'late';
  /** The earliest the last day may be, less the day of arrival; null if that is past it. */
  spare: number | null;
}

function stillToDo(world: World, state: GameState, favour: Favour, home: string, here: boolean): StillToDo | null {
  if (favour.kind === 'houseGoods' && !favour.calledElsewhere) return { kind: 'callElsewhere' };
  if (favour.kind === 'deliver') {
    const aboard = unitsNotFrom(state, favour.good, home);
    if (aboard < favour.units) return { kind: 'goods', aboard, wanted: favour.units };
  }
  if (!here) return null;
  // Whether the change the first day hangs on has come is no secret.
  if (favour.firstDay !== null && dayNumber(state, world) < favour.firstDay) return { kind: 'tooSoon' };
  if (favour.kind === 'houseGoods' && state.silver < favour.sum) return { kind: 'silver', wanted: favour.sum };
  return null;
}

/** When the last of these ports is reached and how long was waited; null with no way by sea. */
function sailBy(world: World, state: GameState, ports: readonly string[]): { time: number; waited: number } | null {
  const { spans, shut, open } = coastsShut(world, state);
  const now = state.step / world.config.stepsPerDay;
  let time = now;
  let waited = 0;
  let from = state.place.kind === 'port' ? state.place.port : null;
  /** Whether the leg at hand is the one the ship sails next, from where it lies. */
  let next = true;
  for (const port of ports) {
    if (from === port) continue;
    if (next) {
      next = false;
      // A course already set for the port is sailed out, whatever has closed since: in port
      // from the moment it is set, as the chart counts it.
      if (state.course?.destinationPort === port) {
        time += courseDaysLeft(world, state)!;
        from = port;
        continue;
      }
      // A ship at sea cannot wait: where the chart would offer the course now, its figure.
      const offered = from === null ? estimateVoyage(world, state, { kind: 'port', port }) : null;
      if (offered?.ok) {
        time += offered.days;
        from = port;
        continue;
      }
    }
    const start = from ?? shipPosition(world, state);
    const near = from === null ? [port] : [from, port];
    /** The chart\u2019s own way for a course set at this time, and when it would come in. */
    const arrival = (leaving: number) => {
      const closed = [...spans.keys()].filter((zone) => shut(zone, leaving) !== undefined);
      const way = wayRound(world, start, port, closed);
      return way.ok ? leaving + usualVoyageDays(world, state.ship, state.seed, way.route, leaving) : null;
    };
    let leaving = open(near, time);
    let there = arrival(leaving);
    if (there === null) return null;
    // Nor is a voyage counted on that would come in after the coast may have closed.
    const opening = open([port], there);
    if (opening !== there) {
      leaving = open(near, opening);
      there = arrival(leaving);
      if (there === null) return null;
    }
    waited += leaving - time;
    time = there;
    from = port;
  }
  return { time, waited };
}

/**
 * The voyage a held favour still asks, from where the ship lies and with the ship as it is:
 * to the patron\u2019s port, by way of the named port while an envoy is still aboard. Each leg
 * takes the way the chart would give it on the day it starts. No course can be set from or
 * into a closed coast, so such a coast is waited for, reckoned as `closedSpans` gives it; but
 * the first leg of a course already set, or from a ship at sea that may set it now, is the
 * chart\u2019s own.
 * Null for a favour to stay away, which asks no voyage, and when there is no way by sea.
 */
export function favourVoyage(world: World, state: GameState, favour: Favour): FavourVoyage | null {
  if (favour.kind === 'stayAway') return null;
  const home = findPatron(world, favour.patron).port;
  const ports = favour.kind === 'envoy' && favour.party === 'aboard' ? [favour.port, home] : [home];
  const today = dayNumber(state, world);
  let voyage = sailBy(world, state, ports);
  if (voyage === null) return null;
  const here = state.place.kind === 'port' && state.place.port === home && ports.length === 1;
  const before = stillToDo(world, state, favour, home, here);
  const { earliest, latest } = favourDeadline(world, state, favour).last;
  // The day of arrival by the figure shown, so that nothing is said to fit which by it would not.
  const arrivalOn = (time: number) => today + shownVoyageDays(time - state.step / world.config.stepsPerDay);
  if (before?.kind === 'callElsewhere') {
    // Too late if not even the quickest way by some other port is home by the latest last day.
    let quickest: typeof voyage | null = null;
    for (const { id } of world.ports) {
      if (id === home || (state.place.kind === 'port' && state.place.port === id)) continue;
      const by = sailBy(world, state, [id, home]);
      if (by !== null && (quickest === null || by.time < quickest.time)) quickest = by;
      if (quickest !== null && arrivalOn(quickest.time) <= latest) break;
    }
    if (quickest !== null && arrivalOn(quickest.time) > latest) voyage = quickest;
  }
  const arrival = arrivalOn(voyage.time);
  const days = arrival - today;
  const spare = arrival <= earliest ? earliest - arrival : null;
  const fit = spare !== null
    ? (days > 0 && spare < world.patrons.voyageTightDays ? 'tight' : 'inTime')
    : arrival <= latest ? 'maybe' : 'late';
  return { ports, here, before, days, waiting: Math.floor(voyage.waited), fit, spare };
}

/**
 * Whether a delivery held can still be handed over by its last day: from where the ship lies,
 * by way of a port that sells the good unless enough of it is aboard already. Silver and room
 * in the hold are not asked about. It is the true last day that is looked at.
 */
export function canStillDeliver(world: World, state: GameState, favour: Extract<Favour, { kind: 'deliver' }>): boolean {
  const home = findPatron(world, favour.patron).port;
  const inTime = (ports: string[]) => {
    const way = sailBy(world, state, ports);
    const now = state.step / world.config.stepsPerDay;
    return way !== null && dayNumber(state, world) + shownVoyageDays(way.time - now) <= favour.lastDay;
  };
  if (unitsNotFrom(state, favour.good, home) >= favour.units) return inTime([home]);
  return world.ports.some(({ id }) => id !== home && sellsGood(world, id, favour.good) && inTime([id, home]));
}

// --- The data ---

export interface FavourRowProblem {
  /** Places in the lists, from 0. */
  patron: number;
  favour: number;
  field: string;
  message: string;
}

/** Rows that name what is not there, or that could never be offered. */
export function favourRowProblems(world: World): FavourRowProblem[] {
  const problems: FavourRowProblem[] = [];
  // First arrivals may follow a turn or the opening of a coast, not a closing.
  const openings = changeIds(world).filter((id) => !id.startsWith('closes:'));
  world.patrons.patrons.forEach((patron, patronIndex) => {
    patron.favours.forEach((row, favour) => {
      const fault = (field: string, message: string) => problems.push({ patron: patronIndex, favour, field, message });
      /** Another port that is there. */
      const port = (field: string, id: string) => {
        if (!world.ports.some((entry) => entry.id === id)) fault(field, `unknown port id "${id}"`);
        else if (id === patron.port) fault(field, 'must not be the patron\u2019s own port');
      };
      if (row.deadline === 'firstArrivals') {
        if (row.follows === undefined) fault('follows', 'first arrivals must name the wind change they follow');
        else if (!openings.includes(row.follows)) fault('follows', `unknown wind change id "${row.follows}"`);
      } else if (row.follows !== undefined) fault('follows', 'only first arrivals follow a wind change');
      if (row.deadline === 'beforeClose' && zonesOfPort(world, patron.port).length === 0) {
        fault('deadline', `port "${patron.port}" is not on a coast that closes`);
      }
      if (row.kind === 'envoy') row.to.forEach((id, index) => port(`to[${index}]`, id));
      else if (row.kind === 'stayAway') port('port', row.port);
      else if (!world.goods.some((good) => good.id === row.good)) fault('good', `unknown good id "${row.good}"`);
      else if (row.kind === 'deliver' && sellsGood(world, patron.port, row.good)) {
        fault('good', `port "${patron.port}" sells "${row.good}" itself`);
      } else if (row.kind === 'houseGoods' && !sellsGood(world, patron.port, row.good)) {
        fault('good', `port "${patron.port}" does not sell "${row.good}"`);
      } else if (row.kind === 'deliver' && suppliers(world, patron, row.good).length < 2) {
        fault('good', `fewer than two ports supply "${row.good}" for port "${patron.port}"`);
      } else if (row.kind === 'houseGoods' && payingPorts(world, patron, row.good).length < 2) {
        fault('good', `fewer than two ports pay more for "${row.good}" of port "${patron.port}" than the house asks`);
      }
    });
  });
  return problems;
}
