import type { Favour } from './favours.ts';
import type { Position } from './grid.ts';
import { newStandings, type PatronState } from './patrons.ts';
import { seedRandom, type RandomState } from './random.ts';
import { recordArrival, restingMarkets } from './trade.ts';
import type { World } from './world.ts';

export interface ShipState {
  /** A ship type id. */
  type: string;
  /** Hull points, from 0 to the type's sturdiness. */
  hull: number;
  crew: number;
}

export type Place = { kind: 'port'; port: string } | { kind: 'sea'; position: Position };

export interface Course {
  points: Position[];
  lengthKm: number;
  sailedKm: number;
  /** The port being made for, or null when bound for a point at sea. */
  destinationPort: string | null;
}

/** By good id: the price to buy one unit and the price paid for one. */
export type PortPrices = Record<string, { buy: number; sell: number }>;

export interface PricesSeen {
  day: number;
  prices: PortPrices;
}

/** What is known of one port: the latest prices seen, and those from the visit before. */
export interface LedgerEntry extends PricesSeen {
  /** The day the present or latest visit began; `day` moves on for as long as it lasts. */
  arrived: number;
  before: PricesSeen | null;
}

/** Everything that changes during a game. Plain JSON data only. */
export interface GameState {
  seed: number;
  random: RandomState;
  /** Whole time steps since 00:00 on the start date. */
  step: number;
  silver: number;
  /** Rations: one feeds one person for one day. */
  food: number;
  water: number;
  /** Unpaid wages and port charges, in silver. */
  owed: number;
  /** Units aboard, by good id. */
  cargo: Record<string, number>;
  /** Of the cargo, how many units of each good were bought at each port: see cargo.ts. */
  cargoFrom: Record<string, Record<string, number>>;
  /** Stock of each good, by port id and then good id. */
  markets: Record<string, Record<string, number>>;
  /** By port id; a port never visited has no entry. */
  ledger: Partial<Record<string, LedgerEntry>>;
  /** Times a merchant has advanced a stake. */
  stakes: number;
  /** The day the last one was given, or null before the first. */
  lastStakeDay: number | null;
  /** By port id: the last day anything was bought or sold there, or null if it never was. */
  lastTradeDay: Record<string, number | null>;
  /** Standing with each patron, by patron id. */
  patrons: Record<string, PatronState>;
  /** The favours accepted and not yet finished or failed. */
  favours: Favour[];
  /** The id the next favour accepted will have. */
  nextFavourId: number;
  /** The ids of the different ports the ship has called at, the start port among them. */
  portsCalled: string[];
  /** Arrivals in a port from the sea. */
  voyages: number;
  /** The day the captain retired, or null while the career lasts. */
  retired: { day: number } | null;
  ship: ShipState;
  place: Place;
  course: Course | null;
}

export type NewGame = { ok: true; state: GameState } | { ok: false; reason: string };

/** A game on its first day, in the chosen port or else the usual one. A bad seed throws. */
export function newGame(world: World, seed: number, startPort = world.config.defaultStartPort): NewGame {
  if (!world.ports.some((port) => port.id === startPort)) {
    return { ok: false, reason: `There is no port called "${startPort}".` };
  }
  const { starterShip, startingCrew, startingSupplyDays, startingSilver } = world.config;
  const type = world.ships.find((ship) => ship.id === starterShip);
  if (type === undefined) throw new RangeError(`Unknown ship type "${starterShip}"`);
  const state: GameState = {
    seed,
    random: seedRandom(seed),
    step: 0,
    silver: startingSilver,
    food: startingSupplyDays * startingCrew * world.upkeep.foodPerCrewPerDay,
    water: startingSupplyDays * startingCrew * world.upkeep.waterPerCrewPerDay,
    owed: 0,
    cargo: Object.fromEntries(world.goods.map((good) => [good.id, 0])),
    cargoFrom: Object.fromEntries(world.goods.map((good) => [good.id, {}])),
    markets: restingMarkets(world),
    ledger: {},
    lastTradeDay: Object.fromEntries(world.ports.map((port) => [port.id, null])),
    stakes: 0,
    lastStakeDay: null,
    patrons: newStandings(world, 0, startPort),
    favours: [],
    nextFavourId: 1,
    portsCalled: [startPort],
    voyages: 0,
    retired: null,
    ship: { type: type.id, hull: type.sturdiness, crew: startingCrew },
    place: { kind: 'port', port: startPort },
    course: null,
  };
  recordArrival(world, state);
  return { ok: true, state };
}

export function dayNumber(state: GameState, world: World): number {
  return Math.floor(state.step / world.config.stepsPerDay);
}
