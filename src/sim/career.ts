// The length of a career: the captain's age, retirement, and the reckoning of a life.

import { DAYS_PER_YEAR, fromDayNumber } from './calendar.ts';
import type { SimEvent } from './events.ts';
import { standingBand } from './patrons.ts';
import { PROPERTY_TIERS, type PropertyRow, type PropertyTier } from './patrons-schema.ts';
import { dayNumber, type GameState } from './state.ts';
import type { World } from './world.ts';

export const RETIRED_REFUSAL = 'The captain has retired.';
export const CAREER_OVER_REFUSAL = 'The captain\u2019s sailing days are over; it is time to retire.';

/** A year older on each anniversary of the first day. */
export function captainAge(world: World, state: GameState): number {
  return world.career.startAge + Math.floor(dayNumber(state, world) / DAYS_PER_YEAR);
}

export function calendarYear(world: World, day: number): number {
  return fromDayNumber(day, world.config.startDate).year;
}

/** Whether the last year of the career has gone by. */
export function careerOver(world: World, state: GameState): boolean {
  return calendarYear(world, dayNumber(state, world)) > world.career.careerLastYear;
}

/** Whether this is the last year of the career. */
export function lastCareerYear(world: World, state: GameState): boolean {
  return calendarYear(world, dayNumber(state, world)) === world.career.careerLastYear;
}

/** Call on reaching a port from the sea. */
export function noteVoyage(state: GameState): void {
  if (state.place.kind !== 'port') return;
  state.voyages += 1;
  if (!state.portsCalled.includes(state.place.port)) state.portsCalled.push(state.place.port);
}

export function retireRefusal(state: GameState): string | null {
  if (state.retired !== null) return RETIRED_REFUSAL;
  if (state.place.kind === 'settlement') return 'You can retire only in a city, not at a settlement.';
  if (state.place.kind !== 'port') return 'The ship is at sea: you can retire only in port.';
  return null;
}

/**
 * Call only when `retireRefusal` gives null. Takes no time. Every favour held ends with no
 * loss of standing and nothing paid; a house's goods stay aboard and their sum is owed to it.
 */
export function retire(world: World, state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  for (const favour of state.favours) {
    if (favour.kind !== 'houseGoods') continue;
    const { id, shownAs } = world.patrons.patrons.find((patron) => patron.id === favour.patron)!;
    state.patrons[id]!.debt += favour.sum;
    events.push({ type: 'debtBegun', patron: id, shownAs, silver: favour.sum });
  }
  state.favours = [];
  for (const entry of Object.values(state.patrons)) entry.offer = null;
  state.course = null;
  state.heading = null;
  state.retired = { day: dayNumber(state, world) };
  events.push({ type: 'retired' });
  return events;
}

// --- The life summary ---

export interface FavourCounts {
  done: number;
  great: number;
  failed: number;
}

export interface PropertyHeld extends Omit<PropertyRow, 'price'> {
  /** The day it was bought. */
  day: number;
}

export interface PatronSummary {
  id: string;
  shownAs: string;
  band: { id: string; name: string };
  /** The title's name, or null if none is held. */
  title: string | null;
  properties: PropertyHeld[];
  favours: FavourCounts;
  debt: number;
}

export interface LifeSummary {
  retired: boolean;
  startDay: number;
  /** The day of retirement, or today. */
  endDay: number;
  yearsAtSea: { years: number; days: number };
  age: number;
  portsCalled: number;
  portsInAll: number;
  voyages: number;
  favours: FavourCounts;
  patrons: PatronSummary[];
  silver: number;
  /** Owed to houses, and in unpaid wages and port charges. */
  debts: number;
  /** Silver less debts; it may be below nothing. */
  worth: number;
  yearlyYield: number;
  home: (PropertyHeld & { patron: string; shownAs: string }) | null;
  score: number;
  closingLine: string;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The life so far, or as it ended. The ship, cargo and supplies count for nothing. */
export function lifeSummary(world: World, state: GameState): LifeSummary {
  const endDay = state.retired?.day ?? dayNumber(state, world);
  const tierRank = (tier: PropertyTier) => PROPERTY_TIERS.indexOf(tier);
  let home: LifeSummary['home'] = null;
  let prestige = 0;
  const patrons = world.patrons.patrons.map((patron): PatronSummary => {
    const entry = state.patrons[patron.id]!;
    const { id, name } = standingBand(world, entry.standing);
    // In the order of the tiers, whatever the order they were bought in.
    const properties = patron.properties.flatMap(({ price: _, ...row }): PropertyHeld[] => {
      const held = entry.property.find((each) => each.tier === row.tier);
      return held === undefined ? [] : [{ ...row, day: held.day }];
    });
    for (const property of properties) {
      prestige += property.prestige;
      // Equal prestige goes to the later tier, then to the patron named first in the data.
      if (
        home === null || property.prestige > home.prestige
        || (property.prestige === home.prestige && tierRank(property.tier) > tierRank(home.tier))
      ) {
        home = { ...property, patron: patron.id, shownAs: patron.shownAs };
      }
    }
    if (entry.title) prestige += patron.title.prestige;
    return {
      id: patron.id,
      shownAs: patron.shownAs,
      band: { id, name },
      title: entry.title ? patron.title.name : null,
      properties,
      favours: { done: entry.favoursDone, great: entry.greatFavoursDone, failed: entry.favoursFailed },
      debt: entry.debt,
    };
  });
  const debts = state.owed + sum(patrons.map((patron) => patron.debt));
  const worth = state.silver - debts;
  const { silverPerPoint, silverPointsMax, closingLines } = world.career;
  const score = prestige + Math.min(silverPointsMax, Math.max(0, Math.floor(worth / silverPerPoint)));
  return {
    retired: state.retired !== null,
    startDay: 0,
    endDay,
    yearsAtSea: { years: Math.floor(endDay / DAYS_PER_YEAR), days: endDay % DAYS_PER_YEAR },
    age: world.career.startAge + Math.floor(endDay / DAYS_PER_YEAR),
    portsCalled: state.portsCalled.length,
    portsInAll: world.ports.length,
    voyages: state.voyages,
    favours: {
      done: sum(patrons.map((patron) => patron.favours.done)),
      great: sum(patrons.map((patron) => patron.favours.great)),
      failed: sum(patrons.map((patron) => patron.favours.failed)),
    },
    patrons,
    silver: state.silver,
    debts,
    worth,
    yearlyYield: sum(patrons.flatMap((patron) => patron.properties.map((property) => property.yield))),
    home,
    score,
    closingLine: closingLines.findLast((row) => row.fromScore <= score)!.line,
  };
}

/** What retiring today would bring, with nothing changed. */
export interface RetirementForecast {
  summary: LifeSummary;
  /** How many favours would be given up. */
  favoursGivenUp: number;
  /** The sums of houses\u2019 goods that would become debts. */
  newDebts: { shownAs: string; silver: number }[];
}

/** Call only when `retireRefusal` gives null. */
export function retirementForecast(world: World, state: GameState): RetirementForecast {
  const after = structuredClone(state);
  const newDebts = retire(world, after).flatMap((event) =>
    event.type === 'debtBegun' ? [{ shownAs: event.shownAs, silver: event.silver }] : []);
  return { summary: { ...lifeSummary(world, after), retired: false }, favoursGivenUp: state.favours.length, newDebts };
}
