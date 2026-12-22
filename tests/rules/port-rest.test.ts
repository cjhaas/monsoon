import { describe, expect, it } from 'vitest';
import { dayOfYear, monthSpan, spans, uncertainty, xOfDay } from '../../src/ui/calendar-geometry';
import { ledgerMarks } from '../../src/ui/ledger-marks';
import { agoWords, isFarOff, rumourWords, tavernWindTalk, waitCost, waitQuestion, windTalk, windwardWords } from '../../src/ui/port-words';
import {
  closedSeason, crewCost, dailyCost, isClosed, lastTurn, repairRefusal, sellRefusal, toDayNumber, turnDays, windForecast,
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
    expect(waitQuestion(entry, 100)).toBe('Wait for the west coast of India to open? You will stay 12 to 26 days.');
    expect(waitQuestion({ ...entry, name: 'The spring turn of the wind', earliest: 101, latest: 101 }, 100)).toBe(
      'Wait for the spring turn of the wind? You will stay 1 day.',
    );
  });

  it('is charged by the crew, at sea less than in port', () => {
    expect(crewCost(world, 12, 'port')).toBe(dailyCost(world, newState(world, 1)) );
    expect(crewCost(world, 12, 'sea')).toBe(12 * world.upkeep.wagePerCrewPerDay);
  });
});

describe('the talk in the tavern', () => {
  it('says where each turn’s wind will take a ship, over a span of days', () => {
    const say = (id: string, name: string) => windTalk({ id, name, earliest: 114, latest: 128 }, 100, 26);
    expect(say('spring-turn', 'x')).toBe('The wind for India is expected in 2 to 4 weeks.');
    expect(say('autumn-turn', 'x')).toBe('The wind for Arabia and Africa is expected in 2 to 4 weeks.');
    expect(say('opens:west-india', 'The west coast of India opens')).toBe('The west coast of India opens in 2 to 4 weeks.');
  });

  it('does not count weeks for a change half a year off', () => {
    const far = (id: string, name: string, earliest = 183) => windTalk({ id, name, earliest, latest: 340 }, 0, 26);
    expect(far('spring-turn', 'x')).toBe('The wind for India is not expected for half a year or more.');
    expect(far('opens:west-india', 'The west coast of India opens')).toBe(
      'The west coast of India is not expected to open for half a year or more.',
    );
    expect(far('closes:west-india', 'The west coast of India closes')).toBe(
      'The west coast of India is not expected to close for half a year or more.',
    );
    // 26 weeks to the day is not yet far off.
    expect(far('spring-turn', 'x', 182)).toContain('weeks');
    expect([isFarOff({ earliest: 182 }, 0, 26), isFarOff({ earliest: 183 }, 0, 26)]).toEqual([false, true]);
  });

  const ARABIA_IN = 'The wind for Arabia and Africa has set in. It should hold until the spring.';
  const INDIA_IN = 'The wind for India has set in. It should hold until the autumn.';
  const talkOn = (seed: number, day: number) => {
    const state = newState(world, seed);
    state.step = day * world.config.stepsPerDay;
    const closed = isClosed(world, seed, 'west-india', day) ? ['west-india'] : [];
    return tavernWindTalk(windForecast(world, state), lastTurn(world, state), closed, day, world.config.longWaitWeeks);
  };
  // The turns of 1480 and 1481 as day numbers, by the sim's own draw.
  const spring = (seed: number, year: number) => turnDays(world, seed, year).spring;
  const autumn = (seed: number, year: number) => turnDays(world, seed, year).autumn;

  it('just after the autumn turn says the wind for Arabia and Africa is blowing', () => {
    // Seed 64: the turn of 1480 came a fortnight before the game starts.
    expect(autumn(64, 1480)).toBe(-14);
    const lines = talkOn(64, 0);
    expect(lines[0]).toBe(ARABIA_IN);
    expect(lines.filter((line) => line.includes('Arabia'))).toEqual([ARABIA_IN]);
    expect(lines).toHaveLength(4);
  });

  it('just after the spring turn says the wind for India is blowing, from the day itself', () => {
    for (const seed of [1, 2, 64]) {
      for (const day of [spring(seed, 1481), spring(seed, 1481) + 3]) {
        const lines = talkOn(seed, day);
        expect(lines[0]).toBe(INDIA_IN);
        expect(lines.filter((line) => line.includes('wind for India'))).toEqual([INDIA_IN]);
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

  const INDIA_STILL = 'The wind for India is still blowing.';

  it('names the wind still blowing as the turn nears, and does not say it is expected', () => {
    // Seed 1, day 0, and 1 October 1481 for seed 6: the autumn turn is still to come.
    const october = toDayNumber({ year: 1481, month: 10, day: 1 }, world.config.startDate);
    for (const [seed, day, year] of [[1, 0, 1480], [6, october, 1481]] as const) {
      expect(autumn(seed, year)).toBeGreaterThan(day);
      const lines = talkOn(seed, day);
      expect(lines[0]).toBe(INDIA_STILL);
      expect(lines[1]).toMatch(/^The wind for Arabia and Africa is expected in /);
      expect(lines.filter((line) => line.includes('wind for India'))).toEqual([INDIA_STILL]);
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
        const [first, second] = blowing === 'spring-turn' ? ['India', 'Arabia and Africa'] : ['Arabia and Africa', 'India'];
        const lines = tavernWindTalk(windForecast(world, state), blowing, [], day, world.config.longWaitWeeks);
        const winds = lines.filter((line) => line.startsWith('The wind'));
        const right =
          winds.length === 2 &&
          winds[0] === lines[0] &&
          new RegExp(`^The wind for ${first} (has set in|is still blowing)\\.`).test(winds[0]!) &&
          new RegExp(`^The wind for ${second} is (not )?expected `).test(lines[1]!);
        if (!right) faults.push(`seed ${seed}, day ${day}: ${winds.join(' ')}`);
      }
    }
    expect(faults.slice(0, 5)).toEqual([]);
  });

  const COAST = 'The west coast of India';
  const NOT_CLOSING = `${COAST} is not expected to close for half a year or more.`;
  const coastLines = (lines: string[]) => lines.filter((line) => line.startsWith(COAST));

  const day1481 = (month: number, day: number) => toDayNumber({ year: 1481, month, day }, world.config.startDate);

  it('says the coast is open, then only when it closes, near or far', () => {
    expect(coastLines(talkOn(1, 0))).toEqual([`${COAST} is open.`, NOT_CLOSING]);
    // 25 April 1481: both changes are within half a year.
    const lines = talkOn(64, day1481(4, 25));
    expect(coastLines(lines)).toEqual([`${COAST} is open.`, expect.stringMatching(/ closes in \d+ to \d+ weeks\.$/)]);
    expect(lines.filter((line) => line.includes('open for') || line.includes('opens'))).toEqual([]);
  });

  it('says the coast is closed, then only when it opens', () => {
    const lines = talkOn(1, day1481(7, 15));
    expect(coastLines(lines)).toEqual([`${COAST} is closed.`, expect.stringMatching(/ opens in \d+ to \d+ weeks\.$/)]);
    expect(lines.filter((line) => line.includes('close for') || line.includes('closes'))).toEqual([]);
  });

  it('goes by the true days the coast closes and opens', () => {
    for (const seed of [1, 2, 64]) {
      const { closes, opens } = closedSeason(world, seed, 'west-india', 1481);
      expect(talkOn(seed, closes - 1)).toContain(`${COAST} is open.`);
      expect(talkOn(seed, closes)).toContain(`${COAST} is closed.`);
      expect(talkOn(seed, opens - 1)).toContain(`${COAST} is closed.`);
      expect(talkOn(seed, opens)).toContain(`${COAST} is open.`);
    }
  });

  it('is always four lines: two for the wind, then or between them two for the coast', () => {
    for (let day = 0; day < 2 * 365; day += 1) {
      const lines = talkOn(1, day);
      expect([lines.length, coastLines(lines).length], `day ${day}`).toEqual([4, 2]);
    }
  });

  it('gives the rumour in a sentence', () => {
    expect(rumourWords('Pepper', 'Aden', 212)).toBe('They say pepper fetches 212 a unit at Aden.');
    expect(rumourWords('Horses', 'Goa', 1500)).toBe('They say horses fetch 1,500 a unit at Goa.');
  });
});

describe('the shipyard’s words', () => {
  it('give how a ship does against the wind from its number', () => {
    expect([0.25, 0.2, 0.15].map(windwardWords)).toEqual(
      ['a quarter', 'a fifth', 'a seventh'].map((part) => `Into the wind, about ${part} of that speed`),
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

describe('the ledger’s marks', () => {
  const at = (buy: number, sell: number) => ({ arrived: 0, day: 0, before: null, prices: { pepper: { buy, sell } } });
  const marks = (ledger: GameState['ledger']) => ledgerMarks(ledger, 'pepper');

  it('name the cheapest place to buy and the best to sell', () => {
    expect(marks({ aden: at(90, 80), goa: at(70, 60), kilwa: at(120, 110) })).toEqual({ cheapest: ['goa'], best: ['kilwa'] });
  });

  it('mark every port that ties', () => {
    expect(marks({ aden: at(70, 80), goa: at(70, 80), kilwa: at(90, 60) })).toEqual({ cheapest: ['aden', 'goa'], best: ['aden', 'goa'] });
  });

  it('mark nothing until there are two ports to compare, nor a good never seen', () => {
    expect(marks({ goa: at(70, 60) })).toEqual({ cheapest: [], best: [] });
    expect(ledgerMarks({ goa: at(70, 60), aden: at(80, 70) }, 'gold')).toEqual({ cheapest: [], best: [] });
  });

  it('say how long ago a port was seen', () => {
    expect([agoWords(20, 20), agoWords(20, 19), agoWords(20, 8)]).toEqual(['today', '1 day ago', '12 days ago']);
  });
});
