import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dayOfYear, monthSpan, spans, uncertainty, xOfDay } from '../../src/ui/calendar-geometry';
import { contrast } from '../../src/ui/contrast';
import { bestRun, bestSale, isOld, priceRanks, seenPorts } from '../../src/ui/ledger-marks';
import {
  aboardWords, agoWords, crewBoundsWords, dismissedWords, hiredWords, isFarOff, noRumourWords, rumourWords,
  owedHelp, owedNoticeWords, stayWords, tavernOwedWords, tavernWindFacts, waitCost, waitQuestion, type WindFact,
} from '../../src/ui/port-words';
import { windwardFigure } from '../../src/ui/shipyard-words';
import {
  closedSeason, crewCost, dailyCost, hireRefusal, isClosed, lastTurn, repairRefusal, sellRefusal, toDayNumber, turnDays, windForecast,
  type GameState,
} from '../../src/sim';
import { newState, testWorld } from './helpers';

const world = testWorld();
// A day is a pixel, so that the sums can be read.
const strip = { left: 100, width: 365 };

describe('the calendar’s year strip', () => {
  it('counts days from 1 January and puts them across', () => {
    expect([dayOfYear({ month: 1, day: 1 }), dayOfYear({ month: 3, day: 1 }), dayOfYear({ month: 12, day: 31 })]).toEqual([0, 59, 364]);
    expect(xOfDay(strip, dayOfYear({ month: 7, day: 15 }))).toBe(295);
    expect(monthSpan(strip, 1)).toEqual({ x: 100, width: 31 });
    expect(monthSpan(strip, 12)).toEqual({ x: 434, width: 31 });
  });

  it('spreads a turn from the usual day less the most shift to the usual day and it', () => {
    const { turns, maxShiftDays } = world.wind;
    for (const date of [turns.spring, turns.autumn]) {
      expect(uncertainty(strip, date, maxShiftDays)).toEqual([
        { x: 100 + dayOfYear(date) - maxShiftDays, width: 2 * maxShiftDays },
      ]);
    }
  });

  it('draws a closed season from closing to opening', () => {
    expect(spans(strip, dayOfYear({ month: 6, day: 1 }), dayOfYear({ month: 8, day: 25 }))).toEqual([{ x: 251, width: 85 }]);
  });

  it('breaks what runs from December into January in two', () => {
    expect(spans(strip, 360, 370)).toEqual([{ x: 460, width: 5 }, { x: 100, width: 5 }]);
    expect(uncertainty(strip, { month: 1, day: 3 }, 5)).toEqual([{ x: 462, width: 3 }, { x: 100, width: 7 }]);
  });
});

describe('waiting', () => {
  const entry = { id: 'opens:west-india', name: 'The west coast of India opens', earliest: 112, latest: 126 };

  it('costs the day’s charge times the days, from the soonest to the latest', () => {
    expect(waitCost(24, 100, entry)).toEqual({ least: 288, most: 624 });
  });

  it('is asked about in plain words', () => {
    expect(waitQuestion(entry)).toBe('Wait for the west coast of India to open?');
    expect(stayWords(entry, 100)).toBe('12 to 26 days');
    expect(waitQuestion({ ...entry, name: 'The spring turn of the wind' })).toBe('Wait for the spring turn of the wind?');
    expect(stayWords({ earliest: 101, latest: 101 }, 100)).toBe('1 day');
  });

  it('is charged by the crew, at sea less than in port', () => {
    expect(crewCost(world, 12, 'port')).toBe(dailyCost(world, newState(world, 1)) );
    expect(crewCost(world, 12, 'sea')).toBe(12 * world.upkeep.wagePerCrewPerDay);
  });
});

describe('the talk in the tavern', () => {
  const INDIA = 'Wind for India';
  const ARABIA = 'Wind for Arabia and Africa';
  const COAST = 'West coast of India';
  const told = ({ label, figure, note }: WindFact) => [label, figure, note];

  /** The facts of a forecast made by hand, on day 0 unless said, with the India wind the last to turn. */
  const byHand = (next: { earliest: number; latest: number }, coast: { earliest: number; latest: number }, shut = false, today = 0) =>
    tavernWindFacts([
      { id: 'spring-turn', name: 'x', earliest: today + 300, latest: today + 320 },
      { id: 'autumn-turn', name: 'x', ...next },
      { id: 'closes:west-india', name: 'The west coast of India closes', ...coast },
      { id: 'opens:west-india', name: 'The west coast of India opens', ...coast },
    ], 'spring-turn', shut ? ['west-india'] : [], today, 26);

  it('gives the next wind and the coast\u2019s next change over a span of days', () => {
    const near = { earliest: 114, latest: 128 };
    expect(byHand(near, near, false, 100).slice(1).map(told)).toEqual([
      [ARABIA, 'In 2 to 4 weeks', 'not blowing yet'],
      [COAST, 'Open', 'closes in 2 to 4 weeks'],
    ]);
    expect(told(byHand(near, near, true, 100)[2]!)).toEqual([COAST, 'Closed', 'opens in 2 to 4 weeks']);
    expect(byHand({ earliest: 103, latest: 109 }, { earliest: 101, latest: 101 }, false, 100).slice(1).map((fact) => fact.figure + '/' + fact.note))
      .toEqual(['In 3 to 9 days/not blowing yet', 'Open/closes in 1 day']);
  });

  it('does not count weeks for a change half a year off', () => {
    const far = { earliest: 183, latest: 340 };
    expect(byHand(far, far).slice(1).map(told)).toEqual([
      [ARABIA, 'Not expected', 'for half a year or more'],
      [COAST, 'Open', 'not expected to close for half a year or more'],
    ]);
    expect(told(byHand(far, far, true)[2]!)).toEqual([COAST, 'Closed', 'not expected to open for half a year or more']);
    // 26 weeks to the day is not yet far off.
    const edge = { earliest: 182, latest: 340 };
    expect(byHand(edge, edge)[1]!.figure).toContain('weeks');
    expect(byHand(edge, edge)[2]!.note).toContain('weeks');
    expect([isFarOff({ earliest: 182 }, 0, 26), isFarOff({ earliest: 183 }, 0, 26)]).toEqual([false, true]);
  });

  const talkOn = (seed: number, day: number) => {
    const state = newState(world, seed);
    state.step = day * world.config.stepsPerDay;
    const closed = isClosed(world, seed, 'west-india', day) ? ['west-india'] : [];
    return tavernWindFacts(windForecast(world, state), lastTurn(world, state), closed, day, world.config.longWaitWeeks);
  };
  const ARABIA_IN = [ARABIA, 'Blowing', 'has set in; should hold until the spring'];
  const INDIA_IN = [INDIA, 'Blowing', 'has set in; should hold until the autumn'];
  // The turns of 1480 and 1481 as day numbers, by the sim's own draw.
  const spring = (seed: number, year: number) => turnDays(world, seed, year).spring;
  const autumn = (seed: number, year: number) => turnDays(world, seed, year).autumn;
  const about = (facts: WindFact[], label: string) => facts.filter((fact) => fact.label === label).map(told);

  it('just after the autumn turn says the wind for Arabia and Africa is blowing', () => {
    // Seed 64: the turn of 1480 came a fortnight before the game starts.
    expect(autumn(64, 1480)).toBe(-14);
    const facts = talkOn(64, 0);
    expect(told(facts[0]!)).toEqual(ARABIA_IN);
    expect(about(facts, ARABIA)).toEqual([ARABIA_IN]);
    expect(facts).toHaveLength(3);
  });

  it('just after the spring turn says the wind for India is blowing, from the day itself', () => {
    for (const seed of [1, 2, 64]) {
      for (const day of [spring(seed, 1481), spring(seed, 1481) + 3]) {
        const facts = talkOn(seed, day);
        expect(told(facts[0]!)).toEqual(INDIA_IN);
        expect(about(facts, INDIA)).toEqual([INDIA_IN]);
      }
    }
  });

  it('goes by the true day of the turn, not the usual date', () => {
    for (const seed of [1, 2, 6, 64]) {
      const state = newState(world, seed);
      const last = (day: number) => {
        state.step = day * world.config.stepsPerDay;
        return lastTurn(world, state);
      };
      expect([last(spring(seed, 1481) - 1), last(spring(seed, 1481))]).toEqual(['autumn-turn', 'spring-turn']);
      expect([last(autumn(seed, 1481) - 1), last(autumn(seed, 1481))]).toEqual(['spring-turn', 'autumn-turn']);
    }
  });

  const INDIA_STILL = [INDIA, 'Still blowing', ''];

  it('names the wind still blowing as the turn nears, and does not say it is expected', () => {
    // Seed 1, day 0, and 1 October 1481 for seed 6: the autumn turn is still to come.
    const october = toDayNumber({ year: 1481, month: 10, day: 1 }, world.config.startDate);
    for (const [seed, day, year] of [[1, 0, 1480], [6, october, 1481]] as const) {
      expect(autumn(seed, year)).toBeGreaterThan(day);
      const facts = talkOn(seed, day);
      expect(told(facts[0]!)).toEqual(INDIA_STILL);
      expect([facts[1]!.label, facts[1]!.note]).toEqual([ARABIA, 'not blowing yet']);
      expect(facts[1]!.figure).toMatch(/^In \d+ to \d+ (days|weeks)$/);
      expect(about(facts, INDIA)).toEqual([INDIA_STILL]);
    }
  });

  it('always gives the wind of the last turn first, then the other wind to come', () => {
    const state = newState(world, 1);
    const faults: string[] = [];
    for (const seed of [1, 2, 6, 7, 64, 123]) {
      state.seed = seed;
      for (let day = 0; day < 2 * 365; day += 1) {
        state.step = day * world.config.stepsPerDay;
        const blowing = lastTurn(world, state);
        const [first, second] = blowing === 'spring-turn' ? [INDIA, ARABIA] : [ARABIA, INDIA];
        const facts = tavernWindFacts(windForecast(world, state), blowing, [], day, world.config.longWaitWeeks);
        const winds = facts.filter((fact) => fact.kind === 'wind');
        const right =
          winds.length === 2 &&
          winds[0] === facts[0] &&
          winds[0]!.label === first &&
          /^(Blowing|Still blowing)$/.test(winds[0]!.figure) &&
          winds[1]!.label === second &&
          /^(In \d|Not expected)/.test(winds[1]!.figure);
        if (!right) faults.push(`seed ${seed}, day ${day}: ${winds.map(told).join(' / ')}`);
      }
    }
    expect(faults.slice(0, 5)).toEqual([]);
  });

  const coast = (facts: WindFact[]) => facts.filter((fact) => fact.kind === 'coast').map(told);
  const day1481 = (month: number, day: number) => toDayNumber({ year: 1481, month, day }, world.config.startDate);

  it('says the coast is open, then only when it closes, near or far', () => {
    expect(coast(talkOn(1, 0))).toEqual([[COAST, 'Open', 'not expected to close for half a year or more']]);
    // 25 April 1481: both changes are within half a year.
    expect(coast(talkOn(64, day1481(4, 25))))
      .toEqual([[COAST, 'Open', expect.stringMatching(/^closes in \d+ to \d+ weeks$/)]]);
  });

  it('says the coast is closed, then only when it opens', () => {
    expect(coast(talkOn(1, day1481(7, 15))))
      .toEqual([[COAST, 'Closed', expect.stringMatching(/^opens in \d+ to \d+ weeks$/)]]);
  });

  it('goes by the true days the coast closes and opens', () => {
    for (const seed of [1, 2, 64]) {
      const { closes, opens } = closedSeason(world, seed, 'west-india', 1481);
      const figure = (day: number) => coast(talkOn(seed, day))[0]![1];
      expect([figure(closes - 1), figure(closes), figure(opens - 1), figure(opens)]).toEqual(['Open', 'Closed', 'Closed', 'Open']);
    }
  });

  it('is always three facts: two for the wind and one for the coast', () => {
    for (let day = 0; day < 2 * 365; day += 1) {
      expect(talkOn(1, day).map((fact) => fact.kind), `day ${day}`).toEqual(['wind', 'wind', 'coast']);
    }
  });

  it('gives the rumour in a sentence', () => {
    expect(rumourWords('Pepper', 'Aden', 212)).toBe('They say pepper fetches 212 a unit at Aden.');
    expect(rumourWords('Horses', 'Goa', 1500)).toBe('They say horses fetch 1,500 a unit at Goa.');
  });
});

describe('the tavern’s words for the crew', () => {
  it('say who is aboard and between what numbers', () => {
    expect([aboardWords(12), crewBoundsWords(12, 20)]).toEqual(['12 aboard', 'needs 12, holds 20']);
  });

  it('say how owed wages clear, once, in the warning beside the refusal', () => {
    expect(tavernOwedWords(30, 500, true, 24)).toBe(
      'Owed: 30 silver. It is taken from your silver when the day ends, so “Sleep one day” or sailing pays it. '
      + 'Hands will leave while this stands.',
    );
    expect(tavernOwedWords(30, 0, true, 24)).toContain('you have none to pay it with now. Hands will leave');
    // The refusal to hire is the game's own reason alone: the warning says how the debt clears.
    const owing = Object.assign(newState(world, 1), { owed: 30 });
    expect(hireRefusal(world, owing, 1)).toBe('The crew will not sign on while wages are owed.');
  });

  it('do not say hands will leave when the crew is at its fewest', () => {
    expect(tavernOwedWords(30, 500, false, 24)).toBe(owedNoticeWords(30, 500, true, 24));
  });

  it('give the help’s entry on wages owed, with the fewest crew as told to it', () => {
    expect(owedHelp(5)).toEqual({
      heading: 'Wages owed',
      lines: [
        'When a day ends, in port or at sea, what you owe and that day’s cost are taken from your silver, '
          + 'and whatever it does not cover stays owed.',
        'So “Sleep one day” or sailing pays what is owed in wages, if you have silver enough for it and the day.',
        'Hands will not sign on while wages are owed.',
        'In port, hands leave when a day ends with wages still owed, though never so many that fewer than 5 remain.',
      ],
    });
  });

  it('say what hiring and dismissing did', () => {
    expect([hiredWords(1, 40), hiredWords(30, 1200)]).toEqual(['Hired 1 hand for 40 silver.', 'Hired 30 hands for 1,200 silver.']);
    expect([dismissedWords(1), dismissedWords(3)]).toEqual(['Dismissed 1 hand.', 'Dismissed 3 hands.']);
  });

  it('have something to say when there is no rumor', () => {
    expect(noRumourWords).toBe('There is nothing worth repeating today.');
  });
});

describe('the shipyard’s words', () => {
  it('give how a ship does against the wind from its number', () => {
    expect([0.25, 0.2, 0.15, 0.9].map(windwardFigure)).toEqual(
      ['a quarter', 'a fifth', 'a seventh', '90%'].map((part) => `about ${part} of that`),
    );
  });

  it('a sound hull is said to need no repair', () => {
    expect(repairRefusal(world, newState(world, 1), 1)).toBe('The hull needs no repair.');
  });

  it('selling more than is aboard says what is', () => {
    const state = newState(world, 1);
    expect(sellRefusal(world, state, 'pepper', 1)).toBe('There is none aboard to sell.');
    state.cargo['pepper'] = 1;
    expect(sellRefusal(world, state, 'pepper', 2)).toBe('There is only 1 aboard to sell.');
    state.cargo['pepper'] = 3;
    expect(sellRefusal(world, state, 'pepper', 4)).toBe('There are only 3 aboard to sell.');
  });
});

describe('the ledger’s ranks', () => {
  const at = (buy: number, sell: number, day = 0) => ({ arrived: 0, day, before: null, prices: { pepper: { buy, sell } } });
  const all = () => true;
  const ranks = (ledger: GameState['ledger'], way: 'sell' | 'buy') => priceRanks(ledger, 'pepper', way, null, all);
  const bests = (ledger: GameState['ledger'], way: 'sell' | 'buy') => ranks(ledger, way).filter((each) => each.best).map((each) => each.port);
  /** Ports with these selling prices, each asking 10 more. */
  const paying = (...sells: number[]) =>
    Object.fromEntries(['aden', 'goa', 'kilwa', 'muscat', 'hormuz', 'cambay', 'cochin', 'colombo', 'malindi']
      .slice(0, sells.length).map((port, i) => [port, at(sells[i]! + 10, sells[i]!)]));

  it('put the highest first when selling and the lowest first when buying', () => {
    const ledger = { aden: at(90, 80), goa: at(70, 60), kilwa: at(120, 110) };
    expect(ranks(ledger, 'sell').map((each) => [each.port, each.price])).toEqual([['kilwa', 110], ['aden', 80], ['goa', 60]]);
    expect(ranks(ledger, 'buy').map((each) => [each.port, each.price])).toEqual([['goa', 70], ['aden', 90], ['kilwa', 120]]);
    expect([bests(ledger, 'sell'), bests(ledger, 'buy')]).toEqual([['kilwa'], ['goa']]);
  });

  it('give ties one rank, and pass over the ranks they fill', () => {
    const found = ranks(paying(80, 90, 90, 70), 'sell');
    expect(found.map((each) => [each.port, each.rank])).toEqual([['goa', 1], ['kilwa', 1], ['aden', 3], ['muscat', 4]]);
    expect(bests(paying(80, 90, 90, 70), 'sell')).toEqual(['goa', 'kilwa']);
  });

  it('tint the best strongest, then ranks 2 to 4, then 5 to 7, then none', () => {
    expect(ranks(paying(90, 89, 88, 87, 86, 85, 84, 83, 82), 'sell').map((each) => each.tint))
      .toEqual([1, 2, 2, 2, 3, 3, 3, 0, 0]);
  });

  it('never mark the worst price compared, whatever the count', () => {
    const tints = (...sells: number[]) => ranks(paying(...sells), 'sell').map((each) => each.tint);
    expect(tints(90, 80, 70, 60)).toEqual([1, 2, 2, 0]);
    expect(tints(90, 80, 70, 60, 50)).toEqual([1, 2, 2, 2, 0]);
    expect(tints(90, 80, 70, 60, 50, 40)).toEqual([1, 2, 2, 2, 3, 0]);
    expect(tints(90, 80, 70, 60, 50, 40, 30)).toEqual([1, 2, 2, 2, 3, 3, 0]);
    expect(tints(90, 80, 70, 60, 50, 40, 30, 20)).toEqual([1, 2, 2, 2, 3, 3, 3, 0]);
    // Every port at the worst price, and equal prices throughout.
    expect(tints(90, 80, 60, 60, 60)).toEqual([1, 2, 0, 0, 0]);
    for (const level of [ranks(paying(80, 80), 'sell'), ranks(paying(80, 80, 80, 80, 80), 'sell')]) {
      expect(level.map((each) => [each.tint, each.best])).toEqual(level.map(() => [0, false]));
    }
  });

  it('give each way three tints that are plainly apart, the last from the page too', () => {
    const tokens = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8');
    const colour = (name: string) => new RegExp(`--colour-${name}: (#[0-9A-F]{6});`, 'i').exec(tokens)![1]!;
    for (const way of ['sell', 'buy']) {
      const steps = [`${way}-tint-1`, `${way}-tint-2`, `${way}-tint-3`, 'panel'].map(colour);
      for (let i = 0; i < 3; i += 1) expect(contrast(steps[i]!, steps[i + 1]!), `${way} step ${i + 1}`).toBeGreaterThan(1.15);
    }
  });

  it('mark only the best among two or three ports, and nothing with one', () => {
    expect(ranks(paying(90, 80), 'sell').map((each) => [each.tint, each.best])).toEqual([[1, true], [0, false]]);
    expect(ranks(paying(90, 80, 70), 'sell').map((each) => each.tint)).toEqual([1, 0, 0]);
    expect(ranks(paying(90, 80, 70, 60), 'sell').map((each) => each.tint)).toEqual([1, 2, 2, 0]);
    expect(ranks(paying(90), 'sell').map((each) => [each.tint, each.best])).toEqual([[0, false]]);
    expect(priceRanks(paying(90, 80), 'gold', 'sell', null, all)).toEqual([]);
  });

  it('order the ports by when they were seen, the ship’s own first among equals', () => {
    const ledger = { aden: at(1, 1, 4), goa: at(1, 1, 9), kilwa: at(1, 1, 9) };
    expect(seenPorts(ledger, 'kilwa').map((each) => each.port)).toEqual(['kilwa', 'goa', 'aden']);
  });

  it('take as the best known run the largest gain between two ports', () => {
    const ledger = { aden: at(100, 90), goa: at(70, 60), kilwa: at(240, 223), muscat: at(200, 190) };
    expect(bestRun(ledger, 'pepper', null, all)).toEqual({ from: 'goa', buy: 70, to: 'kilwa', sell: 223, gain: 153 });
  });

  it('buy a run only where the good is sold', () => {
    const ledger = { aden: at(10, 9), goa: at(70, 60), kilwa: at(240, 223) };
    expect(bestRun(ledger, 'pepper', null, (port) => port !== 'aden'))
      .toEqual({ from: 'goa', buy: 70, to: 'kilwa', sell: 223, gain: 153 });
    expect(bestRun(ledger, 'pepper', null, () => false)).toBeNull();
    expect(priceRanks(ledger, 'pepper', 'buy', null, (port) => port !== 'aden').map((each) => each.port)).toEqual(['goa', 'kilwa']);
  });

  it('give no run when nothing gains, level figures among them', () => {
    expect(bestRun({ aden: at(100, 90), goa: at(95, 90) }, 'pepper', null, all)).toBeNull();
    expect(bestRun({ aden: at(100, 90), goa: at(90, 80) }, 'pepper', null, (port) => port === 'goa')).toBeNull();
    expect(bestRun({ goa: at(70, 60) }, 'pepper', null, all)).toBeNull();
  });

  it('name for the note the port that pays most, or none when no price is known', () => {
    expect(bestSale({ aden: at(90, 80), goa: at(70, 85) }, 'pepper', null)).toMatchObject({ port: 'goa', price: 85 });
    expect(bestSale({ aden: at(90, 80) }, 'gold', null)).toBeNull();
  });

  it('call prices old only once more than the days of the data have passed', () => {
    const days = world.config.ledgerOldDays;
    expect([isOld(100 + days, 100, days), isOld(101 + days, 100, days)]).toEqual([false, true]);
  });

  it('say how long ago a port was seen', () => {
    expect([agoWords(20, 20), agoWords(20, 19), agoWords(20, 8)]).toEqual(['today', '1 day ago', '12 days ago']);
  });
});
