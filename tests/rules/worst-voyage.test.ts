// The longer figure of days: what a voyage would take at the worst the captain can know, and
// what the chart and the market say of it.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  dispatch, estimateVoyage, fromDayNumber, hashState, toDayNumber, turnDays, turnShifts, usualDay, voyageAtWorst, windForecast,
  type AtWorst, type GameState,
} from '../../src/sim';
import { HELP } from '../../src/ui/help';
import { chartSupplyWarning, chartWorstWords, eventWords, marketVoyageWords } from '../../src/ui/sailing-words';
import { dateWords } from '../../src/ui/words';
import { fixedWorld } from './fixed-data';
import { newState, travelled } from './helpers';

const world = fixedWorld();
const { stepsPerDay, startDate } = world.config;
const LIMIT = 60_000;

const day = (month: number, date: number, year = 1481) => toDayNumber({ year, month, day: date }, startDate);
const to = (port: string) => ({ kind: 'port', port }) as const;

function inPort(port: string, today: number, seed = 1): GameState {
  const state = travelled(world, newState(world, seed));
  state.place = to(port);
  state.step = today * stepsPerDay;
  state.food = state.water = 1_000_000;
  return state;
}

/** The usual figure and the worst, for a voyage from where the ship lies. */
function figures(state: GameState, port: string): { usual: number; worst: AtWorst } {
  const estimate = estimateVoyage(world, state, to(port));
  if (!estimate.ok) throw new Error(estimate.reason);
  return { usual: estimate.days, worst: voyageAtWorst(world, state, estimate.route) };
}

const springOf = (state: GameState) => windForecast(world, state).find((entry) => entry.id === 'spring-turn')!;

/** The days the voyage truly takes in this game, the ship kept as she is. */
function sailed(state: GameState, port: string): number {
  const run = structuredClone(state);
  if (!dispatch(run, { type: 'setCourse', destination: to(port) }, world).ok) throw new Error('no course');
  let steps = 0;
  while (run.course !== null) {
    run.food = run.water = 1_000_000;
    run.ship.hull = state.ship.hull;
    const result = dispatch(run, { type: 'advanceTime', steps: 1 }, world);
    if (!result.ok || (steps += result.steps) > 1500 * stepsPerDay) throw new Error('the voyage never ends');
  }
  return steps / stepsPerDay;
}

describe('the days of a voyage at the worst the captain can know', () => {
  it('are the usual figure for a voyage no coming turn can touch, for all its 60 days of reach', () => {
    const state = inPort('calicut', day(1, 1));
    const { usual, worst } = figures(state, 'goa');
    expect(world.wind.taperDays).toBe(60);
    expect(state.step / stepsPerDay + usual).toBeLessThan(usualDay(world, 1481, world.wind.turns.spring) - 60);
    expect(worst).toEqual({ days: usual, turn: null });
  }, LIMIT);

  it('are longer where an early turn slows the winds before the earliest day it may come', () => {
    const state = inPort('colombo', day(2, 16, 1501), 160);
    const { usual, worst } = figures(state, 'goa');
    expect(state.step / stepsPerDay + worst.days).toBeLessThan(springOf(state).earliest);
    expect(worst.days).toBeGreaterThan(usual + 5);
    expect(worst.turn).toMatchObject({ id: 'spring-turn', end: 'early' });
  }, LIMIT);

  it('are, across the forecast span, the voyage sailed with the turn at the worse end of it', () => {
    // A year whose spring turn comes early, so that the forecast holds early days.
    let asking = 1;
    while (turnShifts(world, asking, 1481).spring > -10) asking += 1;
    const state = inPort('calicut', day(2, 24), asking);
    const { usual, worst } = figures(state, 'aden');
    const span = springOf(state);
    expect(state.step / stepsPerDay + usual).toBeGreaterThanOrEqual(span.earliest);
    expect(worst.days).toBeGreaterThan(usual);
    // By hand: a game in which the spring turn truly falls on each end, sailed day by day.
    const byHand = [span.earliest, span.latest].map((end) => {
      const shift = end - usualDay(world, 1481, world.wind.turns.spring);
      let seed = 1;
      while (turnShifts(world, seed, 1481).spring !== shift) seed += 1;
      return sailed(inPort('calicut', day(2, 24), seed), 'aden');
    });
    const longest = Math.max(...byHand);
    expect(worst.days).toBeLessThanOrEqual(longest);
    // The estimate goes in coarser steps than the ship sails by: they differ by part of a day.
    expect(worst.days).toBeGreaterThan(longest - 2 / world.config.reckoningStepsPerDay);
    expect(worst.turn).toEqual({
      id: 'spring-turn', end: byHand[0]! >= byHand[1]! ? 'early' : 'late', earliest: span.earliest, latest: span.latest,
    });
  }, LIMIT);

  it('take in a turn that only the slower voyage would meet', () => {
    // The large merchantman, leaving Kilwa for Muscat late in the year: by the usual winds she
    // is in before the spring turn can reach her, and slowed by the autumn turn she is not.
    const state = inPort('kilwa', day(10, 8, 1507), 7807);
    const big = world.ships.find((type) => type.id === 'gujarati-merchantman')!;
    state.ship = { type: big.id, hull: big.sturdiness, crew: big.crewNeeded };
    const { usual, worst } = figures(state, 'muscat');
    const reach = usualDay(world, 1508, world.wind.turns.spring) - world.wind.taperDays;
    expect(state.step / stepsPerDay + usual).toBeLessThan(reach);
    expect(state.step / stepsPerDay + worst.days).toBeGreaterThan(reach);
    // 137.9 days with the autumn turn alone, 139.2 with the spring turn taken in as well.
    expect(worst.days).toBeGreaterThan(139);
  }, LIMIT);

  it('are taken from the latest day forecast where that is the worse one', () => {
    const state = inPort('calicut', day(9, 12, 1485), 5417);
    const { usual, worst } = figures(state, 'kilwa');
    expect(worst.days).toBeGreaterThan(usual + 10);
    expect(worst.turn).toMatchObject({ id: 'autumn-turn', end: 'late' });
  }, LIMIT);

  it('are never fewer than by the usual winds, and reckoning them changes nothing', () => {
    const ports = world.ports.map((port) => port.id);
    let voyages = 0;
    fc.assert(
      fc.property(
        fc.constantFrom(...ports), fc.constantFrom(...ports), fc.integer({ min: 30, max: 365 * 30 }),
        fc.integer({ min: 1, max: 500 }),
        (from, port, today, seed) => {
          const state = inPort(from, today, seed);
          const estimate = estimateVoyage(world, state, to(port));
          fc.pre(estimate.ok);
          if (!estimate.ok) return;
          const before = hashState(state);
          expect(voyageAtWorst(world, state, estimate.route).days).toBeGreaterThanOrEqual(estimate.days);
          expect(hashState(state)).toBe(before);
          voyages += 1;
        },
      ),
      { numRuns: 200, seed: 11 },
    );
    expect(voyages).toBe(200);
  }, LIMIT);

  it('are the same whatever the true day of the turn, when the forecast is the same', () => {
    const today = day(2, 24);
    const seen = new Map<string, number>();
    let pair: [number, number] | undefined;
    for (let seed = 1; seed < 2000 && pair === undefined; seed += 1) {
      const { earliest, latest } = springOf(inPort('calicut', today, seed));
      const key = `${earliest} ${latest}`;
      const other = seen.get(key);
      if (other === undefined) seen.set(key, seed);
      else if (
        turnDays(world, other, 1481).spring !== turnDays(world, seed, 1481).spring
        && figures(inPort('calicut', today, seed), 'aden').worst.turn !== null
      ) pair = [other, seed];
    }
    expect(pair).toBeDefined();
    const [one, two] = pair!.map((seed) => figures(inPort('calicut', today, seed), 'aden'));
    expect(one!.worst.turn).not.toBeNull();
    expect(one).toEqual(two);
  }, LIMIT);

  it('are never told with the true day of the turn, on the chart or in the market', () => {
    const today = day(2, 24);
    let tried = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const state = inPort('calicut', today, seed);
      const span = springOf(state);
      const truth = turnDays(world, seed, 1481).spring;
      // Only where the true day lies strictly inside, so that it is not an end by chance.
      if (truth <= span.earliest || truth >= span.latest) continue;
      const { usual, worst } = figures(state, 'aden');
      const said = `${chartWorstWords(world, usual, worst)} ${marketVoyageWords(world, 'Aden', usual, worst)}`;
      if (!said.includes('spring turn')) continue;
      // "3 and 19 March 1481" says no more of its first day than tells the two apart.
      const [date, month] = dateWords(world, truth).split(' ');
      expect(said).not.toMatch(new RegExp(`(?<!\\d)${date} (and|${month})`));
      tried += 1;
    }
    expect(tried).toBeGreaterThan(20);
  }, LIMIT);
});

describe('what is said of the longer figure', () => {
  const span = { earliest: day(3, 22), latest: day(4, 7) };
  const at = (days: number, end: 'early' | 'late' = 'early', ends = span): AtWorst => ({ days, turn: { id: 'spring-turn', end, ...ends } });

  it('is nothing on the chart below the days the data names, and a second figure from there', () => {
    const { estimateWarnDays } = world.harbour;
    expect(estimateWarnDays).toBe(5);
    expect(chartWorstWords(world, 40, at(44))).toBe('');
    expect(chartWorstWords(world, 40, at(45))).toBe(
      '. The spring turn is expected between 22 March and 7 April 1481; if it comes early, as many as 45 days.',
    );
    expect(chartWorstWords(world, 40, { days: 40, turn: null })).toBe('');
    expect(chartWorstWords(world, 40, at(120, 'late'))).toContain('if it comes late, as many as 120 days.');
    expect(chartWorstWords(world, 40, at(Infinity))).toContain('if it comes early, far longer.');
    expect(chartWorstWords(world, 40, at(90, 'early', { earliest: span.earliest, latest: span.earliest }))).toBe(
      '. The spring turn is expected on 22 March 1481; the voyage may take as many as 90 days.',
    );
  }, LIMIT);

  it('warns of the stores by the usual figure where they fall short of it', () => {
    expect(chartSupplyWarning(world, 33, at(79), 30, 30)).toBe('⚠ Not enough food or water for this voyage');
    expect(chartSupplyWarning(world, 33, at(79), 90, 30)).toBe('⚠ Not enough water for this voyage');
    expect(chartSupplyWarning(world, 33, { days: 33, turn: null }, 30, 90)).toBe('⚠ Not enough food for this voyage');
  }, LIMIT);

  it('warns that the stores cover the usual days but not the longer figure shown', () => {
    expect(chartSupplyWarning(world, 32.7, at(78.2), 40, 40)).toBe(
      '⚠ Stores enough for the usual 33 days, but not enough food or water for 79 days',
    );
    expect(chartSupplyWarning(world, 33, at(79), 79, 40)).toBe('⚠ Stores enough for the usual 33 days, but not enough water for 79 days');
    expect(chartSupplyWarning(world, 33, at(Infinity), 40, 400)).toBe(
      '⚠ Stores enough for the usual 33 days, but not enough food or water if it takes far longer',
    );
    expect(chartSupplyWarning(world, 33, at(79), 79, 79)).toBeNull();
    // A figure too little over the usual one to be shown is not warned of either.
    expect(chartSupplyWarning(world, 33, at(37), 34, 34)).toBeNull();
  }, LIMIT);

  it('is one line in the market, with the longer figure only from the same number of days', () => {
    expect(marketVoyageWords(world, 'Aden', 41.2, at(45.5))).toBe('The voyage to Aden: about 42 days by the usual winds.');
    expect(marketVoyageWords(world, 'Aden', 41.2, at(120))).toBe(
      'The voyage to Aden: about 42 days by the usual winds, as many as 120 if the spring turn comes early.',
    );
    expect(marketVoyageWords(world, 'Aden', 41.2, at(Infinity, 'late'))).toBe(
      'The voyage to Aden: about 42 days by the usual winds, far longer if the spring turn comes late.',
    );
  }, LIMIT);

  it('is explained in the help on the chart', () => {
    const note = HELP.find((group) => group.group === 'On the chart')!.note!;
    expect(note).toContain('usual winds');
    expect(note).toContain('longer figure');
  }, LIMIT);
});

describe('silver in the news', () => {
  it('has its thousands marked', () => {
    const patron = { patron: 'aden', shownAs: 'the Emir of Aden', favour: 1 };
    const lines = ([
      { type: 'wagesUnpaid', owed: 8004 }, { type: 'stakeGiven', silver: 8004, settled: 0 },
      { type: 'favourDone', ...patron, payment: 8004 }, { type: 'favourDone', ...patron, paid: 8004 },
      { type: 'replyDelivered', ...patron, payment: 8004 }, { type: 'goodsAboard', ...patron, good: 'ivory', units: 4, sum: 8004 },
      { type: 'debtBegun', ...patron, silver: 8004 }, { type: 'debtPaid', ...patron, silver: 8004 },
      { type: 'audience', ...patron, offer: null, debt: 8004 },
    ] as const).map((event) => eventWords(event as never).text);
    lines.push(eventWords({ type: 'wagesUnpaid', owed: 8004 } as never, 3).text);
    for (const line of lines) expect(line).toContain('8,004 silver');
  }, LIMIT);
});
