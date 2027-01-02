// Age, retirement, the end of the last year and the life summary.

import { describe, expect, it } from 'vitest';
import {
  buildWorld, captainAge, careerOver, checkInvariants, dispatch, fromDayNumber, fromSave, hashState, legalCommands,
  lastCareerYear, lifeSummary, readSummary, retirementForecast, SAVE_VERSION, standingBand, toDayNumber, toSave,
  yieldDayEnd,
  type Command, type Favour, type GameState, type PropertyTier, type SimEvent, type World,
} from '../../src/sim';
import { autosaveDue } from '../../src/ui/autosave';
import { eventWords } from '../../src/ui/sailing-words';
import { newState, rawData, travelled } from './helpers';
import { fixedCareer, fixedWorld } from './fixed-data';

const world = fixedWorld();
const { stepsPerDay, startDate } = world.config;
const on = (year: number, month: number, day: number) => toDayNumber({ year, month, day }, startDate);
const LAST = on(1520, 12, 31);
const OVER = 'The captain\u2019s sailing days are over; it is time to retire.';
const RETIRED = 'The captain has retired.';

const at = (port: string) => ({ kind: 'port', port }) as const;
const today = (state: GameState) => Math.floor(state.step / stepsPerDay);
const patronIds = world.patrons.patrons.map((patron) => patron.id);
const types = (state: GameState) => [...new Set(legalCommands(state, world).map((command) => command.type))];

function stand(state: GameState, id: string, standing: number): void {
  Object.assign(state.patrons[id]!, { standing, highestBand: standingBand(world, standing).id });
}

function game(port = 'calicut', day = 0): GameState {
  return Object.assign(travelled(world, newState(world, 1)), { place: at(port), step: day * stepsPerDay, silver: 100_000 });
}

function accepted(state: GameState, command: Command, w = world): SimEvent[] {
  const result = dispatch(state, command, w);
  if (!result.ok) throw new Error(result.reason);
  expect(checkInvariants(w, state)).toEqual([]);
  return result.events;
}

function refused(state: GameState, command: unknown, w = world): string {
  const before = hashState(state);
  const result = dispatch(state, command, w);
  if (result.ok) throw new Error('the command was done');
  expect(hashState(state)).toBe(before);
  return result.reason;
}

/** One of every command there is. */
const EVERY: Command[] = [
  { type: 'advanceTime', steps: 1 }, { type: 'setCourse', destination: at('aden') }, { type: 'clearCourse' },
  { type: 'steer', heading: 90 },
  { type: 'hireCrew', count: 1 }, { type: 'dismissCrew', count: 1 }, { type: 'buySupplies', food: 1, water: 1 }, { type: 'putAshore', days: 1 },
  { type: 'buy', good: 'rice', quantity: 1 }, { type: 'sell', good: 'rice', quantity: 1 }, { type: 'sleep' },
  { type: 'waitForWind', change: 'spring-turn' }, { type: 'repair', points: 1 }, { type: 'buyShip', ship: 'mtepe' },
  { type: 'giveGift', patron: 'calicut' }, { type: 'askAudience' }, { type: 'acceptFavour' }, { type: 'declineFavour' },
  { type: 'completeFavour', favour: 1 }, { type: 'payDebt', patron: 'calicut' },
  { type: 'buyProperty', patron: 'calicut', tier: 'house' }, { type: 'retire' },
];

const terms = { acceptedDay: 0, firstDay: null, lastDay: 100_000, deadline: 'thisSeason', change: 'spring-turn', great: false } as const;

/** One favour of each kind, and an offer standing. */
function burdened(day = on(1485, 3, 1)): GameState {
  const state = game('calicut', day);
  state.favours = [
    { ...terms, id: 1, patron: 'aden', kind: 'deliver', good: 'rice', units: 2, payment: 100 },
    { ...terms, id: 2, patron: 'calicut', kind: 'houseGoods', good: 'pepper', units: 4, sum: 368, calledElsewhere: true },
    { ...terms, id: 3, patron: 'kilwa', kind: 'envoy', port: 'mombasa', payment: 400, party: 'aboard' },
    { ...terms, id: 4, patron: 'mombasa', kind: 'stayAway', port: 'malindi' },
  ] satisfies Favour[];
  state.nextFavourId = 5;
  state.cargo['pepper'] = 4;
  state.cargoFrom['pepper'] = { calicut: 4 };
  Object.assign(state.patrons['cochin']!, {
    offer: { ...terms, patron: 'cochin', kind: 'deliver', good: 'rice', units: 2, payment: 100, acceptedDay: undefined, acceptBy: day },
    offerUntil: day + 10,
  });
  delete (state.patrons['cochin']!.offer as unknown as Record<string, unknown>)['acceptedDay'];
  expect(checkInvariants(world, state)).toEqual([]);
  return state;
}

describe('age', () => {
  it.each([
    [0, 20], [364, 20], [365, 21], [729, 21], [730, 22], [LAST, 60],
  ])('on day %i is %i', (day, age) => {
    expect(captainAge(world, game('calicut', day))).toBe(age);
  });

  it('turns on the same calendar day each year', () => {
    expect(fromDayNumber(365, startDate)).toEqual({ year: 1481, month: 11, day: 1 });
    expect(captainAge(world, game('calicut', on(1500, 10, 31)))).toBe(39);
    expect(captainAge(world, game('calicut', on(1500, 11, 1)))).toBe(40);
  });
});

describe('retiring', () => {
  it('is legal in every port and never at sea', () => {
    for (const { id } of world.ports) {
      const state = game(id);
      expect(types(state), id).toContain('retire');
      accepted(state, { type: 'retire' });
    }
    const state = game();
    accepted(state, { type: 'setCourse', destination: at('aden') });
    expect(types(state)).toContain('retire');
    accepted(state, { type: 'advanceTime', steps: 4 });
    expect(types(state)).not.toContain('retire');
    expect(refused(state, { type: 'retire' })).toBe('The ship is at sea: you can retire only in port.');
  });

  it('takes no time, drops any course and marks the day', () => {
    const state = game('aden', 40);
    accepted(state, { type: 'setCourse', destination: at('goa') });
    expect(accepted(state, { type: 'retire' })).toEqual([{ type: 'retired' }]);
    expect([state.step, state.retired, state.course]).toEqual([40 * stepsPerDay, { day: 40 }, null]);
  });

  it('ends every favour with nothing lost or paid, owes the house its sum and withdraws the offer', () => {
    const state = burdened();
    const before = structuredClone(state);
    expect(accepted(state, { type: 'retire' })).toEqual([
      { type: 'debtBegun', patron: 'calicut', shownAs: 'the Shahbandar of Calicut', silver: 368 },
      { type: 'retired' },
    ]);
    expect(state.favours).toEqual([]);
    expect(state.silver).toBe(before.silver);
    expect(state.cargo).toEqual(before.cargo);
    for (const id of patronIds) {
      const entry = state.patrons[id]!;
      const was = before.patrons[id]!;
      expect([entry.standing, entry.favoursFailed, entry.favoursDone, entry.offer], id)
        .toEqual([was.standing, was.favoursFailed, was.favoursDone, null]);
      expect(entry.debt, id).toBe(id === 'calicut' ? 368 : 0);
    }
    expect(lifeSummary(world, state).debts).toBe(368);
  });

  it('refuses every command afterwards, with none listed', () => {
    const state = game();
    accepted(state, { type: 'retire' });
    expect(legalCommands(state, world)).toEqual([]);
    for (const command of EVERY) expect(refused(state, command), command.type).toBe(RETIRED);
  });

  it('has a line in what happened, and is saved at once', () => {
    expect(eventWords({ type: 'retired' })).toEqual({ text: 'You have retired from the sea', loss: false });
    const question = { reason: 'command', changed: true, daysSince: 0, everyDays: 30 } as const;
    expect(autosaveDue({ ...question, events: [{ type: 'retired' }] })).toBe(true);
    expect(autosaveDue({ ...question, events: [] })).toBe(false);
  });
});

describe('after the last year', () => {
  it('begins on 1 January', () => {
    expect(careerOver(world, game('calicut', LAST))).toBe(false);
    expect(careerOver(world, game('calicut', LAST + 1))).toBe(true);
    const later = { ...world, career: { ...world.career, careerLastYear: 1521 } };
    expect(careerOver(later, game('calicut', LAST + 1))).toBe(false);
  });

  it('leaves nothing in port but to retire', () => {
    const state = game('calicut', LAST);
    expect(types(state).length).toBeGreaterThan(5);
    accepted(state, { type: 'sleep' });
    expect(legalCommands(state, world)).toEqual([{ type: 'retire' }]);
    for (const command of EVERY.filter((each) => each.type !== 'retire')) {
      expect(refused(state, command), command.type).toBe(OVER);
    }
    accepted(state, { type: 'retire' });
  });

  it('lets a ship at sea sail on to port, and there stops', () => {
    const state = game('calicut', on(1520, 12, 30));
    Object.assign(state, { food: 900, water: 900 });
    accepted(state, { type: 'setCourse', destination: at('aden') });
    accepted(state, { type: 'advanceTime', steps: 4 * stepsPerDay });
    expect(careerOver(world, state) && state.place.kind).toBe('sea');
    expect(types(state).sort()).toEqual(['advanceTime', 'clearCourse', 'setCourse']);
    accepted(state, { type: 'clearCourse' });
    accepted(state, { type: 'advanceTime', steps: stepsPerDay });
    accepted(state, { type: 'setCourse', destination: at('goa') });
    while (state.place.kind === 'sea') accepted(state, { type: 'advanceTime', steps: 40 });
    expect(legalCommands(state, world)).toEqual([{ type: 'retire' }]);
  });

  it('brings a starving ship in all the same', () => {
    const state = game('calicut', LAST);
    Object.assign(state, { food: 0, water: 0 });
    accepted(state, { type: 'setCourse', destination: at('mombasa') });
    for (let i = 0; i < 2000 && state.place.kind === 'sea' || i === 0; i += 1) {
      accepted(state, { type: 'advanceTime', steps: stepsPerDay });
    }
    expect(state.place).toEqual(at('mombasa'));
    expect(state.ship.crew).toBe(world.upkeep.minimumCrew);
  });

  it('pays no more yield, nor any to the retired', () => {
    const state = game('goa', LAST);
    state.patrons['kilwa']!.property = [{ tier: 'house', day: 0 }];
    expect(accepted(state, { type: 'sleep' }).map((event) => event.type)).not.toContain('yieldPaid');
    const paid = (s: GameState) => {
      const events: SimEvent[] = [];
      yieldDayEnd(world, s, events);
      return events.length;
    };
    const lastPayment = Object.assign(structuredClone(state), { step: on(1520, 1, 1) * stepsPerDay });
    expect(paid(structuredClone(lastPayment))).toBe(1);
    lastPayment.retired = { day: today(lastPayment) };
    expect(paid(lastPayment)).toBe(0);
  });
});

describe('the last year', () => {
  it('is that of the data’s last year and no other', () => {
    expect([on(1519, 12, 31), on(1520, 1, 1), LAST, on(1521, 1, 1)].map((day) => lastCareerYear(world, game('calicut', day))))
      .toEqual([false, true, true, false]);
  });
});

describe('what retiring today would bring', () => {
  it('is the life as it would end, with a house’s sum owed, and changes nothing', () => {
    const state = burdened();
    const before = hashState(state);
    const forecast = retirementForecast(world, state);
    expect(hashState(state)).toBe(before);
    expect(forecast.favoursGivenUp).toBe(4);
    expect(forecast.newDebts).toEqual([{ shownAs: 'the Shahbandar of Calicut', silver: 368 }]);
    accepted(state, { type: 'retire' });
    expect(forecast.summary).toEqual({ ...lifeSummary(world, state), retired: false });
    expect(forecast.summary.debts).toBe(368);
  });
});

describe('the counts of a life', () => {
  it('start with the start port and no voyage', () => {
    const state = newState(world, 1);
    expect([state.portsCalled, state.voyages, state.retired]).toEqual([['calicut'], 0, null]);
  });

  it('count each arrival from the sea, one back at the port just left too', () => {
    const state = newState(world, 1);
    const run = () => {
      while (state.course !== null) accepted(state, { type: 'advanceTime', steps: 4 });
    };
    accepted(state, { type: 'setCourse', destination: at('aden') });
    accepted(state, { type: 'advanceTime', steps: 8 });
    accepted(state, { type: 'setCourse', destination: at('calicut') });
    run();
    expect([state.portsCalled, state.voyages]).toEqual([['calicut'], 1]);
    accepted(state, { type: 'setCourse', destination: at('goa') });
    run();
    expect([state.portsCalled, state.voyages]).toEqual([['calicut', 'goa'], 2]);
    accepted(state, { type: 'setCourse', destination: at('calicut') });
    run();
    expect([state.portsCalled, state.voyages]).toEqual([['calicut', 'goa'], 3]);
  });

  const full = () => {
    const state = game();
    accepted(state, { type: 'retire' });
    return state;
  };

  it.each<[string, (state: GameState) => void, RegExp]>([
    ['a day of retirement to come', (s) => (s.retired = { day: 1 }), /retired on a day not yet come/],
    ['part of a day', (s) => (s.retired = { day: -0.5 }), /day of retirement/],
    ['a favour held in retirement', (s) => {
      s.favours = [{ ...terms, id: 1, patron: 'aden', kind: 'stayAway', port: 'hormuz' }];
      s.nextFavourId = 2;
    }, /still held in retirement/],
    ['an offer in retirement', (s) => Object.assign(s.patrons['cochin']!, {
      offer: { ...terms, patron: 'cochin', kind: 'stayAway', port: 'calicut', acceptBy: 0 }, offerUntil: 10,
    }), /still on offer in retirement/],
    ['retirement at sea', (s) => (s.place = { kind: 'sea', position: { longitude: 65, latitude: 10 } }), /retired at sea/],
    ['a course in retirement', (s) => (s.course = { points: [], lengthKm: 1, sailedKm: 0, destinationPort: null }), /course is set in retirement/],
    ['part of a voyage', (s) => (s.voyages = 11.5), /count of voyages/],
    ['too few voyages', (s) => (s.voyages = 10), /Only 10 voyages/],
    ['a port counted twice', (s) => (s.portsCalled[1] = s.portsCalled[0]!), /counted twice/],
    ['an unknown port', (s) => s.portsCalled.push('lisbon'), /unknown port, "lisbon"/],
    ['the present port not counted', (s) => (s.portsCalled = ['aden']), /not counted among the ports/],
  ])('are checked: %s', (_name, spoil, fault) => {
    const state = full();
    spoil(state);
    expect(checkInvariants(world, state)).toContainEqual(expect.stringMatching(fault));
  });
});

describe('the life summary', () => {
  const hold = (state: GameState, id: string, ...tiers: PropertyTier[]) => {
    state.patrons[id]!.property = tiers.map((tier, index) => ({ tier, day: index }));
  };

  it('gives the figures of the state', () => {
    const state = game('kilwa', 2 * 365 + 10);
    state.voyages = 30;
    state.portsCalled = ['calicut', 'kilwa', 'aden'];
    state.silver = 120_000;
    state.owed = 50;
    stand(state, 'kilwa', 62);
    Object.assign(state.patrons['kilwa']!, { title: true, favoursDone: 4, greatFavoursDone: 1, favoursFailed: 2 });
    Object.assign(state.patrons['aden']!, { favoursDone: 1, favoursFailed: 1, debt: 1000 });
    hold(state, 'kilwa', 'compound', 'house');
    const summary = lifeSummary(world, state);
    expect({ ...summary, patrons: summary.patrons.length }).toEqual({
      retired: false, startDay: 0, endDay: 740, yearsAtSea: { years: 2, days: 10 }, age: 22, portsCalled: 3, portsInAll: 12,
      voyages: 30, favours: { done: 5, great: 1, failed: 3 }, patrons: 9, silver: 120_000, debts: 1050, worth: 118_950,
      yearlyYield: 600,
      home: {
        patron: 'kilwa', shownAs: 'the Emir of Kilwa', tier: 'compound', name: 'the compound at kilwa', yield: 500,
        prestige: 5, exposure: 'town', tenure: 'heritable', day: 0,
      },
      // 2 and 5 for the property, 3 for the title, 2 for the silver.
      score: 12,
      closingLine: 'the line from 8',
    });
    expect(summary.patrons[0]).toEqual({
      id: 'kilwa', shownAs: 'the Emir of Kilwa', band: { id: 'favoured', name: 'Favored' }, title: 'Title at kilwa',
      properties: [
        { tier: 'house', name: 'the house at kilwa', yield: 100, prestige: 2, exposure: 'town', tenure: 'heritable', day: 1 },
        { tier: 'compound', name: 'the compound at kilwa', yield: 500, prestige: 5, exposure: 'town', tenure: 'heritable', day: 0 },
      ],
      favours: { done: 4, great: 1, failed: 2 }, debt: 0,
    });
    expect(summary.patrons.find((patron) => patron.id === 'aden')).toMatchObject({ title: null, properties: [], debt: 1000 });
  });

  it('gives each patron\u2019s band as it is now, not the highest ever held', () => {
    const state = game();
    Object.assign(state.patrons['aden']!, { standing: 45, highestBand: 'favoured' });
    expect(checkInvariants(world, state)).toEqual([]);
    const aden = lifeSummary(world, state).patrons.find((patron) => patron.id === 'aden')!;
    expect(aden.band).toEqual({ id: 'trusted', name: 'Trusted' });
  });

  it('counts the age from the starting age in the data', () => {
    const older = { ...world, career: { ...world.career, startAge: 27 } };
    const state = game('calicut', 2 * 365 + 10);
    expect([captainAge(older, state), lifeSummary(older, state).age]).toEqual([29, 29]);
  });

  it('counts the days to retirement, not those since', () => {
    const state = game('calicut', 400);
    accepted(state, { type: 'retire' });
    state.step = 900 * stepsPerDay;
    expect(lifeSummary(world, state)).toMatchObject({ retired: true, endDay: 400, age: 21, yearsAtSea: { years: 1, days: 35 } });
  });

  it('counts silver less debts, never below nothing nor above the most, and no ship or cargo', () => {
    const score = (silver: number, debt = 0) => {
      const state = game();
      state.silver = silver;
      state.patrons['aden']!.debt = debt;
      state.cargo['gold'] = 50;
      return lifeSummary(world, state);
    };
    expect([score(49_999).score, score(50_000).score, score(50_000, 1).score]).toEqual([0, 1, 0]);
    expect(score(600_000).score).toBe(10);
    expect(score(300, 1000)).toMatchObject({ worth: -700, score: 0, home: null, yearlyYield: 0 });
  });

  it('takes for home the most prestige, then the later tier, then the patron named first', () => {
    const home = (state: GameState, w: World = world) => {
      const found = lifeSummary(w, state).home!;
      return `${found.patron} ${found.tier}`;
    };
    const state = game();
    hold(state, 'kilwa', 'house');
    hold(state, 'aden', 'compound');
    expect(home(state)).toBe('aden compound');
    hold(state, 'calicut', 'compound');
    expect(home(state)).toBe('aden compound');
    const level: World = {
      ...world,
      patrons: {
        ...world.patrons,
        patrons: world.patrons.patrons.map((patron) => ({ ...patron, properties: patron.properties.map((row) => ({ ...row, prestige: 4 })) })),
      },
    };
    expect(home(state, level)).toBe('aden compound');
    hold(state, 'calicut', 'land');
    expect(home(state, level)).toBe('calicut land');
  });

  it.each([[0, 0], [1, 0], [2, 2], [7, 2], [8, 8], [19, 8], [20, 20], [39, 20], [40, 40], [69, 40], [70, 70], [500, 70]])(
    'closes a score of %i with the line from %i',
    (score, from) => {
      // The title alone is made to carry the whole score.
      const w: World = {
        ...world,
        patrons: { ...world.patrons, patrons: world.patrons.patrons.map((patron) => ({ ...patron, title: { name: 'T', prestige: score } })) },
      };
      const state = game();
      state.silver = 0;
      state.patrons['kilwa']!.title = true;
      expect(lifeSummary(w, state)).toMatchObject({ score, closingLine: `the line from ${from}` });
    },
  );
});

describe('a retired career saved', () => {
  it('loads as retired, and the list of saves says so with the year', () => {
    const state = game('aden', on(1493, 5, 2));
    accepted(state, { type: 'retire' });
    const text = toSave(world, state);
    const loaded = fromSave(world, text);
    expect(loaded.ok ? loaded.state : loaded.reason).toEqual(state);
    expect(readSummary(text)).toEqual({ ok: true, summary: { port: 'aden', day: on(1493, 5, 2), silver: 100_000, retired: 1493 } });
    expect(SAVE_VERSION).toBe(12);
  });
});

describe('career.json', () => {
  const problems = (spoil: (data: Record<string, any>) => void) => {
    const data = fixedCareer() as unknown as Record<string, any>;
    spoil(data);
    const result = buildWorld({ ...rawData(), 'career.json': data });
    return result.ok ? [] : result.problems;
  };

  it('loads as it is and as the game has it', () => {
    expect(problems(() => {})).toEqual([]);
    expect(buildWorld(rawData()).ok).toBe(true);
  });

  it.each<[string, (data: Record<string, any>) => void, RegExp]>([
    ['five lines', (d) => d.closingLines.pop(), /field closingLines: /],
    ['seven lines', (d) => d.closingLines.push({ fromScore: 100, line: 'x' }), /field closingLines: /],
    ['a first line above 0', (d) => (d.closingLines[0].fromScore = 1), /row 1, field fromScore: the first line must start at 0/],
    ['lines not rising', (d) => (d.closingLines[2].fromScore = 2), /row 3, field fromScore: must be above/],
    ['an empty line', (d) => (d.closingLines[1].line = ''), /row 2, field line: /],
    ['a part of a year of age', (d) => (d.startAge = 20.5), /field startAge: /],
    ['no silver to a point', (d) => (d.silverPerPoint = 0), /field silverPerPoint: /],
    ['points below nothing', (d) => (d.silverPointsMax = -1), /field silverPointsMax: /],
    ['a last year no later than the start', (d) => (d.careerLastYear = 1480), /field careerLastYear: must be after the start year 1480/],
    ['an unknown field', (d) => (d.heir = 1), /field heir: unknown field/],
    ['a last year that is not whole', (d) => (d.careerLastYear = 1520.5), /^career\.json, field careerLastYear: /],
    ['a score that is not whole', (d) => (d.closingLines[2].fromScore = 8.5), /^career\.json, row 3, field fromScore: /],
    ['an unknown field in a closing line', (d) => (d.closingLines[1].mood = 'glad'), /^career\.json, row 2, field mood: unknown field/],
  ])('with %s is refused', (_name, spoil, fault) => {
    expect(problems(spoil)).toContainEqual(expect.stringMatching(fault));
  });
});
