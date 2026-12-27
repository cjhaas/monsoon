// What a captain earns a day by going back and forth between two ports.
//
// No rule is made here. Prices are the game's `buyCost` and `sellIncome`, goods change hands
// by its `buy` and `sell` commands, the markets recover by `marketDayEnd` each day, the way
// and the days are those of the usual winds round the closed coasts, and wages, port charges,
// food and water cost what the game charges for them. The captain has silver enough to fill
// the hold, sails with the crew the ship needs and takes no hull damage.
//
// In each port he sells all he carries, loads whatever gains most at the other port for the
// room it takes, and leaves on the day that brings him in soonest, of those on which food and
// water take no more than a set share of the hold. Each share in the data is tried, starting
// from either end, and the best run is the pair's figure.
//
// `firstTrip` is the same captain with only so much silver: one round trip from the port he
// starts in, buying no more than he can pay for once that voyage's wages, food and water are
// set aside. He loads by what gains most for its room, or for its price, whichever does better.

import {
  buyCost, crewCost, dispatch, marketDayEnd, marketOf, newGame, purchaseCost, sellIncome, shipType,
  stockOf, supplySpace, usualVoyageDays, usuallyClosed, wayRound, zonesOfPort,
  type Command, type GameState, type ShipState, type World,
} from '../../src/sim/index.ts';
import type { TradeAims } from './aims.ts';

/** Far more than any hold of goods costs. */
const AMPLE = 1_000_000_000;
const YEAR = 365;

export interface PairResult {
  ship: string;
  a: string;
  b: string;
  /** The coast of each, `a` first. */
  coasts: [string, string];
  silverPerDay: number;
  roundTrips: number;
  /** Middle days at sea of the voyages made, from `a` and from `b`; null if none could be made. */
  daysOut: number | null;
  daysBack: number | null;
  /** The fewest days of any day of the year, from `a` and from `b`. */
  fewestOut: number;
  fewestBack: number;
  /** Middle days waited in port before a voyage. */
  waited: number;
  /** Units by good, both ways together. */
  carried: Record<string, number>;
  /** The share of the hold for supplies that did best. */
  supplyShare: number;
  /**
   * Silver a day with each good in turn left out of what the captain may carry, worked out for
   * the best pair of each crossing named in the aims, for each ship.
   */
  without?: Record<string, number>;
}

function ship(world: World, type: string): ShipState {
  const { sturdiness, crewNeeded } = shipType(world, { type });
  return { type, hull: sturdiness, crew: crewNeeded };
}

/** Days from one port to the other leaving on each day of the usual year; Infinity if the coast forbids. */
function voyages(world: World, type: string) {
  const known = new Map<string, number>();
  const vessel = ship(world, type);
  const inside = (port: string, zone: string) => zonesOfPort(world, port).some((entry) => entry.id === zone);
  return (from: string, to: string, day: number): number => {
    const key = `${from} ${to} ${day % YEAR}`;
    let days = known.get(key);
    if (days !== undefined) return days;
    const when = day % YEAR;
    const closed = world.wind.closedZones.map((zone) => zone.id).filter((zone) => usuallyClosed(world, zone, when));
    days = Infinity;
    if (!closed.some((zone) => inside(from, zone))) {
      const way = wayRound(world, from, to, closed);
      if (way.ok) {
        days = Math.ceil(usualVoyageDays(world, vessel, 0, way.route, when));
        // In before the destination's coast shuts.
        const shut = zonesOfPort(world, to).some((zone) => usuallyClosed(world, zone.id, when + (days as number)));
        if (shut) days = Infinity;
      }
    }
    known.set(key, days);
    return days;
  };
}

/** The units of each good to load here for there, one at a time by what gains most for its room. */
function cargoFor(
  world: World, state: GameState, here: string, there: string, room: number, leftOut?: string,
  silver = Infinity, by: 'room' | 'price' = 'room',
): Map<string, number> {
  // What `units` of a good cost here and fetch there, asked once for each.
  const totals = new Map<string, [number, number][]>();
  const total = (good: string, units: number) => {
    const known = totals.get(good) ?? [[0, 0]];
    totals.set(good, known);
    return (known[units] ??= [buyCost(world, state, here, good, units), sellIncome(world, state, there, good, units)]);
  };
  const next = (good: string, units: number) => {
    const [cost, income] = total(good, units);
    const [dearer, more] = total(good, units + 1);
    return more - income - (dearer - cost);
  };
  const offers = world.goods
    .filter((good) => good.id !== leftOut && marketOf(world, here, good.id).sells && stockOf(state, here, good.id) > 1)
    .map((good) => ({ good, units: 0, gain: next(good.id, 0) }));
  const load = new Map<string, number>();
  let free = room;
  let purse = silver;
  const price = (offer: (typeof offers)[number]) => total(offer.good.id, offer.units + 1)[0] - total(offer.good.id, offer.units)[0];
  const worth = (offer: (typeof offers)[number]) => offer.gain / (by === 'room' ? offer.good.holdSpace : price(offer));
  for (;;) {
    let best: (typeof offers)[number] | undefined;
    for (const offer of offers) {
      if (offer.gain <= 0 || offer.good.holdSpace > free || price(offer) > purse) continue;
      if (best === undefined || worth(offer) > worth(best)) best = offer;
    }
    if (best === undefined) return load;
    purse -= price(best);
    best.units += 1;
    free -= best.good.holdSpace;
    load.set(best.good.id, best.units);
    best.gain = best.units + 1 < stockOf(state, here, best.good.id) ? next(best.good.id, best.units) : 0;
  }
}

const middle = (values: number[]) => values.length === 0 ? null : [...values].sort((x, y) => x - y)[Math.floor((values.length - 1) / 2)]!;

interface Run {
  silverPerDay: number;
  roundTrips: number;
  days: [number[], number[]];
  waits: number[];
  carried: Record<string, number>;
  totalDays: number;
  /** Units by good of the first voyage. */
  first: Record<string, number>;
}

/** What a captain with only so much silver has and does. */
interface Purse {
  silver: number;
  by: 'room' | 'price';
}

/** Back and forth between `from` and `to`, beginning in `from`, until the days are spent. */
function backAndForth(
  world: World, aims: TradeAims, type: string, from: string, to: string, supplyShare: number,
  voyage: ReturnType<typeof voyages>, leftOut?: string, purse?: Purse,
): Run {
  const { spareDays, seed } = aims.measure;
  // With a purse, one round trip: the loop below always brings her home.
  const length = purse === undefined ? aims.measure.days : 1;
  const start = purse?.silver ?? AMPLE;
  const { holdSpace, crewNeeded } = shipType(world, { type });
  const { foodPerCrewPerDay, waterPerCrewPerDay } = world.upkeep;
  const made = newGame(world, seed, from);
  if (!made.ok) throw new Error(made.reason);
  const state = made.state;
  state.ship = ship(world, type);
  state.silver = start;
  // Supplies are reckoned apart, by the voyage: the hold here holds cargo only.
  [state.food, state.water] = [0, 0];
  const send = (command: Command) => {
    const sent = dispatch(state, command, world);
    if (!sent.ok) throw new Error(`The measure was refused: ${sent.reason}`);
  };
  // The game's daily recovery, of the two markets that matter here.
  const pairWorld = { ...world, ports: world.ports.filter((port) => port.id === from || port.id === to) };
  const run: Run = { silverPerDay: 0, roundTrips: 0, days: [[], []], waits: [], carried: {}, totalDays: 0, first: {} };
  let today = 0;
  let spent = 0;
  const pass = (days: number) => {
    for (let day = 0; day < days; day += 1) {
      state.step += world.config.stepsPerDay;
      marketDayEnd(pairWorld, state);
    }
    today += days;
  };
  const rations = (days: number) => ({
    food: days * crewNeeded * foodPerCrewPerDay, water: days * crewNeeded * waterPerCrewPerDay,
  });
  const space = (days: number) => {
    const { food, water } = rations(days + spareDays);
    return supplySpace(world, food, water);
  };
  const ends = [from, to] as const;
  let at = 0;
  let legs = 0;
  // Always home again, so that a round is whole and all that was bought has been sold.
  while (today < length || at !== 0) {
    const here = ends[at]!;
    const there = ends[1 - at]!;
    state.place = { kind: 'port', port: here };
    let leave = -1;
    let arrive = Infinity;
    for (let day = today; day < today + 2 * YEAR && day < arrive; day += 1) {
      const sail = voyage(here, there, day);
      if (space(sail) > holdSpace * supplyShare || !Number.isFinite(sail)) continue;
      // Of two days that bring her in together, the later: fewer days at sea.
      if (day + sail <= arrive) [leave, arrive] = [day, day + sail];
    }
    if (leave < 0) return { ...run, silverPerDay: -Infinity };
    const wait = leave - today;
    spent += wait * crewCost(world, crewNeeded, 'port');
    pass(wait);
    const sail = arrive - leave;
    const eaten = rations(sail);
    const upkeep = purchaseCost(world, eaten.food, eaten.water) + sail * crewCost(world, crewNeeded, 'sea');
    const left = purse === undefined ? Infinity : state.silver - spent - upkeep;
    const load = cargoFor(world, state, here, there, holdSpace - space(sail), leftOut, left, purse?.by);
    if (legs === 0) run.first = Object.fromEntries(load);
    for (const [good, quantity] of load) {
      send({ type: 'buy', good, quantity });
      run.carried[good] = (run.carried[good] ?? 0) + quantity;
    }
    spent += upkeep;
    pass(sail);
    run.days[at]!.push(sail);
    run.waits.push(wait);
    at = 1 - at;
    legs += 1;
    state.place = { kind: 'port', port: there };
    for (const good of world.goods) {
      const quantity = state.cargo[good.id] ?? 0;
      if (quantity > 0) send({ type: 'sell', good: good.id, quantity });
    }
  }
  run.roundTrips = legs / 2;
  run.totalDays = today;
  run.silverPerDay = (state.silver - start - spent) / today;
  return run;
}

export function coastOf(aims: TradeAims, port: string): string {
  return aims.coasts.find((coast) => coast.ports.includes(port))!.id;
}

/** The best run between two ports: each share of the hold for supplies, from either end. */
function bestRun(
  world: World, aims: TradeAims, type: string, a: string, b: string, voyage: ReturnType<typeof voyages>, leftOut?: string,
) {
  let best: { run: Run; flipped: boolean; share: number } | undefined;
  for (const share of aims.measure.supplyShares) {
    for (const flipped of [false, true]) {
      const run = backAndForth(world, aims, type, flipped ? b : a, flipped ? a : b, share, voyage, leftOut);
      if (best === undefined || run.silverPerDay > best.run.silverPerDay) best = { run, flipped, share };
    }
  }
  return best!;
}

/** Every pair of ports, for every ship named in the aims, the best first. */
export function measureTrade(world: World, aims: TradeAims): PairResult[] {
  const results: PairResult[] = [];
  const ports = aims.coasts.flatMap((coast) => coast.ports);
  for (const type of aims.measure.ships) {
    const voyage = voyages(world, type);
    const fewest = (from: string, to: string) => {
      let best = Infinity;
      for (let day = 0; day < YEAR; day += 1) best = Math.min(best, voyage(from, to, day));
      return best;
    };
    const own: PairResult[] = [];
    ports.forEach((a, i) => {
      for (const b of ports.slice(i + 1)) {
        const { run, flipped, share } = bestRun(world, aims, type, a, b, voyage);
        own.push({
          ship: type, a, b, coasts: [coastOf(aims, a), coastOf(aims, b)],
          silverPerDay: run.silverPerDay, roundTrips: run.roundTrips,
          daysOut: middle(run.days[flipped ? 1 : 0]), daysBack: middle(run.days[flipped ? 0 : 1]),
          fewestOut: fewest(a, b), fewestBack: fewest(b, a),
          waited: middle(run.waits) ?? 0, carried: run.carried, supplyShare: share,
        });
      }
    });
    own.sort((x, y) => y.silverPerDay - x.silverPerDay);
    for (const crossing of crossings(aims)) {
      const best = own.find((result) => between(result, crossing));
      if (best === undefined) continue;
      best.without = Object.fromEntries(world.goods.map((good) =>
        [good.id, bestRun(world, aims, type, best.a, best.b, voyage, good.id).run.silverPerDay]));
    }
    results.push(...own);
  }
  return results.sort((x, y) => y.silverPerDay - x.silverPerDay);
}

export interface FirstTrip {
  from: string;
  to: string;
  /** Units by good of the voyage out. */
  cargo: Record<string, number>;
  /** After wages, port charges, food and water. */
  silver: number;
  days: number;
  silverPerDay: number;
}

/**
 * For each port, the round trip to another coast that earns a captain starting there with so
 * much silver the most a day, in the ship given; null if no such voyage can be made.
 */
export function firstTrips(world: World, aims: TradeAims, type: string, silver: number) {
  const voyage = voyages(world, type);
  const ports = aims.coasts.flatMap((coast) => coast.ports);
  return ports.map((from) => {
    let best: FirstTrip | null = null;
    for (const to of ports) {
      if (coastOf(aims, to) === coastOf(aims, from)) continue;
      for (const share of aims.measure.supplyShares) {
        for (const by of ['room', 'price'] as const) {
          const run = backAndForth(world, aims, type, from, to, share, voyage, undefined, { silver, by });
          if (!Number.isFinite(run.silverPerDay) || (best !== null && run.silverPerDay <= best.silverPerDay)) continue;
          best = {
            from, to, cargo: run.first, silver: Math.round(run.silverPerDay * run.totalDays),
            days: run.totalDays, silverPerDay: run.silverPerDay,
          };
        }
      }
    }
    return { from, best };
  });
}

export const crossings = (aims: TradeAims) => [aims.longCrossing, ...aims.shorterCrossings];

export const between = (result: PairResult, [one, other]: readonly [string, string]) =>
  (result.coasts[0] === one && result.coasts[1] === other) || (result.coasts[0] === other && result.coasts[1] === one);

/** Every aim the figures break, as a sentence. */
export function aimFaults(world: World, aims: TradeAims, results: readonly PairResult[]): string[] {
  const faults: string[] = [];
  const name = (port: string) => world.ports.find((entry) => entry.id === port)!.name;
  for (const type of aims.measure.ships) {
    const own = results.filter((result) => result.ship === type);
    const top = own[0]!;
    const pair = (result: PairResult) => `${type}: ${name(result.a)} and ${name(result.b)}`;
    const percent = (value: number) => `${Math.round((100 * value) / top.silverPerDay)}% of the best pair`;
    if (!between(top, aims.longCrossing)) {
      faults.push(`${pair(top)} is the best pair of all, and is not between ${aims.longCrossing.join(' and ')}.`);
    }
    for (const crossing of aims.shorterCrossings) {
      const best = own.find((result) => between(result, crossing))!;
      const part = best.silverPerDay / top.silverPerDay;
      const { least, most } = aims.shorterCrossingShare;
      if (part < least || part > most) {
        faults.push(`${pair(best)}, the best between ${crossing.join(' and ')}, earns ${percent(best.silverPerDay)}.`);
      }
    }
    for (const crossing of crossings(aims)) {
      const best = own.find((result) => between(result, crossing));
      for (const [good, left] of Object.entries(best?.without ?? {})) {
        if (left >= aims.leftOutLeast * best!.silverPerDay) continue;
        const share = Math.round((100 * left) / best!.silverPerDay);
        faults.push(`${pair(best!)}, without ${good}, earns ${share}% of what it earns with all goods.`);
      }
    }
    for (const result of own) {
      const oneCoast = result.coasts[0] === result.coasts[1];
      if (oneCoast && result.silverPerDay > aims.oneCoastMost * top.silverPerDay) {
        faults.push(`${pair(result)}, on one coast, earns ${percent(result.silverPerDay)}.`);
      }
      const near = result.fewestOut <= aims.nearDays && result.fewestBack <= aims.nearDays;
      if (near && result.silverPerDay > aims.nearMost * top.silverPerDay) {
        faults.push(`${pair(result)}, ${result.fewestOut} and ${result.fewestBack} days apart, earns ${percent(result.silverPerDay)}.`);
      }
    }
  }
  for (const sale of splitSales(world, aims)) {
    if (sale.one > aims.onePortMost * sale.split) {
      faults.push(`${sale.units} ${sale.good} fetch ${sale.one} in one port and ${sale.split} a third in each of three.`);
    }
  }
  return faults;
}

/** A full hold of the largest ship of one good, sold at resting stocks in one port and in three. */
export function splitSales(world: World, aims: TradeAims) {
  const made = newGame(world, aims.measure.seed);
  if (!made.ok) throw new Error(made.reason);
  const state = made.state;
  const hold = Math.max(...world.ships.map((type) => type.holdSpace));
  return aims.splitSales.map(({ good, ports }) => {
    const units = Math.floor(hold / world.goods.find((entry) => entry.id === good)!.holdSpace);
    const third = Math.floor(units / 3);
    const parts = [third, third, units - 2 * third];
    return {
      good, units, ports,
      one: sellIncome(world, state, ports[0]!, good, units),
      split: ports.reduce((sum, port, i) => sum + sellIncome(world, state, port, good, parts[i]!), 0),
    };
  });
}
