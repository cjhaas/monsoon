// Standing with the patrons: a whole number from 0 to 100 for each, falling into bands.
// Gifts raise it, long absence wears it down, and a favour done moves rivals and allies too.

import { fromDayNumber } from './calendar.ts';
import type { SimEvent } from './events.ts';
import type { Offer } from './favours.ts';
import type { Band, Patron, PropertyTier } from './patrons-schema.ts';
import { dayNumber, type GameState } from './state.ts';
import type { World } from './world.ts';

const MOST_STANDING = 100;

export interface PatronState {
  standing: number;
  /** The id of the highest band ever held. */
  highestBand: string;
  /** The last day the ship called at the patron's port, or null if it never has. */
  lastCallDay: number | null;
  /** The calendar year of the latest gift, and the gifts given in it. */
  giftYear: number;
  giftsGiven: number;
  /** The favour on offer, or null when there is nothing on offer. */
  offer: Offer | null;
  /** The day the stand of the latest offer runs out, or null before the first audience. */
  offerUntil: number | null;
  favoursDone: number;
  greatFavoursDone: number;
  favoursFailed: number;
  /** Silver owed to this house for its goods, or 0. */
  debt: number;
  /** Whether the patron\u2019s title has been given. It is kept for good. */
  title: boolean;
  /** The property held from this patron, and the day each was bought. Kept for good. */
  property: { tier: PropertyTier; day: number }[];
}

// Drops the binary-fraction error of a product before it is rounded.
const exact = (value: number) => Math.round(value * 1e9) / 1e9;

const clamp = (value: number) => Math.min(MOST_STANDING, Math.max(0, value));

const bandIndex = (world: World, standing: number) =>
  world.patrons.bands.findLastIndex((band) => band.from <= standing);

export function standingBand(world: World, standing: number): Band {
  return world.patrons.bands[bandIndex(world, standing)]!;
}

export function patronAt(world: World, port: string): Patron | undefined {
  return world.patrons.patrons.find((patron) => patron.port === port);
}

/** The lowest standing in the band of this id. */
export const bandFrom = (world: World, id: string) => world.patrons.bands.find((band) => band.id === id)!.from;

/**
 * Whether the captain stands in this band or above with the patron of a port. A privilege
 * is asked for this way each time, so it starts and stops with the standing.
 */
export function standsAt(world: World, state: GameState, port: string, band: string): boolean {
  const patron = patronAt(world, port);
  return patron !== undefined && patronState(state, patron.id).standing >= bandFrom(world, band);
}

function patronState(state: GameState, id: string): PatronState {
  const entry = state.patrons[id];
  if (entry === undefined) throw new RangeError(`No standing with a patron "${id}"`);
  return entry;
}

const yearOf = (world: World, day: number) => fromDayNumber(day, world.config.startDate).year;

/** Standing with every patron as it is on `day`, before anything has been done for any. */
export function newStandings(world: World, day: number, homePort?: string): Record<string, PatronState> {
  return Object.fromEntries(
    world.patrons.patrons.map((patron) => {
      const standing = patron.port === homePort ? world.patrons.startStandingAtHomePort : 0;
      const highestBand = standingBand(world, standing).id;
      // The captain starts in the home port, which is a call on its patron.
      const lastCallDay = patron.port === homePort ? day : null;
      return [patron.id, {
        standing, highestBand, lastCallDay, giftYear: yearOf(world, day), giftsGiven: 0,
        offer: null, offerUntil: null, favoursDone: 0, greatFavoursDone: 0, favoursFailed: 0, debt: 0,
        title: false, property: [],
      }];
    }),
  );
}

/**
 * Raises each highest band held to the band of the standing, where it is lower: the bands
 * may have been retuned since a game was saved.
 */
export function raiseHighestBands(world: World, state: GameState): void {
  const { bands } = world.patrons;
  for (const entry of Object.values(state.patrons)) {
    const highest = bands.findIndex((band) => band.id === entry.highestBand);
    const present = bandIndex(world, entry.standing);
    // An unknown band is left for the invariants to report.
    if (highest >= 0 && present > highest) entry.highestBand = bands[present]!.id;
  }
}

/** Sets a patron's standing, with an event for each band passed on the way. */
function setStanding(world: World, state: GameState, patron: Patron, value: number, events: SimEvent[]): void {
  const entry = patronState(state, patron.id);
  const { bands } = world.patrons;
  const before = bandIndex(world, entry.standing);
  const after = bandIndex(world, value);
  entry.standing = value;
  const note = (type: 'bandGained' | 'bandLost', band: Band) =>
    events.push({ type, patron: patron.id, shownAs: patron.shownAs, band: band.id, bandName: band.name });
  for (let index = before + 1; index <= after; index += 1) note('bandGained', bands[index]!);
  for (let index = before; index > after; index -= 1) note('bandLost', bands[index]!);
  if (after > bands.findIndex((band) => band.id === entry.highestBand)) entry.highestBand = bands[after]!.id;
}

/** Notes a call at the patron's port, if the ship lies in one. */
export function notePatronCall(world: World, state: GameState): void {
  if (state.place.kind !== 'port') return;
  const patron = patronAt(world, state.place.port);
  if (patron !== undefined) patronState(state, patron.id).lastCallDay = dayNumber(state, world);
}

/**
 * The end of a day. Once the grace days have passed since a call, a point is lost every
 * so many days, down to the bottom of the band one under the highest ever held. A patron
 * never called on is not yet missed.
 */
export function patronsDayEnd(world: World, state: GameState, events: SimEvent[]): void {
  notePatronCall(world, state);
  const today = dayNumber(state, world);
  const { patrons, bands, absenceGraceDays, absenceDaysPerPoint } = world.patrons;
  for (const patron of patrons) {
    const entry = patronState(state, patron.id);
    if (entry.lastCallDay === null) continue;
    const beyond = today - entry.lastCallDay - absenceGraceDays;
    if (beyond <= 0 || beyond % absenceDaysPerPoint !== 0) continue;
    const highest = bands.findIndex((band) => band.id === entry.highestBand);
    const floor = bands[Math.max(0, highest - 1)]!.from;
    if (entry.standing > floor) setStanding(world, state, patron, entry.standing - 1, events);
  }
}

/**
 * A favour's effect on standing. A gain also costs the patron's rivals and helps its
 * allies, by shares of the gain; a loss (a negative `gain`) touches the patron alone.
 */
export function applyFavourStanding(world: World, state: GameState, patronId: string, gain: number): SimEvent[] {
  const { patrons, hardRivalShare, softRivalShare, allyShare } = world.patrons;
  const find = (id: string) => {
    const patron = patrons.find((entry) => entry.id === id);
    if (patron === undefined) throw new RangeError(`There is no patron "${id}"`);
    return patron;
  };
  if (!Number.isInteger(gain)) throw new RangeError(`Standing is gained in whole numbers: ${gain}`);
  const patron = find(patronId);
  const events: SimEvent[] = [];
  const move = (who: Patron, change: number) =>
    setStanding(world, state, who, clamp(patronState(state, who.id).standing + change), events);
  move(patron, gain);
  if (gain <= 0) return events;
  // Each share is rounded toward nothing before it is given or taken.
  const part = (share: number) => Math.trunc(exact(gain * share));
  for (const id of patron.hardRivals) move(find(id), -part(hardRivalShare));
  for (const id of patron.softRivals) move(find(id), -part(softRivalShare));
  for (const id of patron.allies) move(find(id), part(allyShare));
  return events;
}

/** What a house says to anything but payment while silver is owed to it. */
export const debtRefusal = (shownAs: string, debt: number) =>
  `You owe ${shownAs} ${debt} silver: nothing else will be heard until it is paid.`;

// --- Gifts ---

/** The most standing gifts can bring: the top of the band the data names. */
export function giftCeiling(world: World): number {
  const { bands, giftCeilingBand } = world.patrons;
  const next = bands[bands.findIndex((band) => band.id === giftCeilingBand) + 1];
  return next === undefined ? MOST_STANDING : next.from - 1;
}

function giftsThisYear(world: World, state: GameState, entry: PatronState): number {
  return entry.giftYear === yearOf(world, dayNumber(state, world)) ? entry.giftsGiven : 0;
}

/** Why a gift would be refused, or null if it would be taken. */
export function giftRefusal(world: World, state: GameState, patronId: string): string | null {
  const patron = world.patrons.patrons.find((entry) => entry.id === patronId);
  if (patron === undefined) return `There is no patron called "${patronId}".`;
  if (state.place.kind !== 'port' || state.place.port !== patron.port) {
    const port = world.ports.find((entry) => entry.id === patron.port)!.name;
    return `A gift to ${patron.shownAs} can be given only in ${port}.`;
  }
  const entry = patronState(state, patron.id);
  if (entry.debt > 0) return debtRefusal(patron.shownAs, entry.debt);
  if (entry.standing >= giftCeiling(world)) return `Gifts can raise your standing with ${patron.shownAs} no further.`;
  if (giftsThisYear(world, state, entry) >= world.patrons.giftsPerYear) {
    return `No more gifts to ${patron.shownAs} can be given this year.`;
  }
  if (world.patrons.giftSilver > state.silver) return 'There is not enough silver for a gift.';
  return null;
}

/** Call only when `giftRefusal` gives null. */
export function giveGift(world: World, state: GameState, patronId: string): SimEvent[] {
  const patron = world.patrons.patrons.find((entry) => entry.id === patronId)!;
  const entry = patronState(state, patronId);
  const events: SimEvent[] = [];
  entry.giftsGiven = giftsThisYear(world, state, entry) + 1;
  entry.giftYear = yearOf(world, dayNumber(state, world));
  state.silver -= world.patrons.giftSilver;
  const value = Math.min(giftCeiling(world), entry.standing + world.patrons.giftStanding);
  setStanding(world, state, patron, value, events);
  return events;
}
