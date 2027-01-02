import { describe, expect, it } from 'vitest';
import type { Ship } from '../../src/sim';
import {
  boughtWords, buyWords, favouredNoteWords, hullUnitWords, noneSoldWords, purchaseSum, repairButtonWords,
  repairedWords, repairTimeWords, shipRows,
} from '../../src/ui/shipyard-words';
import { testWorld } from './helpers';

const [base] = testWorld().ships;
const ship = (more: Partial<Ship>): Ship => ({
  ...base!, holdSpace: 60, baseSpeed: 200, windwardAbility: 0.25, crewNeeded: 12, crewMaximum: 20, sturdiness: 100, ...more,
});
const yours = ship({});
const compared = (its: Ship) => shipRows(its, yours).map((row) => [row.comparison!.text, row.comparison!.way]);

describe('the shipyard\u2019s facts of a ship', () => {
  it('are four on your own card, set against nothing, the hull being said under them', () => {
    const rows = shipRows(yours);
    expect(rows.map((row) => [row.label, row.figure])).toEqual([
      ['Hold', '60 units'], ['With a fair wind', '200 km a day'], ['Into the wind', 'about a quarter of that'],
      ['Crew', 'needs 12, holds 20'],
    ]);
    expect(rows.some((row) => 'comparison' in row)).toBe(false);
  });

  it('give the hull as one row named "Hull" on a ship for sale, and no "Sturdiness"', () => {
    const rows = shipRows(ship({ sturdiness: 160 }), yours);
    expect(rows.map((row) => row.label)).toEqual(['Hold', 'With a fair wind', 'Into the wind', 'Crew', 'Hull']);
    expect(rows[4]).toMatchObject({ figure: '160 points', comparison: { text: '▲ 60 more than yours', way: 'better' } });
    expect(JSON.stringify([rows, shipRows(yours)])).not.toContain('Sturdiness');
  });

  it('say fewer and slower of a lesser ship', () => {
    const lesser = ship({ holdSpace: 30, baseSpeed: 155, windwardAbility: 0.2, crewNeeded: 6, crewMaximum: 12, sturdiness: 60 });
    expect(compared(lesser)).toEqual([
      ['▼ 30 fewer than yours', 'worse'], ['▼ 45 km a day slower', 'worse'], ['▼ slower than yours', 'worse'],
      ['needs 6 fewer, holds 8 fewer', null], ['▼ 40 fewer than yours', 'worse'],
    ]);
  });

  it('say more and faster of a greater one', () => {
    const greater = ship({ holdSpace: 1200, baseSpeed: 210, windwardAbility: 0.3, crewNeeded: 24, crewMaximum: 40, sturdiness: 160 });
    expect(compared(greater)).toEqual([
      ['▲ 1,140 more than yours', 'better'], ['▲ 10 km a day faster', 'better'], ['▲ faster than yours', 'better'],
      ['needs 12 more, holds 20 more', null], ['▲ 60 more than yours', 'better'],
    ]);
  });

  it('say the same of an equal one, and of one side of the crew', () => {
    expect(compared(ship({}))).toEqual(Array(5).fill(['the same as yours', null]));
    expect(compared(ship({ crewMaximum: 24 }))[3]).toEqual(['needs the same, holds 4 more', null]);
  });

  it('judge the way into the wind by the speed made, not by the share of it', () => {
    // A fifth of 300 is 60 km a day, more than a quarter of 200.
    expect(compared(ship({ baseSpeed: 300, windwardAbility: 0.2 }))[2]).toEqual(['▲ faster than yours', 'better']);
  });
});

describe('the sum of a purchase', () => {
  it('is what yours fetches less the price, when there is silver to receive', () => {
    expect(purchaseSum({ price: 1600, tradeIn: 2000, net: 400 })).toEqual({
      first: { label: 'Yours fetches', figure: '2,000' },
      second: { label: 'Price', figure: '1,600' },
      result: { label: 'You receive', figure: '400 silver' },
      receive: true,
    });
  });

  it('is the price less what yours fetches, when there is silver to pay', () => {
    expect(purchaseSum({ price: 18_000, tradeIn: 2000, net: -16_000 })).toEqual({
      first: { label: 'Price', figure: '18,000' },
      second: { label: 'Yours fetches', figure: '2,000' },
      result: { label: 'To pay', figure: '16,000 silver' },
      receive: false,
    });
  });

  it('is an even exchange, with no figure, when yours fetches the price', () => {
    const sum = purchaseSum({ price: 2000, tradeIn: 2000, net: 0 });
    expect([sum.result, sum.receive]).toEqual([{ label: 'Even exchange', figure: '' }, false]);
    expect(buyWords(0)).toBe('Buy this ship: nothing to pay');
    expect(boughtWords('Mtepe', 0)).toBe('You bought the Mtepe in an even exchange.');
  });

  it('is named on the button and said once done', () => {
    expect([buyWords(400), buyWords(-900)])
      .toEqual(['Buy this ship: you receive 400 silver', 'Buy this ship: pay 900 silver']);
    expect([boughtWords('Mtepe', 400), boughtWords('Sanbuq', -900)])
      .toEqual(['You bought the Mtepe and received 400 silver.', 'You bought the Sanbuq and paid 900 silver.']);
  });
});

describe('a repair', () => {
  it('has its price on the button and its days and their cost under it', () => {
    expect(repairButtonWords(36, 36, 144)).toBe('Repair 36: 144 silver');
    expect(repairTimeWords(36, 36, 4, 24)).toBe('4 days of work. Those days also cost 96 silver in wages and port charges.');
    expect(repairTimeWords(1, 36, 1, 24)).toBe('1 day of work. Those days also cost 24 silver in wages and port charges.');
  });

  it('is not priced for more points than are missing', () => {
    expect(repairButtonWords(37, 36, 148)).toBe('Repair');
    expect(repairTimeWords(37, 36, 4, 24)).toBe('');
  });

  it('is said once done, and what is left to do follows the hull figure', () => {
    expect([repairedWords(1, 1), repairedWords(35, 4)]).toEqual(['Repaired 1 point in 1 day.', 'Repaired 35 points in 4 days.']);
    expect([hullUnitWords(36), hullUnitWords(0)]).toEqual(['points. 36 to repair.', 'points']);
  });
});

describe('a yard with no ship to offer', () => {
  it('says whether it sells none at all or only the kind you own', () => {
    expect(noneSoldWords(0, 'Goa')).toBe('No ships are sold at Goa.');
    expect(noneSoldWords(1, 'Aden')).toBe('No ships are sold here that you do not already own.');
  });
});

describe('the note of the favored discount', () => {
  it('takes its figure from the data', () => {
    expect(favouredNoteWords(0.25)).toBe('You are favored here: repairs and ships cost 25% less.');
  });
});
