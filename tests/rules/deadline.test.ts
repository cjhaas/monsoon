// What the captain may know of a favour's days, and that no screen says more.

import { describe, expect, it } from 'vitest';
import {
  dayNumber, deadlineFor, favourDeadline, favoursByDeadline, favourVoyage, offerLapse, windForecast,
  type DeadlineKind, type Errand, type Favour, type GameState, type Offer,
} from '../../src/sim';
import {
  byWords, dueWords, heldStateWords, lapseWords, offerWords, taskWords, voyageWords, whereWords,
} from '../../src/ui/audience-words';
import { dateWords } from '../../src/ui/words';
import { fixedWorld } from './fixed-data';
import { newState, travelled } from './helpers';

const world = fixedWorld();
const { stepsPerDay } = world.config;

const KINDS: [DeadlineKind, string?][] = [
  ['beforeClose'], ['thisSeason'], ['roundTrip'], ['firstArrivals', 'autumn-turn'], ['firstArrivals', 'opens:west-india'],
];
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const STARTS = [0, 45, 130, 200, 330];

const game = (seed: number): GameState =>
  Object.assign(travelled(world, newState(world, seed)), { place: { kind: 'port', port: 'calicut' } });
const onDay = (state: GameState, day: number) => Object.assign(state, { step: day * stepsPerDay });

/** Every deadline of every seed and start, with the days the game would give it. */
function* given() {
  for (const seed of SEEDS) {
    const state = game(seed);
    for (const start of STARTS) {
      for (const [deadline, follows] of KINDS) {
        const days = deadlineFor(world, onDay(state, start), { port: 'calicut' }, { deadline, follows: follows ?? null } as never);
        if (days !== null) yield { seed, state, start, errand: { ...days, deadline }, name: `seed ${seed} day ${start} ${deadline} ${follows ?? ''}` };
      }
    }
  }
}

/** The day of the change the days hang on. */
const changeDay = (errand: { deadline: DeadlineKind; firstDay: number | null; lastDay: number }) =>
  (errand.deadline === 'firstArrivals' ? errand.firstDay! : errand.lastDay + 1);

/** Day by day from the start to a little past the last day. */
function* daily() {
  for (const each of given()) {
    for (let day = each.start; day <= each.errand.lastDay + 3; day += 1) {
      yield { ...each, day, span: favourDeadline(world, onDay(each.state, day), each.errand) };
    }
  }
}

describe('what may be known of a favour’s days', () => {
  it('always holds the true days', () => {
    const wrong: string[] = [];
    for (const { errand, day, span, name } of daily()) {
      const holds = ({ earliest, latest }: { earliest: number; latest: number }, truth: number) =>
        earliest <= truth && truth <= latest;
      if (!holds(span.last, errand.lastDay) || (errand.firstDay !== null && !holds(span.first!, errand.firstDay))) {
        wrong.push(`${name}, on ${day}`);
      }
      if ((span.first === null) !== (errand.firstDay === null)) wrong.push(`${name}: a first day`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  }, 60_000);

  it('is as wide as the forecast of its turn for as long as that turn is to come', () => {
    const wrong: string[] = [];
    let wide = 0;
    for (const { state, errand, day, span, name } of daily()) {
      if (changeDay(errand) <= day) continue;
      const entry = windForecast(world, state).find((each) => each.id === errand.change)!;
      if (entry.latest > entry.earliest) wide += 1;
      if (span.last.latest - span.last.earliest !== entry.latest - entry.earliest) wrong.push(`${name}, on ${day}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wide).toBeGreaterThan(1000);
  }, 60_000);

  it('is the one true day once the turn has come', () => {
    const wrong: string[] = [];
    let past = 0;
    for (const { errand, day, span, name } of daily()) {
      if (changeDay(errand) > day) continue;
      past += 1;
      if (span.last.earliest !== errand.lastDay || span.last.latest !== errand.lastDay) wrong.push(`${name}, on ${day}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(past).toBeGreaterThan(1000);
  });

  it('never widens as the days pass', () => {
    const wrong: string[] = [];
    type Last = { name: string; earliest: number; latest: number };
    let before = null as Last | null;
    for (const { span, day, name } of daily()) {
      if (before?.name === name && (span.last.earliest < before.earliest || span.last.latest > before.latest)) {
        wrong.push(`${name}, on ${day}`);
      }
      before = { name, ...span.last };
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('tells the last day to accept only when it is the last day the offer stands', () => {
    const state = game(1);
    state.patrons['calicut']!.offerUntil = 30;
    expect(offerLapse(state, { patron: 'calicut', acceptBy: 29 })).toBe(29);
    expect(offerLapse(state, { patron: 'calicut', acceptBy: 28 })).toBeNull();
  });

  it('puts the favour that may be due soonest first', () => {
    const state = game(1);
    const held = (id: number, deadline: DeadlineKind) => ({
      id, acceptedDay: 0, patron: 'calicut', kind: 'stayAway', port: 'cochin', great: false, deadline,
      ...deadlineFor(world, state, { port: 'calicut' }, { deadline } as never)!,
    }) as Favour;
    state.favours = [held(1, 'roundTrip'), held(2, 'beforeClose'), held(3, 'thisSeason')];
    const order = favoursByDeadline(world, state).map(({ due }) => due.last.earliest);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(favoursByDeadline(world, state)[0]!.favour.id).toBe(3);
  });
});

const JOBS = [
  { kind: 'deliver', good: 'rice', units: 2, payment: 500 },
  { kind: 'houseGoods', good: 'pepper', units: 4, sum: 400 },
  { kind: 'envoy', port: 'colombo', payment: 400 },
  { kind: 'stayAway', port: 'cochin' },
] as const;

it('no screen’s words name a true day while its turn is still to come', () => {
  const leaks: string[] = [];
  const seen = new Set<string>();
  let looked = 0;
  for (const { state, start, errand: days, name } of given()) {
    onDay(state, start);
    const span = favourDeadline(world, state, days);
    // Only where the true day lies strictly inside, so that it is not an end by chance.
    const inside = (of: { earliest: number; latest: number }, truth: number) => of.earliest < truth && truth < of.latest;
    if (!inside(span.last, days.lastDay)) continue;
    const ends = [span.last, ...(span.first === null ? [] : [span.first])].flatMap((of) => [of.earliest, of.latest]);
    // A day to accept by that hangs on the true days: before the offer's stand is out.
    const until = dayNumber(state, world) + world.patrons.offerStandsDays;
    let acceptBy = until - 4;
    while (ends.includes(acceptBy)) acceptBy -= 1;
    state.patrons['calicut']!.offerUntil = until;
    const secret = [days.lastDay, days.firstDay, acceptBy]
      .filter((day): day is number => day !== null && !ends.includes(day));
    for (const job of JOBS) {
      const errand = { ...job, ...days, patron: 'calicut', great: false } as Errand;
      const offer = { ...errand, acceptBy } as Offer;
      const favour = { ...errand, id: 1, acceptedDay: start, party: 'aboard', calledElsewhere: false } as unknown as Favour;
      // The list\u2019s line with something still to do and with nothing, from the port and from another.
      const listed = [false, true].flatMap((done) => ['calicut', 'colombo'].map((port) => {
        const at = Object.assign(structuredClone(state), { place: { kind: 'port', port } }) as GameState;
        if (done) Object.assign(at, { cargo: { ...at.cargo, rice: 2 }, cargoFrom: { ...at.cargoFrom, rice: { colombo: 2 } } });
        const held = { ...favour, calledElsewhere: done } as Favour;
        const voyage = favourVoyage(world, at, held);
        return `${voyageWords(world, at, held, voyage)?.text ?? ''} ${whereWords(world, held, voyage) ?? ''}`;
      }));
      const said = [
        byWords(world, state, errand), ...offerWords(world, state, offer), lapseWords(state, offer) ?? '',
        taskWords(world, favour), heldStateWords(world, state, favour, 'calicut'),
        ...listed,
        dueWords(world, 1, 'the Shahbandar of Calicut', span.last),
      ].join('\n');
      looked += 1;
      seen.add(`${job.kind} ${days.deadline}`);
      for (const day of secret) {
        if (new RegExp(`(?<!\\d)${dateWords(world, day)}`).test(said)) leaks.push(`${name} ${job.kind}: ${dateWords(world, day)}`);
      }
      // Nor the true count of days left, as a figure of its own.
      if (new RegExp(`(?<!to |\\d)${days.lastDay - start} days? left`).test(said)) leaks.push(`${name} ${job.kind}: days left`);
    }
  }
  expect(leaks.slice(0, 5)).toEqual([]);
  expect(seen.size).toBe(JOBS.length * 4);
  expect(looked).toBeGreaterThan(500);
}, 60_000);
