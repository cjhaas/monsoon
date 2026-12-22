// The four scripted players. Each is told only what a player could see: the listed
// commands, the captain's own state and ledger, route lengths, today's wind and the
// forecast. None may call comingChanges, which gives the true days of the turns.

import {
  anchorageOf, buyCost, buyPrice, buyRefusal, dayNumber, estimateVoyage, holdFree, insidePolygon, nextFraction,
  nextInt, purchaseCost, routeTo, seedRandom, sellPrice, shipType, suppliesRefusal, tavernRumour, tileCentre,
  isSea, windForecast, type Command, type GameState, type Position, type RandomState, type World,
} from '../../src/sim/index.ts';
import type { SoakSettings } from './settings.ts';

export const PLAYERS = ['ledger-trader', 'season-trader', 'waiter', 'random'] as const;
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

interface Style {
  /** Passes over voyages the wind makes slow and those the coast may close on. */
  readsSeason: boolean;
  /** If given, the only port worth making for from here. */
  boundFor?: (here: string) => string;
  upgrades: boolean;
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
    state.ship.crew * (world.upkeep.wagePerCrewPerDay + world.upkeep.portUpkeepPerCrewPerDay) * rules.reserveDays;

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
      .filter((offer) => offer.gain > offer.price * rules.minMarginFraction)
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

  function choose(world: World, state: GameState, listed: readonly Command[]): Plan | null {
    let best: Plan | null = null;
    const bound = style.boundFor?.((state.place as { port: string }).port);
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
      if (style.readsSeason && !suits(world, state, destination, days, estimate.route.lengthKm)) continue;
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
    if (best !== null && best.score < -minimumCrew * (wagePerCrewPerDay + portUpkeepPerCrewPerDay)) return null;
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
      phase = 'sell';
      const spare = state.ship.crew - world.upkeep.minimumCrew;
      return spare > 0 ? { type: 'dismissCrew', count: spare } : { type: 'sleep' };
    }

    if (phase === 'sell') {
      const good = world.goods.find((entry) => (state.cargo[entry.id] ?? 0) > 0);
      if (good !== undefined) return { type: 'sell', good: good.id, quantity: state.cargo[good.id] as number };
      phase = 'mend';
    }

    if (phase === 'mend') {
      if (style.upgrades) {
        const owned = shipType(world, state.ship);
        const better = world.ships.find(
          (ship) =>
            ship.holdSpace > owned.holdSpace &&
            state.silver >= ship.price * rules.upgradeSilverMultiple &&
            listed.some((command) => command.type === 'buyShip' && command.ship === ship.id),
        );
        if (better !== undefined) return { type: 'buyShip', ship: better.id };
      }
      const type = shipType(world, state.ship);
      if (state.ship.hull < type.sturdiness * rules.repairBelowHull && has(listed, 'repair')) {
        const affordable = Math.floor(state.silver / world.harbour.repairSilverPerHullPoint);
        return { type: 'repair', points: Math.min(type.sturdiness - state.ship.hull, affordable) };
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
      plan = choose(world, manned, listed);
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
  return ({ world, state, listed }) => {
    // Waiting can pass a year at a stroke, so it is picked less often than the rest.
    const types = [...new Set(listed.map((command) => command.type))];
    const weighted = types.flatMap((type) =>
      type === 'waitForWind' ? [type] : Array<Command['type']>(rules.otherCommandsPerWait).fill(type),
    );
    const type = pick(random, weighted);
    const command = pick(random, listed.filter((entry) => entry.type === type));
    const upTo = (count: number) => nextInt(random, 1, Math.max(1, count));
    const hull = () => shipType(world, state.ship).sturdiness - state.ship.hull;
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
        return { ...command, points: upTo(Math.min(hull(), Math.floor(state.silver / world.harbour.repairSilverPerHullPoint))) };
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
  }
}

/** For the report: cargo is worth what it would fetch where the ship lies, or last lay. */
export function worthOf(world: World, state: GameState, lastPort: string): number {
  const port = state.place.kind === 'port' ? state.place.port : lastPort;
  return world.goods.reduce((sum, good) => {
    const units = state.cargo[good.id] ?? 0;
    return sum + units * sellPrice(world, state, port, good.id);
  }, state.silver);
}
