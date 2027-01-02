// The five scripted players. Each is told only what a player could see: the listed
// commands, the captain's own state and ledger, route lengths, today's wind and the
// forecast. None may call comingChanges, which gives the true days of the turns.

import {
  anchorageOf, buyCost, buyPrice, buyRefusal, courseDaysLeft, dayNumber, distanceKm, foodDays, settlementAnchorage, shipPosition, waterDays, estimateVoyage, favourVoyage, favoursByDeadline, holdFree,
  closedWater, marketOf, mouths, nextFraction, nextInt, patronAt, portRoute, purchaseCost, repairQuote, routeTo, sellRefusal, shipQuote,
  seedRandom, sellsGood, shipType, standingOffer, suppliers, suppliesRefusal, supplySpace, tavernRumour, tileCentre, isSea, unitsNotFrom,
  toDayNumber, usualDay, usualVoyageDays, windForecast, fromDayNumber, closedSpans, wayRound, zonesOfPort,
  type Command, type Favour, type GameState, type Position, type PropertyTier, type RandomState, type World,
} from '../../src/sim/index.ts';
import type { CareerRunsSettings } from './settings.ts';

export const PLAYERS = ['ledger-trader', 'season-trader', 'waiter', 'random', 'courtier'] as const;
export type PlayerName = (typeof PLAYERS)[number];

export interface View {
  world: World;
  state: GameState;
  listed: readonly Command[];
}

/** Gives the next command. */
export type Player = (view: View) => Command;

type Buy = { good: string; quantity: number };

interface Plan {
  destination: string;
  days: number;
  /** The days at sea to buy food and water for. */
  supplyDays: number;
  score: number;
  buys: Buy[];
}

const pick = <T>(random: RandomState, list: readonly T[]): T => list[nextInt(random, 0, list.length - 1)] as T;

const courseTo = (port: string): Command => ({ type: 'setCourse', destination: { kind: 'port', port } });

const callAt = (settlement: string): Command => ({ type: 'setCourse', destination: { kind: 'settlement', settlement } });

/** Ports a course is listed to. */
const openPorts = (listed: readonly Command[]) =>
  listed.flatMap((command) =>
    command.type === 'setCourse' && command.destination.kind === 'port' ? [command.destination.port] : [],
  );

const has = (listed: readonly Command[], type: Command['type']) => listed.some((command) => command.type === type);

/** The largest count up to `ceiling` that `allowed` accepts, given that it accepts all below it. */
export function most(allowed: (count: number) => boolean, ceiling: number): number {
  let low = 0;
  let high = ceiling;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (allowed(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The most points of the hull's damage the silver pays for at the price quoted here. */
function affordableRepair(world: World, state: GameState): number {
  const missing = shipType(world, state.ship).sturdiness - state.ship.hull;
  return most((points) => repairQuote(world, state, points).silver <= state.silver, missing);
}

interface Style {
  /** Passes over voyages the wind makes slow and those the coast may close on. */
  readsSeason: boolean;
  /** If given, the only port worth making for from here. */
  boundFor?: (here: string) => string;
  upgrades: boolean;
  court?: Court;
}

/** What a trader who also does favours is asked, beside its trading. */
interface Court {
  /** The share of the days and the days added to them that food and water are bought for. */
  margin: (world: World, state: GameState) => { fraction: number; days: number };
  /** Units of a good held back from sale in this port. */
  keep: (view: View, good: string) => number;
  /** Whether to leave this market alone. */
  banned: (state: GameState, port: string) => boolean;
  /** Business to be done once the cargo is sold; null when there is none. */
  business: (view: View) => Command | null;
  /** What the favours call for, the first to be tried first; with `only`, that one alone. */
  errand: (view: View, only?: string) => Errand[];
  /** Days at sea on the longest leg home, if this voyage carries home the goods of the favour due next; else 0. */
  homeDays: (view: View, destination: string) => number;
  /** Whether a port can be made for and every house she holds something for still reached. */
  inReach: (view: View) => (destination: string) => boolean;
  /** Whether a good must not be bought to trade in this port. */
  unwanted: (view: View, good: string) => boolean;
  /** Goods to be loaded before any trading cargo. */
  mustBuy: (view: View) => Buy[];
  /** A favour given up to make room when no voyage can be provisioned: the sale of its goods. */
  relieve: (view: View) => Command | null;
  /** Where to go when she has lain too long with nothing worth carrying, the first to be tried first. */
  wander: (view: View) => string[];
  /** Silver not to be put into cargo. */
  reserve: (world: World, state: GameState) => number;
  /** The sale of goods no favour holds any longer, of those that were held. */
  lapsed: (view: View) => Command | null;
  /** Whether a favour she has goods for can still be kept by lying here a while, or paying off hands. */
  waiting: (view: View) => boolean;
}

/** One thing a favour calls for: ports to make for, or lying here for its first day. */
type Errand =
  | { key: string; stay: true }
  | {
    key: string;
    ports: string[];
    /** No way there can be fed with the crew asked about. */
    unfed: boolean;
    /** Whether a way there can be fed with the hands of this state. */
    fed: (ship: GameState) => boolean;
  };

/** The same ship with so many hands, those over what she has paid for. */
function withCrew(world: World, state: GameState, crew: number): GameState {
  const hired = Math.max(0, crew - state.ship.crew);
  return { ...state, silver: state.silver - hired * world.upkeep.hireCostPerCrew, ship: { ...state.ship, crew } };
}

/**
 * The most hands, fewer than `below`, for which `allowed` holds; null if it does not hold
 * even with the fewest. Fewer mouths need less food, so it is taken to hold for all below.
 */
function mostHands(world: World, below: number, allowed: (crew: number) => boolean): number | null {
  const { minimumCrew } = world.upkeep;
  if (below <= minimumCrew || !allowed(minimumCrew)) return null;
  return minimumCrew + most((more) => allowed(minimumCrew + more), below - 1 - minimumCrew);
}

/** The most any strength of wind multiplies a ship's speed by. */
const fastestWind = (world: World) => Math.max(...world.sailing.strengthFactors.map(([, factor]) => factor));

/** Kilometres in a straight line from where the ship lies to the anchorage of a port or settlement. */
const awayKm = (world: World, from: Position, to: string) => distanceKm(
  from, world.settlements.some((entry) => entry.id === to) ? settlementAnchorage(world, to) : anchorageOf(world, to),
);

/** The nearest settlement a course is listed to that is nearer than every port one is listed to. */
export function nearerSettlement({ world, state, listed }: View): string | null {
  const here = shipPosition(world, state);
  const ports = Math.min(...openPorts(listed).map((port) => awayKm(world, here, port)), Infinity);
  const near = listed.flatMap((command) =>
    command.type === 'setCourse' && command.destination.kind === 'settlement' ? [command.destination.settlement] : [])
    .map((id) => ({ id, km: awayKm(world, here, id) }))
    .filter((each) => each.km < ports)
    .sort((a, b) => a.km - b.km)[0];
  return near?.id ?? null;
}

/** The days the food and water aboard will last. */
const lasting = (world: World, state: GameState) => Math.min(foodDays(world, state), waterDays(world, state));

/** The cheapest a good has been seen for sale, or nothing seen. */
const seenCheapest = (world: World, state: GameState, good: string) => Math.min(
  ...Object.entries(state.ledger).filter(([port]) => sellsGood(world, port, good)).map(([, entry]) => entry!.prices[good]!.buy),
  Infinity,
);

/** The best a good has been seen to fetch. */
const seenDearest = (state: GameState, good: string) =>
  Math.max(...Object.values(state.ledger).map((entry) => entry!.prices[good]!.sell), 0);

/**
 * What a call at a settlement is expected to gain by what the ledger has seen: what it sells,
 * carried to where it fetches most, and what it buys of the cargo aboard or of goods seen cheap.
 */
function callGain(world: World, state: GameState, id: string, margin: number): number {
  const entry = world.settlements.find((each) => each.id === id)!;
  const held = state.settlements[id]!;
  const sold = seenDearest(state, entry.sells.good) - entry.sells.price;
  let gain = sold > entry.sells.price * margin ? sold * held.stock : 0;
  for (const row of entry.buys) {
    const paid = seenCheapest(world, state, row.good);
    if (row.price > paid * (1 + margin)) {
      gain += (row.price - paid) * Math.min(held.wants[row.good]!, state.cargo[row.good] ?? 0);
    }
  }
  return gain;
}

/** A trader: sells on arrival, sets the ship in order, picks a port, provisions, loads, sails. */
function trader(settings: CareerRunsSettings, style: Style) {
  const rules = settings.trader;
  type Phase = 'sell' | 'mend' | 'plan' | 'supply' | 'load' | 'sail';
  let phase: Phase = 'sell';
  let plan: Plan | null = null;
  let port: string | null = null;
  let slept = 0;
  /** Route lengths learned so far: a port too far to provision for need not be looked into. */
  const lengths = new Map<string, number>();

  const rations = (world: World, state: GameState, days: number) => {
    const margin = style.court?.margin(world, state) ?? { fraction: rules.supplyMarginFraction, days: rules.supplyExtraDays };
    const whole = Math.ceil(days * (1 + margin.fraction) + margin.days);
    const { foodPerCrewPerDay, waterPerCrewPerDay } = world.upkeep;
    // Only a player who does favours carries envoys, whose parties eat and drink as well.
    const fed = style.court === undefined ? state.ship.crew : mouths(world, state);
    return { food: whole * fed * foodPerCrewPerDay, water: whole * fed * waterPerCrewPerDay };
  };
  const shortfall = (world: World, state: GameState, days: number) => {
    const need = rations(world, state, days);
    return { food: Math.max(0, need.food - state.food), water: Math.max(0, need.water - state.water) };
  };
  const reserve = (world: World, state: GameState) =>
    state.ship.crew * (world.upkeep.wagePerCrewPerDay + world.upkeep.portUpkeepPerCrewPerDay) * rules.reserveDays
    + (style.court?.reserve(world, state) ?? 0);

  /** What to load for a port: the goods the ledger says gain most for the room they take. */
  function cargoFor(world: World, state: GameState, destination: string, days: number) {
    const known = state.ledger[destination];
    // Nothing is staked on a port never seen, beyond what the tavern says of it.
    const rumour = tavernRumour(world, state);
    const expected = (good: string) => {
      if (rumour?.port === destination && rumour.good === good) return rumour.sell;
      return known?.prices[good]!.sell ?? 0;
    };
    const here = (state.place as { port: string }).port;
    const need = shortfall(world, state, days);
    let silver = state.silver - reserve(world, state) - purchaseCost(world, need.food, need.water);
    let room =
      holdFree(world, state) -
      Math.ceil(need.food / world.upkeep.foodRationsPerHoldUnit) -
      Math.ceil(need.water / world.upkeep.waterRationsPerHoldUnit);
    const offers = world.goods
      .map((good) => {
        const price = buyPrice(world, state, here, good.id);
        return { good, price, gain: expected(good.id) - price };
      })
      .filter((offer) => sellsGood(world, here, offer.good.id)
        && offer.gain > offer.price * rules.minMarginFraction && !style.court?.banned(state, here)
        && !style.court?.unwanted({ world, state, listed: [] }, offer.good.id))
      .sort((a, b) => b.gain / b.good.holdSpace - a.gain / a.good.holdSpace);
    const buys: Buy[] = [];
    let profit = 0;
    for (const { good, gain } of offers) {
      const ceiling = Math.min(rules.unitsPerGood, Math.floor(room / good.holdSpace), state.markets[here]![good.id]! - 1);
      // Each unit dearer than the one before: stop where the last no longer gains enough.
      const limit = expected(good.id) / (1 + rules.minMarginFraction);
      const worthIt = (n: number) => {
        const total = buyCost(world, state, here, good.id, n);
        return total <= silver && total - (n > 1 ? buyCost(world, state, here, good.id, n - 1) : 0) <= limit;
      };
      const quantity = most(worthIt, Math.max(0, ceiling));
      if (quantity === 0) continue;
      const cost = buyCost(world, state, here, good.id, quantity);
      silver -= cost;
      room -= quantity * good.holdSpace;
      buys.push({ good: good.id, quantity });
      // Half the gain is allowed for prices moving against a large lot.
      profit += (gain * quantity) / 2;
    }
    return { buys, profit: profit + (known === undefined ? rules.unknownPortValue : 0) };
  }

  /** Whether the food and water for the voyage can be paid for and stowed. */
  function provisioned(world: World, state: GameState, days: number): boolean {
    const need = shortfall(world, state, days);
    if (purchaseCost(world, need.food, need.water) > state.silver) return false;
    const room =
      Math.ceil(need.food / world.upkeep.foodRationsPerHoldUnit) +
      Math.ceil(need.water / world.upkeep.waterRationsPerHoldUnit);
    return room <= holdFree(world, state);
  }

  /** Whether a season reader would start on this voyage today. */
  function suits(world: World, state: GameState, destination: string, days: number, km: number): boolean {
    const type = shipType(world, state.ship);
    // The wind is judged by itself: a short crew slows the ship in any weather.
    const { crewSlowestFactor } = world.sailing;
    const manned = crewSlowestFactor + (1 - crewSlowestFactor) * Math.min(1, state.ship.crew / type.crewNeeded);
    const slow = days * manned > (km / type.baseSpeed) * settings.seasonTrader.slowestAccepted;
    if (slow && days > settings.seasonTrader.shortVoyageDays) return false;
    // Nor to a closed coast that may be shut before the ship is in.
    const anchorage = anchorageOf(world, destination);
    const arrival = dayNumber(state, world) + days * (1 + settings.seasonTrader.closingMarginFraction);
    const forecast = windForecast(world, state);
    return world.wind.closedZones.every((zone) => {
      if (!closedWater(world, zone, anchorage)) return true;
      const closes = forecast.find((entry) => entry.id === `closes:${zone.id}`);
      return closes === undefined || arrival < closes.earliest;
    });
  }

  /** The best voyage to start; `only` asks for that port alone, whatever it may lose. */
  function choose(
    world: World, state: GameState, listed: readonly Command[], only?: string, readsSeason = style.readsSeason,
  ): Plan | null {
    let best: Plan | null = null;
    const bound = only ?? style.boundFor?.((state.place as { port: string }).port);
    const reachable = only === undefined ? style.court?.inReach({ world, state, listed }) : undefined;
    for (const destination of openPorts(listed)) {
      if (bound !== undefined && destination !== bound) continue;
      const route = `${(state.place as { port: string }).port} ${destination}`;
      const known = lengths.get(route);
      // Even a fair wind would not bring her in soon enough to be fed.
      if (known !== undefined && !provisioned(world, state, known / (shipType(world, state.ship).baseSpeed * fastestWind(world)))) continue;
      const estimate = estimateVoyage(world, state, { kind: 'port', port: destination });
      if (estimate.ok) lengths.set(route, estimate.route.lengthKm);
      if (!estimate.ok) continue;
      const { days } = estimate;
      if (readsSeason && !suits(world, state, destination, days, estimate.route.lengthKm)) continue;
      if (!provisioned(world, state, days)) continue;
      // Asked only of ports otherwise open to her, being slow to work out.
      if (reachable !== undefined && !reachable(destination)) continue;
      // Food and water for the way home come before trading cargo on the voyage that goes there.
      const homeDays = Math.max(days, style.court?.homeDays({ world, state, listed }, destination) ?? 0);
      const { buys, profit } = cargoFor(world, state, destination, homeDays);
      const supplyDays = provisioned(world, state, homeDays) ? homeDays : days;
      const { wagePerCrewPerDay, portUpkeepPerCrewPerDay } = world.upkeep;
      const need = shortfall(world, state, days);
      const cost = days * state.ship.crew * wagePerCrewPerDay + purchaseCost(world, need.food, need.water);
      // A day in port is added at each end of the voyage.
      const score = (profit - cost - state.ship.crew * portUpkeepPerCrewPerDay) / (days + 1);
      if (best === null || score > best.score) best = { destination, days, supplyDays, score, buys };
    }
    // A voyage that loses more each day than lying here with a harbour watch is not worth starting.
    const { minimumCrew, wagePerCrewPerDay, portUpkeepPerCrewPerDay } = world.upkeep;
    if (only === undefined && best !== null && best.score < -minimumCrew * (wagePerCrewPerDay + portUpkeepPerCrewPerDay)) return null;
    return best;
  }

  /** Whether there is any port she could be fed to. */
  const canSail = (world: World, state: GameState, listed: readonly Command[]) => openPorts(listed).some((destination) => {
    const estimate = estimateVoyage(world, state, { kind: 'port', port: destination });
    return estimate.ok && provisioned(world, state, estimate.days);
  });

  /** The port she is bound for by way of a settlement. */
  let beyond: string | null = null;
  /** Whether food and water have been seen to at the present settlement. */
  let victualled = false;

  /** A settlement lying little out of the way to `destination`, where the call should pay. */
  function onTheWay(world: World, state: GameState, listed: readonly Command[], destination: string): string | null {
    const here = shipPosition(world, state);
    const there = anchorageOf(world, destination);
    const straight = distanceKm(here, there);
    const found = world.settlements.find((entry) => listed.some((command) => command.type === 'setCourse'
      && command.destination.kind === 'settlement' && command.destination.settlement === entry.id)
      && distanceKm(here, settlementAnchorage(world, entry.id)) + distanceKm(settlementAnchorage(world, entry.id), there)
        <= straight * (1 + rules.callDetour)
      && callGain(world, state, entry.id, rules.minMarginFraction) > 0);
    return found?.id ?? null;
  }

  /** At a settlement: sells and buys what gains, takes on what the way ahead lacks, and goes on. */
  function atSettlement({ world, state, listed }: View, id: string): Command {
    const entry = world.settlements.find((each) => each.id === id)!;
    for (const row of entry.buys) {
      const spare = (state.cargo[row.good] ?? 0) - (style.court?.keep({ world, state, listed }, row.good) ?? 0);
      const quantity = Math.min(spare, state.settlements[id]!.wants[row.good]!);
      if (quantity > 0 && has(listed, 'sell') && row.price > seenCheapest(world, state, row.good) * (1 + rules.minMarginFraction)) {
        return { type: 'sell', good: row.good, quantity };
      }
    }
    const { good, price } = entry.sells;
    if (style.court === undefined && has(listed, 'buy')
      && seenDearest(state, good) > price * (1 + rules.minMarginFraction)) {
      const quantity = most(
        (n) => buyRefusal(world, state, good, n) === null && state.silver - n * price >= reserve(world, state),
        state.settlements[id]!.stock,
      );
      if (quantity > 0) return { type: 'buy', good, quantity };
    }
    const here = shipPosition(world, state);
    const open = openPorts(listed);
    const nearest = [...open].sort((a, b) => awayKm(world, here, a) - awayKm(world, here, b))[0];
    const bound = beyond !== null && open.includes(beyond) ? beyond : nearest;
    if (bound === undefined) return has(listed, 'sleep') ? { type: 'sleep' } : { type: 'advanceTime', steps: world.config.stepsPerDay };
    if (!victualled) {
      victualled = true;
      const estimate = estimateVoyage(world, state, { kind: 'port', port: bound });
      if (estimate.ok) {
        let { food, water } = shortfall(world, state, estimate.days);
        while (food + water > 0 && suppliesRefusal(world, state, food, water) !== null) {
          food = Math.floor(food * 0.8);
          water = Math.floor(water * 0.8);
        }
        if (food + water > 0) return { type: 'buySupplies', food, water };
      }
    }
    beyond = null;
    return courseTo(bound);
  }

  const next: Player = (view) => {
    const { world, state, listed } = view;
    if (state.place.kind !== 'settlement') victualled = false;
    if (state.place.kind === 'settlement') {
      phase = 'sell';
      port = null;
      if (state.course !== null) return { type: 'advanceTime', steps: world.config.maxStepsPerCommand };
      return atSettlement(view, state.place.settlement);
    }
    if (state.place.kind === 'sea') {
      phase = 'sell';
      port = null;
      // Short of food or water for what is left, she puts in at a settlement nearer than any city.
      const refuge = state.course?.destinationSettlement === undefined
        && (state.course === null || lasting(world, state) < courseDaysLeft(world, state)!)
        && lasting(world, state) < world.sailing.lowStoresDays ? nearerSettlement(view) : null;
      if (refuge !== null) {
        beyond = state.course?.destinationPort ?? null;
        return callAt(refuge);
      }
      if (state.course !== null) return { type: 'advanceTime', steps: world.config.maxStepsPerCommand };
      const anywhere = openPorts(listed)[0];
      return anywhere === undefined ? { type: 'advanceTime', steps: world.config.stepsPerDay } : courseTo(anywhere);
    }
    if (state.course !== null) return { type: 'advanceTime', steps: world.config.maxStepsPerCommand };
    if (state.place.port !== port) {
      port = state.place.port;
      phase = 'sell';
      slept = 0;
    }

    // Shut in by a closed coast: pay off all who can be spared until it opens.
    if (openPorts(listed).length === 0) {
      const business = style.court?.business({ world, state, listed });
      if (business) return business;
      phase = 'sell';
      const spare = state.ship.crew - world.upkeep.minimumCrew;
      return spare > 0 ? { type: 'dismissCrew', count: spare } : { type: 'sleep' };
    }

    if (phase === 'sell') {
      const view = { world, state, listed };
      const spare = (good: string) => (state.cargo[good] ?? 0) - (style.court?.keep(view, good) ?? 0);
      const good = style.court?.banned(state, port!) ? undefined : world.goods.find((entry) => spare(entry.id) > 0);
      if (good !== undefined) return { type: 'sell', good: good.id, quantity: spare(good.id) };
      phase = 'mend';
    }

    if (phase === 'mend') {
      const business = style.court?.business({ world, state, listed });
      if (business) return business;
      if (style.upgrades) {
        const owned = shipType(world, state.ship);
        const better = world.ships.find(
          (ship) =>
            ship.holdSpace > owned.holdSpace &&
            state.silver >= shipQuote(world, state, ship.id).price * rules.upgradeSilverMultiple &&
            listed.some((command) => command.type === 'buyShip' && command.ship === ship.id),
        );
        if (better !== undefined) return { type: 'buyShip', ship: better.id };
      }
      const type = shipType(world, state.ship);
      if (state.ship.hull < type.sturdiness * rules.repairBelowHull && has(listed, 'repair')) {
        return { type: 'repair', points: affordableRepair(world, state) };
      }
      phase = 'plan';
    }

    if (phase === 'plan') {
      // Voyages are weighed with the crew she would sail with. Hands are taken on only with
      // silver to feed them, so a poor captain sails short-handed.
      const { crewNeeded } = shipType(world, state.ship);
      const affordable = Math.min(crewNeeded, Math.floor(state.silver / rules.silverPerHeadHired));
      const wanted = has(listed, 'hireCrew') ? Math.max(0, affordable - state.ship.crew) : 0;
      let manned = wanted === 0 ? state : withCrew(world, state, state.ship.crew + wanted);
      const court = style.court;
      plan = null;
      /** The first of these ports a voyage can be begun to, whatever the season or the gain. */
      const first = (ship: GameState, ports: readonly string[]) => {
        for (const destination of ports) plan ??= choose(world, ship, listed, destination, false);
      };
      /** Each errand in turn with these hands; true if one says to lie here before any can be begun. */
      const run = (ship: GameState, fewer: boolean): boolean => {
        for (const step of court!.errand({ world, state: ship, listed })) {
          if ('stay' in step) return true;
          first(ship, step.ports);
          if (plan !== null) return false;
          if (!fewer || !step.unfed) continue;
          // Too many mouths for the hold: pay off down to the most who can be fed for it.
          const crew = mostHands(world, ship.ship.crew, (count) => step.fed(withCrew(world, state, count)));
          if (crew === null) continue;
          const few = withCrew(world, state, crew);
          const asked = court!.errand({ world, state: few, listed }, step.key)[0];
          if (asked !== undefined && !('stay' in asked)) first(few, asked.ports);
          if (plan !== null) {
            manned = few;
            return false;
          }
        }
        return false;
      };
      if (court !== undefined && run(manned, true)) return { type: 'sleep' };
      plan ??= choose(world, manned, listed);
      // With too many to be fed anywhere, she sails with the most who can be.
      const fed = () => mostHands(world, manned.ship.crew, (count) => canSail(world, withCrew(world, state, count), listed));
      if (plan === null && court !== undefined && !canSail(world, manned, listed)) {
        const crew = fed();
        if (crew !== null) {
          manned = withCrew(world, state, crew);
          run(manned, false);
          plan ??= choose(world, manned, listed);
        }
      }
      if (plan === null && court !== undefined) {
        // Held goods may leave no room for food and water with any crew at all.
        const fewest = withCrew(world, state, Math.min(manned.ship.crew, world.upkeep.minimumCrew));
        const empty = { ...manned, cargo: Object.fromEntries(world.goods.map((good) => [good.id, 0])) };
        if (!canSail(world, fewest, listed) && canSail(world, empty, listed)) {
          if (court.waiting({ world, state, listed })) {
            const spare = state.ship.crew - world.upkeep.minimumCrew;
            return spare > 0 ? { type: 'dismissCrew', count: spare } : { type: 'sleep' };
          }
          const relief = court.relieve({ world, state, listed });
          if (relief !== null) return relief;
        }
        // The least costly way to move on: with the crew she has, and no hands taken on.
        manned = state;
        first(manned, court.wander({ world, state: manned, listed }));
      }
      const view = { world, state: manned, listed };
      const hands = manned.ship.crew - state.ship.crew;
      if (plan !== null && style.court !== undefined) (plan as Plan).buys.unshift(...style.court.mustBuy(view));
      if (plan === null) {
        // Nothing to start: pay off all who can be spared, sit a few days and look again.
        const spare = state.ship.crew - world.upkeep.minimumCrew;
        if (spare > 0 && slept === 0) return { type: 'dismissCrew', count: spare };
        if (++slept >= rules.waitSleepDays) {
          slept = 0;
          phase = 'sell';
        }
        return { type: 'sleep' };
      }
      phase = 'supply';
      if (hands > 0) return { type: 'hireCrew', count: hands };
      if (hands < 0) return { type: 'dismissCrew', count: -hands };
    }

    // No scripted player puts food or water ashore (`putAshore`): each buys only what the voyage lacks.
    if (phase === 'supply') {
      phase = 'load';
      let { food, water } = shortfall(world, state, plan!.supplyDays);
      // Too poor or too full for all of it: take what can be had.
      while (food + water > 0 && suppliesRefusal(world, state, food, water) !== null) {
        food = Math.floor(food * 0.8);
        water = Math.floor(water * 0.8);
      }
      if (food + water > 0) return { type: 'buySupplies', food, water };
    }

    if (phase === 'load') {
      for (let buy = plan!.buys.shift(); buy !== undefined; buy = plan!.buys.shift()) {
        const { good } = buy;
        const quantity = most((n) => buyRefusal(world, state, good, n) === null, buy.quantity);
        if (quantity > 0) return { type: 'buy', good, quantity };
      }
      phase = 'sail';
    }

    const destination = plan!.destination;
    phase = 'plan';
    // The season may have turned while the ship was being made ready.
    if (!openPorts(listed).includes(destination)) return { type: 'sleep' };
    // Traders with no favours to keep and no set crossing call on the way where it pays.
    const call = style.court === undefined && style.boundFor === undefined ? onTheWay(world, state, listed, destination) : null;
    if (call === null) return courseTo(destination);
    beyond = destination;
    return callAt(call);
  };

  return { next, inPort: () => port };
}

const TIER_PRICE_ORDER: PropertyTier[] = ['land', 'compound', 'house'];

/** A way by sea in one leg or more, each leg fed from a hold. */
interface Way {
  /** The port the first leg makes for. */
  hop: string;
  /** All the days it takes, those waiting for a coast to open among them. */
  days: number;
  /** The days at sea of the longest leg. */
  longest: number;
  /** The days waiting for closed coasts. */
  waiting: number;
}

/**
 * A season trader who asks for an audience at every call, does the favours offered and buys
 * property.
 *
 * She keeps the goods of a delivery while it can still be done, and works every favour held,
 * the one due soonest first, whatever the season. A house too far to be fed to is reached by
 * way of other ports. Exported for the tests, with what she is asked.
 */
export function courtierCourt(settings: CareerRunsSettings) {
  const rules = settings.courtier;
  /** Favours whose goods she has sold to make room, with the port where she did. */
  const givenUp = new Map<number, string>();
  /** Those being given up this moment, so as to see what would be left. */
  const dropping = new Set<number>();
  /** Units of each good that favours held when last looked. */
  const keptBefore = new Map<string, number>();
  /** The day she came into the port she lies in, as far as she has been told. */
  let arrived = 0;

  /** What has been reckoned while choosing this command: the state does not change in that time. */
  let reckoned = new WeakMap<GameState, Map<string, unknown>>();
  const once = <T>(state: GameState, key: string, work: () => T): T => {
    let known = reckoned.get(state);
    if (known === undefined) reckoned.set(state, (known = new Map()));
    if (!known.has(key)) known.set(key, work());
    return known.get(key) as T;
  };
  /** Judged with the hands she would take on: paid off in port, they do not make a favour late. */
  const voyageOf = (world: World, state: GameState, favour: Favour) => once(state, `voyage ${favour.id}`, () => {
    const crew = Math.max(state.ship.crew, shipType(world, state.ship).crewNeeded);
    return favourVoyage(world, { ...state, ship: { ...state.ship, crew } }, favour);
  });

  const home = (world: World, favour: Favour) => world.patrons.patrons.find((patron) => patron.id === favour.patron)!.port;
  /** Whether there is still something to do about a favour: not given up, nor too late. */
  const live = (world: World, state: GameState, favour: Favour) => {
    if (favour.kind === 'stayAway' || dropping.has(favour.id)) return false;
    const way = voyageOf(world, state, favour);
    return way !== null && way.fit !== 'late';
  };
  const goodsFavours = (world: World, state: GameState, good: string) =>
    state.favours.flatMap((favour) => (favour.kind === 'deliver' && favour.good === good && live(world, state, favour) ? [favour] : []));

  /** A house's goods are sold and only the sum is wanting: it is kept until it is taken back. */
  const sumsHeld = (state: GameState) => state.favours.reduce(
    (total, favour) => total + (favour.kind === 'houseGoods' && (state.cargo[favour.good] ?? 0) === 0 ? favour.sum : 0), 0,
  );

  const hereOf = (state: GameState) => (state.place as { port: string }).port;
  const space = (world: World, good: string) => world.goods.find((entry) => entry.id === good)!.holdSpace;
  const holdOf = (world: World, state: GameState) => shipType(world, state.ship).holdSpace;
  const partySpace = (world: World, state: GameState) =>
    state.favours.filter((favour) => favour.kind === 'envoy' && favour.party === 'aboard').length * world.patrons.envoyHoldUnits;

  /** Units of a good aboard that the deliveries held will take. */
  const forDelivery = (world: World, state: GameState, good: string) => Math.min(state.cargo[good] ?? 0, goodsFavours(world, state, good)
    .reduce((units, favour) => units + Math.min(favour.units, unitsNotFrom(state, good, home(world, favour))), 0));
  /** Hold units left once all but the goods of deliveries have been sold. */
  const roomKept = (world: World, state: GameState) => holdOf(world, state) - partySpace(world, state)
    - world.goods.reduce((units, good) => units + forDelivery(world, state, good.id) * good.holdSpace, 0);
  /** Hold units there are for supplies now, with everything aboard. */
  const roomNow = (world: World, state: GameState) => holdFree(world, state) + supplySpace(world, state.food, state.water);

  const changeDays = new Map<number, boolean>();
  const nearChange = (world: World, day: number) => {
    let near = changeDays.get(day);
    if (near === undefined) changeDays.set(day, (near = reckonNear(world, day)));
    return near;
  };
  const reckonNear = (world: World, day: number) => {
    const { turns, closedZones } = world.wind;
    const dates = [turns.spring, turns.autumn, ...closedZones.flatMap((zone) => [zone.closes, zone.opens])];
    const { year } = fromDayNumber(day, world.config.startDate);
    return [year - 1, year, year + 1].some((each) =>
      dates.some((date) => Math.abs(usualDay(world, each, date) - day) <= rules.nearChangeDays));
  };
  const margin = (world: World, day: number) => (nearChange(world, day)
    ? { fraction: rules.changeMarginFraction, days: rules.changeExtraDays }
    : { fraction: rules.supplyMarginFraction, days: rules.supplyExtraDays });
  const rationsFor = (world: World, state: GameState, days: number, fed: number, day: number) => {
    const { fraction, days: extra } = margin(world, day);
    const whole = Math.ceil(days * (1 + fraction) + extra);
    const { foodPerCrewPerDay, waterPerCrewPerDay } = world.upkeep;
    return { food: whole * fed * foodPerCrewPerDay, water: whole * fed * waterPerCrewPerDay };
  };

  /**
   * The usual winds are the same every year, so a leg is reckoned once for each few days of the
   * year it may be begun in, and kept for the career.
   */
  const legs = new Map<string, number>();
  const legDays = (
    world: World, state: GameState, from: string, to: string, closed: readonly string[],
    route: Parameters<typeof usualVoyageDays>[3], start: number,
  ) => {
    const day = Math.floor((Math.floor(start) % 365) / rules.windGrainDays) * rules.windGrainDays;
    const key = `${state.ship.type} ${state.ship.hull} ${state.ship.crew} ${from} ${to} ${closed.join(' ')} ${day}`;
    let days = legs.get(key);
    if (days === undefined) legs.set(key, (days = usualVoyageDays(world, state.ship, state.seed, route, day)));
    return days;
  };

  /** The days each coast may be closed, as the player may know them. */
  const spansOf = (world: World, state: GameState) => once(state, 'spans', () =>
    world.wind.closedZones.map((zone) => ({ id: zone.id, spans: closedSpans(world, state, zone.id) })));

  /**
   * The way from one port to another: straight if the hold takes the food and water for it
   * and no coast is to be waited for, and if not the soonest by ports between, each leg fed.
   * A leg from or into a closed coast waits for it to open. `first` is the room for the first
   * leg and `later` for those after; it is reckoned as begun on `start`. Null if there is no
   * such way.
   */
  const way = (
    world: World, state: GameState, from: string, to: string, first: number, later = first, fed = mouths(world, state),
    start = state.step / world.config.stepsPerDay,
  ): Way | null => once(state, `way ${from} ${to} ${first} ${later} ${fed} ${start}`, () => {
    if (from === to) return { hop: to, days: 0, longest: 0, waiting: 0 };
    // Begun after a way there is none of.
    if (!Number.isFinite(start)) return null;
    const leg = (a: string, b: string, start: number, room: number) => {
      const spans = spansOf(world, state);
      const shut = (id: string, at: number) =>
        spans.find((zone) => zone.id === id)!.spans.find((span) => span.from <= Math.floor(at) && Math.floor(at) < span.to);
      const ends = [...zonesOfPort(world, a), ...zonesOfPort(world, b)];
      let at = start;
      for (;;) {
        const span = ends.map((zone) => shut(zone.id, at)).find((each) => each !== undefined);
        if (span === undefined) break;
        at = span.to;
      }
      const closed = spans.filter((zone) => shut(zone.id, at) !== undefined).map((zone) => zone.id);
      const route = wayRound(world, a, b, closed);
      if (!route.ok) return null;
      const fits = (days: number) => {
        const { food, water } = rationsFor(world, state, days, fed, Math.floor(at));
        return supplySpace(world, food, water) <= room;
      };
      // Too far for the hold even with the fairest wind: not worth the reckoning.
      if (!fits(route.route.lengthKm / (shipType(world, state.ship).baseSpeed * fastestWind(world)))) return null;
      const days = legDays(world, state, a, b, closed, route.route, at);
      return Number.isFinite(days) && fits(days) ? { days, waiting: at - start } : null;
    };
    const straight = leg(from, to, start, first);
    if (straight !== null && straight.waiting === 0) return { hop: to, days: straight.days, longest: straight.days, waiting: 0 };
    const reached = new Map<string, Way>([[from, { hop: from, days: 0, longest: 0, waiting: 0 }]]);
    const settled = new Set<string>();
    for (;;) {
      let next: [string, Way] | undefined;
      for (const entry of reached) if (!settled.has(entry[0]) && (next === undefined || entry[1].days < next[1].days)) next = entry;
      if (next === undefined) return null;
      const [port, so] = next;
      if (port === to) return so;
      settled.add(port);
      for (const { id } of world.ports) {
        if (settled.has(id)) continue;
        const on = leg(port, id, start + so.days, port === from ? first : later);
        if (on === null) continue;
        const total = so.days + on.waiting + on.days;
        if (total < (reached.get(id)?.days ?? Infinity)) {
          reached.set(id, {
            hop: port === from ? id : so.hop, days: total, longest: Math.max(so.longest, on.days), waiting: so.waiting + on.waiting,
          });
        }
      }
    }
  });

  /** The ways through these ports in turn, each begun as the one before ends; null if one is wanting. */
  const chain = (world: World, state: GameState, from: string, ports: readonly string[], room: number, start: number) => {
    let at = from;
    let days = 0;
    let longest = 0;
    for (const port of ports) {
      const on = way(world, state, at, port, room, room, mouths(world, state), start + days);
      if (on === null) return null;
      days += on.days;
      longest = Math.max(longest, on.longest);
      at = port;
    }
    return { days, longest };
  };
  /** The ports a favour still asks for, the house last. */
  const asks = (favour: Favour, port: string) => (favour.kind === 'envoy' && favour.party === 'aboard' ? [favour.port, port] : [port]);

  /** Days from here to a port, by ports between if need be; Infinity with no way. */
  const daysTo = (world: World, state: GameState, port: string) =>
    way(world, state, hereOf(state), port, roomNow(world, state), roomKept(world, state))?.days ?? Infinity;

  /** Food and water still to be bought to last so many days at sea. */
  const toBuy = (world: World, state: GameState, days: number) => {
    const need = rationsFor(world, state, days, mouths(world, state), dayNumber(state, world));
    const food = Math.max(0, need.food - state.food);
    const water = Math.max(0, need.water - state.water);
    return { food, water, silver: purchaseCost(world, food, water), space: supplySpace(world, food, water) };
  };

  /** Whether she has what the favour asks and it wants only taking back. `loading` is bought here. */
  const ready = (world: World, state: GameState, favour: Favour, loading: readonly Buy[]) => {
    switch (favour.kind) {
      case 'deliver': {
        const more = loading.find((buy) => buy.good === favour.good)?.quantity ?? 0;
        return unitsNotFrom(state, favour.good, home(world, favour)) + more >= favour.units;
      }
      case 'houseGoods':
        return favour.calledElsewhere && state.silver >= favour.sum;
      case 'envoy':
        return favour.party === 'ashore';
      case 'stayAway':
        return false;
    }
  };

  /** What units of a good cost at the cheapest port that supplies a house with it; Infinity with none. */
  const goodsCost = (world: World, port: string, good: string, units: number) =>
    units * Math.min(...suppliers(world, { port }, good).map((id) => marketOf(world, id, good).price));

  /** What the goods still wanted for deliveries already taken on will cost. */
  const goodsOwed = (world: World, state: GameState) => state.favours.reduce((total, favour) => {
    if (favour.kind !== 'deliver' || !live(world, state, favour)) return total;
    const port = home(world, favour);
    const wanting = favour.units - unitsNotFrom(state, favour.good, port);
    return wanting > 0 ? total + goodsCost(world, port, favour.good, wanting) : total;
  }, 0);

  /** The favours there is still something to do about, the one due soonest first. */
  const openFavours = (world: World, state: GameState, loading: readonly Buy[]) =>
    favoursByDeadline(world, state).flatMap(({ favour, due }) => (live(world, state, favour)
      ? [{ favour, due, way: voyageOf(world, state, favour)!, port: home(world, favour), ready: ready(world, state, favour, loading) }]
      : []));

  /** What has been found to fit a hold, or not: the same for the whole career. */
  const fits = new Map<string, boolean>();

  /** Whether the goods of an offer and of the deliveries held fit a hold with the food and water home. */
  const fitsHold = (world: World, state: GameState, offer: { good: string; units: number; port: string }) => {
    const wanted = [offer, ...state.favours.flatMap((favour) => (favour.kind === 'deliver' && live(world, state, favour)
      ? [{ good: favour.good, units: favour.units, port: home(world, favour) }] : []))];
    const room = holdOf(world, state) - partySpace(world, state)
      - wanted.reduce((units, each) => units + each.units * space(world, each.good), 0);
    if (room < 0) return false;
    // Asked of the ship sound and fully manned, as she would set out.
    const { crewNeeded, sturdiness } = shipType(world, state.ship);
    const manned = { ...state, ship: { ...state.ship, crew: crewNeeded, hull: sturdiness } };
    const fed = crewNeeded + mouths(world, state) - state.ship.crew;
    return wanted.every((each) => {
      const key = `${state.ship.type} ${each.good} ${each.port} ${room} ${fed}`;
      let known = fits.get(key);
      if (known === undefined) {
        const from = suppliers(world, { port: each.port }, each.good);
        fits.set(key, (known = rules.seasonDays.some((start) =>
          from.some((supplier) => way(world, manned, supplier, each.port, room, room, fed, start) !== null))));
      }
      return known;
    });
  };

  /** The favours she has something aboard for, or is about to. */
  const holding = (world: World, state: GameState, loading: readonly Buy[]) =>
    openFavours(world, state, loading).filter(({ favour, ready: done, port }) => done || favour.kind === 'envoy'
      || (favour.kind === 'deliver'
        && (unitsNotFrom(state, favour.good, port) > 0 || loading.some((buy) => buy.good === favour.good))));

  /** Days left to the end of the career. */
  const daysLeft = (world: World, state: GameState) =>
    toDayNumber(settings.endDate, world.config.startDate) - dayNumber(state, world);
  /** What a house is owed: a debt, and the sum of goods of its own that are sold. */
  const owedTo = (state: GameState, patron: string) => {
    const sum = state.favours.find((favour) => favour.patron === patron && favour.kind === 'houseGoods' && favour.calledElsewhere);
    return state.patrons[patron]!.debt + (sum?.kind === 'houseGoods' ? sum.sum : 0);
  };

  /**
   * Whether a port can be made for and every house she holds something for still reached, with
   * `before` only those favours due sooner than it.
   */
  const inReachOf = (view: View, before?: number) => {
    const { world, state } = view;
    const here = hereOf(state);
    const today = dayNumber(state, world);
    const now = state.step / world.config.stepsPerDay;
    const room = roomKept(world, state);
    const open = holding(world, state, court.mustBuy(view));
    const last = open.findIndex(({ favour }) => favour.id === before);
    /** The days from a port through those asked, waiting if she cannot be fed to them at once. */
    const through = (ports: readonly string[]) => (start: string, when: number) => {
      for (const wait of [0, ...rules.seasonDays]) {
        const on = chain(world, state, start, ports, room, when + wait);
        if (on !== null) return wait + on.days;
      }
      return null;
    };
    const held = (last < 0 ? open : open.slice(0, last)).map(({ favour, due, port, ready: done }) => {
      const days = daysTo(world, state, port);
      const tight = world.patrons.voyageTightDays;
      // The day she must be in by: the first day or the last with time to spare if that can
      // still be made, and if not the last day itself.
      let by = [
        due.first === null ? -Infinity : due.first.earliest - today - tight, due.last.earliest - today - tight,
        due.last.earliest - today, due.last.latest - today,
      ].find((spare) => days <= spare);
      // Only just past the last day by this reckoning, which takes a closed coast at its
      // worst, she still goes nowhere that would bring her in later than the way there now.
      if (by === undefined && days - (due.last.latest - today) <= tight) by = days;
      // In the house\u2019s port before the first day, nothing may make her late for it.
      if (port === here && due.first !== null && today < due.first.latest) by = due.first.earliest - today - tight;
      const from = through(asks(favour, port));
      // Those she could not be fed to from here are no reason to lie here.
      return { from, by: done ? by : undefined, fed: from(here, now) !== null };
    });
    // Near the end, a house she can pay must not be left out of reach.
    const left = daysLeft(world, state);
    if (left <= 365) {
      for (const patron of world.patrons.patrons) {
        const owed = owedTo(state, patron.id);
        if (owed === 0 || owed > state.silver || !(daysTo(world, state, patron.port) <= left)) continue;
        held.push({ from: through([patron.port]), by: left, fed: true });
      }
    }
    return (destination: string) => held.every(({ from, by, fed }) => {
      if (!fed) return true;
      const there = daysTo(world, state, destination);
      const on = from(destination, now + there);
      if (on === null) return false;
      // Those already past counting on are no reason to lie here.
      return by === undefined || there + on <= by;
    });
  };

  const court: Court = {
    margin: (world, state) => margin(world, dayNumber(state, world)),
    keep: ({ world, state }, good) => {
      const here = hereOf(state);
      let units = forDelivery(world, state, good);
      // A house's goods are of no use sold back in the house's own port.
      for (const favour of state.favours) {
        if (favour.kind === 'houseGoods' && favour.good === good && !favour.calledElsewhere && home(world, favour) === here
          && live(world, state, favour)) {
          units += favour.units;
        }
      }
      return Math.min(units, state.cargo[good] ?? 0);
    },
    lapsed: (view) => {
      const { world, state, listed } = view;
      for (const good of world.goods) {
        const kept = court.keep(view, good.id);
        const freed = Math.min((keptBefore.get(good.id) ?? 0) - kept, (state.cargo[good.id] ?? 0) - kept);
        keptBefore.set(good.id, kept);
        if (freed > 0 && !court.banned(state, hereOf(state))
          && listed.some((command) => command.type === 'sell' && command.good === good.id)) {
          return { type: 'sell', good: good.id, quantity: freed };
        }
      }
      return null;
    },
    banned: (state, port) => state.favours.some((favour) => favour.kind === 'stayAway' && favour.port === port),
    reserve: (world, state) => sumsHeld(state) + (daysLeft(world, state) <= 365
      ? Object.values(state.patrons).reduce((total, patron) => total + patron.debt, 0) : 0),
    // Units bought in the port they are wanted in do not count there, and a sale takes the
    // others first: trading in them would see the favour\u2019s goods sold and bought again.
    unwanted: ({ world, state }, good) =>
      goodsFavours(world, state, good).some((favour) => home(world, favour) === hereOf(state)),
    homeDays: (view, destination) => {
      const { world, state } = view;
      // Only the favour due next, and only on the voyage that carries its goods home.
      const next = openFavours(world, state, court.mustBuy(view))[0];
      if (next === undefined || !next.ready) return 0;
      const room = roomKept(world, state);
      if (way(world, state, hereOf(state), next.port, roomNow(world, state), room)?.hop !== destination) return 0;
      return chain(world, state, hereOf(state), [next.port], room, state.step / world.config.stepsPerDay)?.longest ?? 0;
    },
    inReach: (view) => inReachOf(view),
    waiting: ({ world, state }) => {
      const today = dayNumber(state, world);
      const now = state.step / world.config.stepsPerDay;
      const room = roomKept(world, state);
      const { crewNeeded } = shipType(world, state.ship);
      return openFavours(world, state, []).some(({ favour, due, port }) => {
        if (!('good' in favour) || (state.cargo[favour.good] ?? 0) === 0 || port === hereOf(state)) return false;
        return [0, ...rules.waitDays].some((wait) => {
          const by = (crew: number) => {
            const ship = withCrew(world, state, crew);
            return way(world, ship, hereOf(state), port, room, room, mouths(world, ship), now + wait);
          };
          // With as many hands as can be fed.
          const crew = by(crewNeeded) !== null ? crewNeeded : mostHands(world, crewNeeded, (count) => by(count) !== null);
          return crew !== null && wait + by(crew)!.days <= due.last.latest - today;
        });
      });
    },
    relieve: ({ world, state, listed }) => {
      if (court.banned(state, hereOf(state))) return null;
      const given: number[] = [];
      // The one due last is given up first; where the same units count for another too, that as well.
      for (const { favour } of favoursByDeadline(world, state).reverse()) {
        if (favour.kind !== 'deliver' && favour.kind !== 'houseGoods') continue;
        if ((state.cargo[favour.good] ?? 0) === 0 || !live(world, state, favour)) continue;
        dropping.add(favour.id);
        given.push(favour.id);
        const spare = (state.cargo[favour.good] ?? 0) - court.keep({ world, state, listed }, favour.good);
        if (spare > 0 && listed.some((command) => command.type === 'sell' && command.good === favour.good)) {
          // Only those whose goods these are count as given up.
          for (const other of state.favours) {
            if (given.includes(other.id) && 'good' in other && other.good === favour.good) givenUp.set(other.id, hereOf(state));
          }
          dropping.clear();
          // Having given something up to be able to leave, she does not then lie here.
          arrived = -Infinity;
          return { type: 'sell', good: favour.good, quantity: spare };
        }
      }
      dropping.clear();
      return null;
    },
    business: ({ world, state, listed }) => {
      if (has(listed, 'acceptFavour')) {
        const patron = patronAt(world, hereOf(state))!;
        const offer = standingOffer(world, state, patron.id)!;
        // A delivery is taken on only with the silver to buy its goods and those already promised,
        // and the room to bring them all.
        const covered = offer.kind !== 'deliver' || (goodsCost(world, patron.port, offer.good, offer.units)
          + goodsOwed(world, state) + rules.workingSilver <= state.silver - sumsHeld(state)
          && fitsHold(world, state, { good: offer.good, units: offer.units, port: patron.port }));
        if (covered) return { type: 'acceptFavour' };
      }
      const spare = state.silver - rules.reserveSilver - court.reserve(world, state);
      const property = listed.flatMap((command) => (command.type === 'buyProperty' ? [command] : []));
      for (const tier of TIER_PRICE_ORDER) {
        const command = property.find((entry) => entry.tier === tier);
        if (command === undefined) continue;
        const patron = world.patrons.patrons.find((entry) => entry.id === command.patron)!;
        if (patron.properties.find((row) => row.tier === tier)!.price <= spare) return command;
      }
      const gift = listed.find((command) => command.type === 'giveGift');
      return gift !== undefined && spare - world.patrons.giftSilver >= rules.giftSpareSilver ? gift : null;
    },
    errand: (view, only) => {
      const { world, state } = view;
      const here = hereOf(state);
      const today = dayNumber(state, world);
      const now = state.step / world.config.stepsPerDay;
      const room = roomKept(world, state);
      // Asked about one errand with fewer hands, each way must also be in time with them.
      const fewer = only !== undefined;
      const steps: Errand[] = [];
      /** The first port of the way to each of these, if making for it keeps the others in reach. */
      const towards = (wanted: readonly string[], before?: number) => {
        const ports: string[] = [];
        const inReach = inReachOf(view, before);
        for (const port of wanted) {
          const hop = way(world, state, here, port, roomNow(world, state), room)?.hop;
          if (hop !== undefined && hop !== here && !ports.includes(hop) && inReach(hop)) ports.push(hop);
        }
        return ports;
      };

      // Near the end of the career, what can be paid to a house is taken to it.
      const left = daysLeft(world, state);
      for (const patron of world.patrons.patrons) {
        const key = `pay ${patron.id}`;
        if (only !== undefined && only !== key) continue;
        const owed = owedTo(state, patron.id);
        if (owed === 0 || owed > state.silver || patron.port === here || left > 365) continue;
        const days = daysTo(world, state, patron.port);
        const due = days <= left && left - days <= rules.windUpDays;
        const hop = due ? way(world, state, here, patron.port, roomNow(world, state), room)?.hop : undefined;
        const fed = (ship: GameState) => Number.isFinite(daysTo(world, ship, patron.port));
        steps.push({ key, ports: hop === undefined ? [] : [hop], unfed: !Number.isFinite(days), fed });
      }

      // Those given up are looked at again, after all the rest.
      const open = openFavours(world, state, court.mustBuy(view));
      open.sort((a, b) => Number(givenUp.has(a.favour.id)) - Number(givenUp.has(b.favour.id)));
      for (const { favour, way: voyage, due, port, ready: done } of open) {
        const key = `favour ${favour.id}`;
        if (only !== undefined && only !== key) continue;
        const latest = due.last.latest - today;
        if (done) {
          if (due.first !== null && here === port) {
            const wait = due.first.latest - today;
            if (wait > 0 && wait <= Math.max(rules.waitFirstDays, rules.turnHomeSpareDays)) {
              // Unless something due sooner has been begun by now.
              steps.push({ key, stay: true });
              break;
            }
            continue;
          }
          const days = daysTo(world, state, port);
          const due1 = due.first === null || due.first.earliest - today - days <= rules.turnHomeSpareDays;
          const go = due1 && (!fewer || days <= latest);
          const fed = (ship: GameState) => Number.isFinite(daysTo(world, ship, port));
          steps.push({ key, ports: go ? towards([port], favour.id) : [], unfed: !Number.isFinite(days), fed });
          continue;
        }
        if (favour.kind === 'envoy') {
          const whole = chain(world, state, here, [favour.port, port], room, now);
          const go = !fewer || (whole !== null && whole.days <= latest);
          const fed = (ship: GameState) => way(world, ship, here, favour.port, roomNow(world, ship), room) !== null;
          steps.push({ key, ports: go ? towards([favour.port]) : [], unfed: !fed(state), fed });
        } else if (favour.kind === 'deliver') {
          const wanting = favour.units - unitsNotFrom(state, favour.good, port);
          const laden = room - wanting * space(world, favour.good);
          const sellers = suppliers(world, { port }, favour.good).filter((id) => id !== here && !court.banned(state, id));
          /** There and home, fed. */
          const legsBy = (ship: GameState, id: string) => {
            const out = way(world, ship, here, id, roomNow(world, ship), room);
            const back = out && way(world, ship, id, port, laden, laden, mouths(world, ship), now + out.days);
            return out && back ? out.days + back.days : null;
          };
          const fed = (ship: GameState) => sellers.some((id) => legsBy(ship, id) !== null);
          let unfed = true;
          // Those that sell it and whose price she can meet, the soonest there and home first.
          const from = sellers
            .flatMap((id) => {
              const days = legsBy(state, id);
              if (days === null) return [];
              unfed = false;
              // No setting out without the price of the goods and of the voyage there and home.
              if (fewer && days > latest) return [];
              const price = wanting * marketOf(world, id, favour.good).price;
              const voyage = toBuy(world, state, days).silver + Math.ceil(days) * state.ship.crew * world.upkeep.wagePerCrewPerDay;
              return state.silver - sumsHeld(state) - rules.workingSilver < price + voyage ? [] : [{ id, days }];
            })
            .sort((a, b) => a.days - b.days)
            .map(({ id }) => id);
          steps.push({ key, ports: towards(from), unfed, fed });
        } else if (favour.kind === 'houseGoods' && !favour.calledElsewhere && voyage.fit !== 'inTime') {
          // The house expects its goods abroad: the call that brings her back soonest.
          const calls = world.ports.map(({ id }) => id)
            .filter((id) => id !== port && id !== here)
            .map((id) => {
              const out = daysTo(world, state, id);
              const back = chain(world, state, id, [port], room, now + out);
              return { id, days: out + (back?.days ?? Infinity) };
            })
            .filter(({ days }) => Number.isFinite(days) && (!fewer || days <= latest))
            .sort((a, b) => a.days - b.days)
            .map(({ id }) => id);
          const fed = (ship: GameState) => world.ports.some(({ id }) => id !== port && id !== here && Number.isFinite(daysTo(world, ship, id)));
          steps.push({ key, ports: towards(calls), unfed: calls.length === 0, fed });
        }
      }
      return steps;
    },
    wander: (view) => {
      const { world, state } = view;
      const here = hereOf(state);
      const today = dayNumber(state, world);
      if (today - arrived < rules.idleDays) return [];
      const inReach = court.inReach(view);
      const patron = (port: string) => (patronAt(world, port) === undefined ? 1 : 0);
      const others = world.ports.map(({ id }) => id)
        .filter((id) => id !== here && !court.banned(state, id))
        .map((id) => ({ id, days: daysTo(world, state, id), traded: state.lastTradeDay[id] ?? null }));
      const lately = (traded: number | null) => traded !== null && today - traded <= rules.latelyDays;
      return [
        // Those not traded at lately, the least costly first: wages and food go by the days at sea.
        ...others.filter(({ traded }) => !lately(traded)).sort((a, b) => patron(a.id) - patron(b.id) || a.days - b.days),
        // And if she has been everywhere, the one longest ago.
        ...others.filter(({ traded }) => lately(traded)).sort((a, b) => patron(a.id) - patron(b.id) || a.traded! - b.traded!),
      ].map(({ id }) => id).filter(inReach);
    },
    mustBuy: ({ world, state }) => once(state, 'mustBuy', () => {
      const here = hereOf(state);
      if (court.banned(state, here)) return [];
      const buys: Buy[] = [];
      let silver = state.silver - rules.workingSilver;
      let room = holdFree(world, state);
      let kept = roomKept(world, state);
      for (const { favour } of favoursByDeadline(world, state)) {
        if (favour.kind !== 'deliver' || !live(world, state, favour)) continue;
        // Not bought back in the port where she gave it up.
        if (givenUp.get(favour.id) === here) continue;
        const port = home(world, favour);
        const wanting = favour.units - unitsNotFrom(state, favour.good, port);
        const quantity = Math.min(wanting, state.markets[here]![favour.good]! - 1);
        if (quantity <= 0 || !suppliers(world, { port }, favour.good).includes(here)) continue;
        const taken = quantity * space(world, favour.good);
        // Only with the silver and the room for the food and water home as well.
        const back = way(world, state, here, port, kept - taken);
        if (back === null) continue;
        const supplies = toBuy(world, state, back.longest);
        const cost = buyCost(world, state, here, favour.good, quantity);
        if (cost + supplies.silver > silver || taken + supplies.space > room) continue;
        silver -= cost;
        room -= taken;
        kept -= taken;
        buys.push({ good: favour.good, quantity });
      }
      return buys;
    }).slice(),
  };

  return {
    court,
    /** Forgets what was reckoned for the last command, and notes a port newly come into. */
    heed: (newCall: number | null) => {
      reckoned = new WeakMap();
      if (newCall !== null) arrived = newCall;
    },
  };
}

function courtier(settings: CareerRunsSettings): Player {
  const { court, heed } = courtierCourt(settings);
  /** The port of the present call, and whether its audience has been asked. */
  let called: string | null = null;
  let asked = false;
  const trading = trader(settings, { readsSeason: true, upgrades: true, court });
  return (view) => {
    const { world, state, listed } = view;
    let newCall: number | null = null;
    if (state.place.kind !== 'port') called = null;
    else if (state.course === null && state.place.port !== called) {
      called = state.place.port;
      asked = false;
      newCall = dayNumber(state, world);
    }
    heed(newCall);
    if (state.place.kind === 'port' && state.course === null) {
      const due = listed.find((command) => command.type === 'completeFavour' || command.type === 'payDebt');
      if (due !== undefined) return due;
      // Goods of a favour that has gone late or ended are sold where she is.
      const freed = court.lapsed(view);
      if (freed !== null) return freed;
      if (!asked && patronAt(world, state.place.port) !== undefined && has(listed, 'askAudience')) {
        asked = true;
        return { type: 'askAudience' };
      }
    }
    return trading.next(view);
  };
}

/**
 * The end of a career, the same for every player: make for port, sell what is aboard and
 * retire. Nothing is sold where it would break a favour to stay away. One who `paysSums`
 * pays what can be paid to the house of the port before retiring.
 */
export function windingUp({ world, state, listed }: View, paysSums = false): Command {
  if (state.place.kind !== 'port') {
    if (state.course !== null) return { type: 'advanceTime', steps: world.config.stepsPerDay };
    const anywhere = openPorts(listed)[0];
    return anywhere === undefined ? { type: 'advanceTime', steps: world.config.stepsPerDay } : courseTo(anywhere);
  }
  const here = state.place.port;
  if (!state.favours.some((favour) => favour.kind === 'stayAway' && favour.port === here)) {
    const sale = listed.find((command) => command.type === 'sell');
    if (sale?.type === 'sell') return { ...sale, quantity: state.cargo[sale.good] as number };
  }
  const due = paysSums ? listed.find((command) => command.type === 'completeFavour' || command.type === 'payDebt') : undefined;
  return due ?? { type: 'retire' };
}

/** Crosses to its partner port after one turn of the wind and home after the other, sitting out the rest. */
function waiter(settings: CareerRunsSettings, home: string): Player {
  const rules = settings.waiter;
  const partner = rules.partners[home]!;
  const crossing = trader(settings, { readsSeason: true, upgrades: false, boundFor: (here) => (here === home ? partner : home) });
  let crossed = false;
  let restDays = 0;
  return (view) => {
    const { world, state, listed } = view;
    if (state.place.kind !== 'port' || state.course !== null) {
      crossed = true;
      return crossing.next(view);
    }
    if (crossed) {
      // In from a crossing: sell, then wait for the next turn of the wind.
      const good = world.goods.find((entry) => (state.cargo[entry.id] ?? 0) > 0);
      if (good !== undefined) return { type: 'sell', good: good.id, quantity: state.cargo[good.id] as number };
      // No use feeding a crew through months ashore.
      const spare = state.ship.crew - world.upkeep.minimumCrew;
      if (spare > 0) return { type: 'dismissCrew', count: spare };
      const turn = windForecast(world, state).find((entry) => entry.id.endsWith('-turn'))!;
      crossed = false;
      restDays = rules.daysAfterTurn;
      return { type: 'waitForWind', change: turn.id };
    }
    if (restDays > 0 && state.ship.crew === world.upkeep.minimumCrew) {
      restDays -= 1;
      return { type: 'sleep' };
    }
    const command = crossing.next(view);
    if (command.type === 'setCourse') crossed = true;
    return command.type === 'sleep' && !has(listed, 'sleep') ? { type: 'advanceTime', steps: 1 } : command;
  };
}

const seaTileCache = new WeakMap<World, Position[]>();
function seaTiles(world: World): Position[] {
  let tiles = seaTileCache.get(world);
  if (tiles === undefined) {
    const { grid } = world;
    tiles = [];
    for (let row = 0; row < grid.rows; row += 1) {
      for (let column = 0; column < grid.columns; column += 1) {
        if (isSea(grid, column, row)) tiles.push(tileCentre(grid, column, row));
      }
    }
    seaTileCache.set(world, tiles);
  }
  return tiles;
}

/** Any listed command, with its amounts varied within what is allowed. */
function anything(settings: CareerRunsSettings, random: RandomState): Player {
  const rules = settings.random;
  return ({ world, state, listed: all }) => {
    // Retiring is left to the end date: picked by chance it would end every career in its first days.
    // Putting supplies ashore is left out too: no scripted player does it.
    const listed = all.filter((entry) => entry.type !== 'retire' && entry.type !== 'putAshore');
    // Waiting can pass a year at a stroke, so it is picked less often than the rest.
    const types = [...new Set(listed.map((command) => command.type))];
    const weighted = types.flatMap((type) =>
      type === 'waitForWind' ? [type] : Array<Command['type']>(rules.otherCommandsPerWait).fill(type),
    );
    const type = pick(random, weighted);
    const command = pick(random, listed.filter((entry) => entry.type === type));
    const upTo = (count: number) => nextInt(random, 1, Math.max(1, count));
    switch (command.type) {
      case 'advanceTime':
        return { ...command, steps: upTo(rules.maxAdvanceDays * world.config.stepsPerDay) };
      case 'setCourse': {
        if (nextFraction(random) >= rules.seaPointChance) return command;
        const destination = { kind: 'sea', position: pick(random, seaTiles(world)) } as const;
        return routeTo(world, state, destination).ok ? { ...command, destination } : command;
      }
      case 'steer':
        return { ...command, heading: nextFraction(random) * 360 };
      case 'hireCrew': {
        const affordable = Math.floor(state.silver / world.upkeep.hireCostPerCrew);
        return { ...command, count: upTo(Math.min(affordable, shipType(world, state.ship).crewMaximum - state.ship.crew)) };
      }
      case 'dismissCrew':
        return { ...command, count: upTo(state.ship.crew - world.upkeep.minimumCrew) };
      case 'buySupplies': {
        let [food, water] = [nextInt(random, 0, 600), nextInt(random, 0, 600)];
        while (suppliesRefusal(world, state, food, water) !== null) {
          [food, water] = [Math.floor(food / 2), Math.floor(water / 2)];
          if (food + water === 0) return command;
        }
        return { ...command, food, water };
      }
      case 'buy':
        return { ...command, quantity: upTo(most((n) => buyRefusal(world, state, command.good, n) === null, 200)) };
      case 'sell':
        // A settlement takes only so many.
        return { ...command, quantity: upTo(most((n) => sellRefusal(world, state, command.good, n) === null, Math.min(200, state.cargo[command.good] ?? 0))) };
      case 'repair':
        return { ...command, points: upTo(affordableRepair(world, state)) };
      default:
        return command;
    }
  };
}

/** A player with its own random source, so that its choices never disturb the game's draws. */
/** Pirates alongside leave no choice but to answer: pay them when she can, else give up cargo. */
export function answering(player: Player): Player {
  return (view) => (view.state.meetings.caughtBy === null ? player(view)
    : view.listed.find((command) => command.type === 'payPirates') ?? view.listed.find((command) => command.type === 'giveCargo')!);
}

export function makePlayer(name: PlayerName, seed: number, startPort: string, settings: CareerRunsSettings): Player {
  const player = plainPlayer(name, seed, startPort, settings);
  // The random player answers pirates as it does everything else: with either command listed.
  return name === 'random' ? player : answering(player);
}

function plainPlayer(name: PlayerName, seed: number, startPort: string, settings: CareerRunsSettings): Player {
  switch (name) {
    case 'ledger-trader':
      return trader(settings, { readsSeason: false, upgrades: true }).next;
    case 'season-trader':
      return trader(settings, { readsSeason: true, upgrades: true }).next;
    case 'waiter':
      return waiter(settings, startPort);
    case 'random':
      return anything(settings, seedRandom((seed + 0x4000_0000) >>> 0));
    case 'courtier':
      return courtier(settings);
  }
}

/** Wealth, as the simulated careers reckon it everywhere: silver less debts. Cargo and ship count for nothing. */
export function worthOf(state: GameState): number {
  return Object.values(state.patrons).reduce((left, patron) => left - patron.debt, state.silver - state.owed);
}
