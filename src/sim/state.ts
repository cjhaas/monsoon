import type { Favour } from './favours.ts';
import type { Position } from './grid.ts';
import { freshMeetings, type MeetingsState } from './meetings.ts';
import { newStandings, type PatronState } from './patrons.ts';
import { seedRandom, type RandomState } from './random.ts';
import { shipPosition } from './sailing.ts';
import { freshSettlements } from './settlements.ts';
import { see, unseenSea } from './sight.ts';
import { recordArrival, restingMarkets } from './trade.ts';
import type { World } from './world.ts';

export interface ShipState {
  /** A ship type id. */
  type: string;
  /** Hull points, from 0 to the type's sturdiness. */
  hull: number;
  crew: number;
}

export type Place =
  | { kind: 'port'; port: string }
  /** Lying at a small place on the coast: at sea as far as wages, stores and the hull go. */
  | { kind: 'settlement'; settlement: string }
  | { kind: 'sea'; position: Position };

export interface Course {
  points: Position[];
  lengthKm: number;
  sailedKm: number;
  /** The port being made for, or null when bound for a point at sea or a settlement. */
  destinationPort: string | null;
  /** The settlement being made for; absent otherwise. */
  destinationSettlement?: string | undefined;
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
export interface Heading {
  /** Degrees from north, clockwise, from 0 up to 360. */
  degrees: number;
  /** Where the ship lay, north or south, when it was told: fixes how the line runs on the chart. */
  latitude: number;
}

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
  /** The heading held, or null. Never set with a course. */
  heading: Heading | null;
  /** The port last left and the day it was left, while the ship is at sea; null in port. */
  departed: { port: string; day: number } | null;
  /** At sea in a game from before departures were recorded: there is no record until the next port. */
  departureUnknown: boolean;
  /** The sea that has ever been within sight: see sight.ts. */
  seen: string[];
  /** Sails, squalls and being caught: see meetings.ts. */
  meetings: MeetingsState;
  /** By settlement id: see settlements.ts. */
  settlements: Record<string, {
    stock: number;
    wants: Record<string, number>;
    /** The day the next unit of stock comes back; null while it has all it can. */
    restockOn: number | null;
    /** By good, the day one more unit is wanted; absent while it wants all it can. */
    wantsOn: Record<string, number>;
  }>;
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
    heading: null,
    departed: null,
    departureUnknown: false,
    seen: unseenSea(world.grid),
    settlements: freshSettlements(world),
    meetings: freshMeetings(),
  };
  see(world, state.seen, shipPosition(world, state));
  recordArrival(world, state);
  return { ok: true, state };
}

export function dayNumber(state: GameState, world: World): number {
  return Math.floor(state.step / world.config.stepsPerDay);
}

/** "Day N out of PORT": the day of leaving is day 1. Null in port, or where no departure is recorded. */
export function daysOut(state: GameState, world: World): { day: number; port: string } | null {
  const { departed } = state;
  return departed === null ? null : { day: dayNumber(state, world) - departed.day + 1, port: departed.port };
}
