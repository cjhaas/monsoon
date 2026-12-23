// The five scripted players. Each is told only what a player could see: the listed
// commands, the captain's own state and ledger, route lengths, today's wind and the
// forecast. None may call comingChanges, which gives the true days of the turns.

import {
  anchorageOf, buyCost, buyPrice, buyRefusal, dayNumber, estimateVoyage, favourVoyage, favoursByDeadline, holdFree,
  insidePolygon, marketOf, nextFraction, nextInt, patronAt, purchaseCost, repairQuote, routeTo, shipQuote, seedRandom, shipType,
  suppliers, suppliesRefusal, tavernRumour, tileCentre, isSea, unitsNotFrom, windForecast,
  type Command, type Favour, type GameState, type Position, type PropertyTier, type RandomState, type World,
} from '../../src/sim/index.ts';
import type { SoakSettings } from './settings.ts';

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
  score: number;
  buys: Buy[];
}

const pick = <T>(random: RandomState, list: readonly T[]): T => list[nextInt(random, 0, list.length - 1)] as T;

const courseTo = (port: string): Command => ({ type: 'setCourse', destination: { kind: 'port', port } });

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
  /** Units of a good held back from sale in this port. */
  keep: (view: View, good: string) => number;
  /** Whether to leave this market alone. */
  banned: (state: GameState, port: string) => boolean;
  /** Business to be done once the cargo is sold; null when there is none. */
  business: (view: View) => Command | null;
  /** The port a favour calls for, if any, and whether there is no time to wait for a good season. */
  errand: (view: View) => { destination: string; urgent: boolean } | { stay: true } | null;
  /** Goods to be loaded before any trading cargo. */
  mustBuy: (view: View) => Buy[];
  /** Held goods to be sold after all, when they leave no room for any voyage; null when none are held. */
  relieve: (view: View) => Command | null;
  /** Silver not to be put into cargo. */
  reserve: (state: GameState) => number;
}

/** The most any strength of wind multiplies a ship's speed by. */
const fastestWind = (world: World) => Math.max(...world.sailing.strengthFactors.map(([, factor]) => factor));

/** A trader: sells on arrival, sets the ship in order, picks a port, provisions, loads, sails. */
function trader(settings: SoakSettings, style: Style) {
  const rules = settings.trader;
  type Phase = 'sell' | 'mend' | 'plan' | 'supply' | 'load' | 'sail';
  let phase: Phase = 'sell';
  let plan: Plan | null = null;
  let port: string | null = null;
  let slept = 0;
  /** Route lengths learned so far: a port too far to provision for need not be looked into. */
  const lengths = new Map<string, number>();

  const rations = (world: World, state: GameState, days: number) => {
    const whole = Math.ceil(days * (1 + rules.supplyMarginFraction) + rules.supplyExtraDays);
    const { foodPerCrewPerDay, waterPerCrewPerDay } = world.upkeep;
    return { food: whole * state.ship.crew * foodPerCrewPerDay, water: whole * state.ship.crew * waterPerCrewPerDay };
  };
  const shortfall = (world: World, state: GameState, days: number) => {
    const need = rations(world, state, days);
    return { food: Math.max(0, need.food - state.food), water: Math.max(0, need.water - state.water) };
  };
  const reserve = (world: World, state: GameState) =>
    state.ship.crew * (world.upkeep.wagePerCrewPerDay + world.upkeep.portUpkeepPerCrewPerDay) * rules.reserveDays
    + (style.court?.reserve(state) ?? 0);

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
      .filter((offer) => offer.gain > offer.price * rules.minMarginFraction && !style.court?.banned(state, here))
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
      const polygon = zone.polygon.map(([longitude, latitude]) => ({ longitude, latitude }));
      if (!insidePolygon(polygon, anchorage)) return true;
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
      const { buys, profit } = cargoFor(world, state, destination, days);
      const { wagePerCrewPerDay, portUpkeepPerCrewPerDay } = world.upkeep;
      const need = shortfall(world, state, days);
      const cost = days * state.ship.crew * wagePerCrewPerDay + purchaseCost(world, need.food, need.water);
      // A day in port is added at each end of the voyage.
      const score = (profit - cost - state.ship.crew * portUpkeepPerCrewPerDay) / (days + 1);
      if (best === null || score > best.score) best = { destination, days, score, buys };
    }
    // A voyage that loses more each day than lying here with a harbour watch is not worth starting.
    const { minimumCrew, wagePerCrewPerDay, portUpkeepPerCrewPerDay } = world.upkeep;
    if (only === undefined && best !== null && best.score < -minimumCrew * (wagePerCrewPerDay + portUpkeepPerCrewPerDay)) return null;
    return best;
  }

  const next: Player = ({ world, state, listed }) => {
    if (state.place.kind === 'sea') {
      phase = 'sell';
      port = null;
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
      const manned = wanted === 0 ? state : {
        ...state,
        silver: state.silver - wanted * world.upkeep.hireCostPerCrew,
        ship: { ...state.ship, crew: state.ship.crew + wanted },
      };
      const errand = style.court?.errand({ world, state, listed });
      if (errand && 'stay' in errand) return { type: 'sleep' };
      plan = errand
        ? choose(world, manned, listed, errand.destination)
          ?? (errand.urgent ? choose(world, manned, listed, errand.destination, false) : null)
        : null;
      plan ??= choose(world, manned, listed);
      if (plan !== null && style.court !== undefined) plan.buys.unshift(...style.court.mustBuy({ world, state, listed }));
      if (plan === null && style.court !== undefined) {
        // Held goods may leave no room for food and water: she would lie here for ever.
        const empty = { ...manned, cargo: Object.fromEntries(world.goods.map((good) => [good.id, 0])) };
        const relief = choose(world, empty, listed) === null ? null : style.court.relieve({ world, state, listed });
        if (relief !== null) return relief;
      }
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
      if (wanted > 0) return { type: 'hireCrew', count: wanted };
    }

    if (phase === 'supply') {
      phase = 'load';
      let { food, water } = shortfall(world, state, plan!.days);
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
    return openPorts(listed).includes(destination) ? courseTo(destination) : { type: 'sleep' };
  };

  return { next, inPort: () => port };
}

const TIER_PRICE_ORDER: PropertyTier[] = ['land', 'compound', 'house'];

/** A season trader who asks for an audience at every call, does the favours offered and buys property. */
function courtier(settings: SoakSettings): Player {
  const rules = settings.courtier;
  /** The port of the present call, and whether its audience has been asked. */
  let called: string | null = null;
  let asked = false;

  const home = (world: World, favour: Favour) => world.patrons.patrons.find((patron) => patron.id === favour.patron)!.port;
  const goodsFavours = (state: GameState, good: string) =>
    state.favours.flatMap((favour) => (favour.kind === 'deliver' && favour.good === good ? [favour] : []));

  /** A house's goods are sold and only the sum is wanting: it is kept until it is taken back. */
  const sumsHeld = (state: GameState) => state.favours.reduce(
    (total, favour) => total + (favour.kind === 'houseGoods' && (state.cargo[favour.good] ?? 0) === 0 ? favour.sum : 0), 0,
  );

  const court: Court = {
    keep: ({ world, state }, good) => {
      // Short of the silver to sail with, she sells what she has, whoever it was meant for.
      if (state.silver < rules.workingSilver) return 0;
      const here = (state.place as { port: string }).port;
      let units = 0;
      for (const favour of goodsFavours(state, good)) {
        units += Math.min(favour.units, unitsNotFrom(state, good, home(world, favour)));
      }
      // A house's goods are of no use sold back in the house's own port.
      for (const favour of state.favours) {
        if (favour.kind === 'houseGoods' && favour.good === good && !favour.calledElsewhere && home(world, favour) === here) {
          units += favour.units;
        }
      }
      return Math.min(units, state.cargo[good] ?? 0);
    },
    banned: (state, port) => state.favours.some((favour) => favour.kind === 'stayAway' && favour.port === port),
    reserve: sumsHeld,
    relieve: ({ world, state, listed }) => {
      if (court.banned(state, (state.place as { port: string }).port)) return null;
      // The goods of the favour with the longest still to run go first.
      for (const { favour } of favoursByDeadline(world, state).reverse()) {
        if (favour.kind !== 'deliver' || (state.cargo[favour.good] ?? 0) === 0) continue;
        const sale = listed.find((command) => command.type === 'sell' && command.good === favour.good);
        if (sale !== undefined) return { type: 'sell', good: favour.good, quantity: state.cargo[favour.good] as number };
      }
      return null;
    },
    business: ({ world, state, listed }) => {
      if (has(listed, 'acceptFavour')) return { type: 'acceptFavour' };
      const spare = state.silver - rules.reserveSilver - sumsHeld(state);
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
    errand: ({ world, state }) => {
      const here = (state.place as { port: string }).port;
      const today = dayNumber(state, world);
      // The favour due soonest that there is still something to do about.
      for (const { favour, due } of favoursByDeadline(world, state)) {
        if (favour.kind === 'stayAway') continue;
        const way = favourVoyage(world, state, favour);
        if (way === null || way.fit === 'late') continue;
        const urgent = way.fit !== 'inTime';
        const port = home(world, favour);
        /** To the house, or waiting there for the first day, if that day is near enough. */
        const homeward = () => {
          const wait = due.first === null ? 0 : due.first.latest - today;
          if (here !== port) return wait - way.days > rules.waitFirstDays ? null : { destination: port, urgent };
          return wait > 0 && wait <= rules.waitFirstDays ? { stay: true as const } : null;
        };
        let errand: ReturnType<Court['errand']> = null;
        // A captain still making her way does not go out of it to fetch or carry; she does
        // finish what she already has aboard.
        const rich = state.silver >= rules.errandMinSilver;
        if (favour.kind === 'envoy') {
          errand = favour.party === 'aboard' ? (rich ? { destination: favour.port, urgent } : null) : homeward();
        } else if (favour.kind === 'houseGoods') {
          if (favour.calledElsewhere && state.silver >= favour.sum) errand = homeward();
        } else if (unitsNotFrom(state, favour.good, port) >= favour.units) {
          errand = homeward();
        } else if (rich) {
          const wanting = favour.units - unitsNotFrom(state, favour.good, port);
          const sources = suppliers(world, { port }, favour.good).filter((id) => id !== here && !court.banned(state, id));
          if (state.silver - rules.workingSilver >= wanting * marketOf(world, port, favour.good).price) {
            // The nearest of those that sell it, counting the way on to the house.
            let nearest: { id: string; km: number } | null = null;
            for (const id of sources) {
              const out = routeTo(world, state, { kind: 'port', port: id });
              if (!out.ok) continue;
              const km = out.route.lengthKm;
              if (nearest === null || km < nearest.km) nearest = { id, km };
            }
            if (nearest !== null) errand = { destination: nearest.id, urgent };
          }
        }
        if (errand !== null) return errand;
      }
      return null;
    },
    mustBuy: ({ world, state }) => {
      const here = (state.place as { port: string }).port;
      if (court.banned(state, here)) return [];
      return state.favours.flatMap((favour) => {
        if (favour.kind !== 'deliver') return [];
        const port = home(world, favour);
        const quantity = favour.units - unitsNotFrom(state, favour.good, port);
        // Not at the price of being left with nothing to provision the voyage home.
        const affordable = state.silver >= rules.errandMinSilver && state.silver - rules.workingSilver >= quantity * buyPrice(world, state, here, favour.good);
        return quantity > 0 && affordable && suppliers(world, { port }, favour.good).includes(here)
          ? [{ good: favour.good, quantity }] : [];
      });
    },
  };

  const trading = trader(settings, { readsSeason: true, upgrades: true, court });
  return (view) => {
    const { world, state, listed } = view;
    if (state.place.kind === 'sea') called = null;
    else if (state.course === null) {
      if (state.place.port !== called) {
        called = state.place.port;
        asked = false;
      }
      const due = listed.find((command) => command.type === 'completeFavour' || command.type === 'payDebt');
      if (due !== undefined) return due;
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
 * retire. Nothing is sold where it would break a favour to stay away.
 */
export function windingUp({ world, state, listed }: View): Command {
  if (state.place.kind === 'sea') {
    if (state.course !== null) return { type: 'advanceTime', steps: world.config.stepsPerDay };
    const anywhere = openPorts(listed)[0];
    return anywhere === undefined ? { type: 'advanceTime', steps: world.config.stepsPerDay } : courseTo(anywhere);
  }
  const here = state.place.port;
  if (!state.favours.some((favour) => favour.kind === 'stayAway' && favour.port === here)) {
    const sale = listed.find((command) => command.type === 'sell');
    if (sale?.type === 'sell') return { ...sale, quantity: state.cargo[sale.good] as number };
  }
  return { type: 'retire' };
}

/** Crosses to its partner port after one turn of the wind and home after the other, sitting out the rest. */
function waiter(settings: SoakSettings, home: string): Player {
  const rules = settings.waiter;
  const partner = rules.partners[home]!;
  const crossing = trader(settings, { readsSeason: true, upgrades: false, boundFor: (here) => (here === home ? partner : home) });
  let crossed = false;
  let restDays = 0;
  return (view) => {
    const { world, state, listed } = view;
    if (state.place.kind === 'sea' || state.course !== null) {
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
function anything(settings: SoakSettings, random: RandomState): Player {
  const rules = settings.random;
  return ({ world, state, listed: all }) => {
    // Retiring is left to the end date: picked by chance it would end every career in its first days.
    const listed = all.filter((entry) => entry.type !== 'retire');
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
        return { ...command, quantity: upTo(Math.min(200, state.cargo[command.good] ?? 0)) };
      case 'repair':
        return { ...command, points: upTo(affordableRepair(world, state)) };
      default:
        return command;
    }
  };
}

/** A player with its own random source, so that its choices never disturb the game's draws. */
export function makePlayer(name: PlayerName, seed: number, startPort: string, settings: SoakSettings): Player {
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

/** Wealth, as the soak reckons it everywhere: silver less debts. Cargo and ship count for nothing. */
export function worthOf(state: GameState): number {
  return Object.values(state.patrons).reduce((left, patron) => left - patron.debt, state.silver - state.owed);
}
