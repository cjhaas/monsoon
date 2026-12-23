// What the captain may know of a favour's days. The days kept in a favour or an offer are
// true ones, hung on changes of the wind that can only be forecast, so no screen reads them:
// it asks here. A day is given as a span until the change it hangs on has come.

import type { Errand, Favour, Offer } from './favours.ts';
import { windForecast } from './harbour.ts';
import { dayNumber, type GameState } from './state.ts';
import type { World } from './world.ts';

/** A day somewhere from `earliest` to `latest`; the two are equal once it is known. */
export interface DaySpan {
  earliest: number;
  latest: number;
}

export interface FavourDeadline {
  /** The first day it can be finished, or null if any day up to the last will do. */
  first: DaySpan | null;
  last: DaySpan;
}

type Days = Pick<Errand, 'deadline' | 'change' | 'firstDay' | 'lastDay'>;

/**
 * Worked from the wind forecast for the change the days hang on. Once that change has come
 * its day is no secret. No coast's date is fixed: each closing and opening moves with a turn
 * and is forecast like one.
 */
export function favourDeadline(world: World, state: GameState, errand: Days): FavourDeadline {
  const today = dayNumber(state, world);
  const arrivals = errand.deadline === 'firstArrivals';
  // First arrivals count from the change; the rest end the day before it.
  const change = arrivals ? errand.firstDay! : errand.lastDay + 1;
  let span: DaySpan = { earliest: change, latest: change };
  if (change > today) {
    const { earliest, latest } = windForecast(world, state).find((entry) => entry.id === errand.change)!;
    span = { earliest, latest };
  }
  // How far the last day lies from the change is a rule, and no secret.
  const after = errand.lastDay - change;
  return {
    first: arrivals ? span : null,
    last: { earliest: span.earliest + after, latest: span.latest + after },
  };
}

/**
 * The last day to accept an offer, where the captain could count it for himself: the last day
 * the house's offer stands. An earlier one hangs on the true days, and is not told: null.
 */
export function offerLapse(state: GameState, offer: Pick<Offer, 'patron' | 'acceptBy'>): number | null {
  const until = state.patrons[offer.patron]?.offerUntil ?? null;
  return until !== null && offer.acceptBy === until - 1 ? offer.acceptBy : null;
}

/** The favours held, the one that may be due soonest first. */
export function favoursByDeadline(world: World, state: GameState): { favour: Favour; due: FavourDeadline }[] {
  return state.favours
    .map((favour) => ({ favour, due: favourDeadline(world, state, favour) }))
    .sort((a, b) => a.due.last.earliest - b.due.last.earliest || a.due.last.latest - b.due.last.latest
      || a.favour.id - b.favour.id);
}
