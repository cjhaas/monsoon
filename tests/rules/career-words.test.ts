// The words of property, retirement and the life summary, where they hold a choice.

import { describe, expect, it } from 'vitest';
import { lifeSummary, type LifeSummary, type PatronSummary } from '../../src/sim';
import {
  buyButtonWords, buyLabelWords, buyQuestionWords, careerHelp, figureWords, houseUntouched, houseWords, lifeSpanWords, retireWords,
} from '../../src/ui/career-words';
import { retiredSlot } from '../../src/shell/slots';
import { slotTitle } from '../../src/ui/words';
import { fixedWorld } from './fixed-data';
import { newState } from './helpers';

const world = fixedWorld();
const fresh = (): LifeSummary => lifeSummary(world, newState(world, 1));
const forecast = (favoursGivenUp: number, newDebts: { shownAs: string; silver: number }[]) =>
  ({ summary: fresh(), favoursGivenUp, newDebts });

describe('what is said before retiring', () => {
  it('names the favours and debts only where there are some', () => {
    expect(retireWords(forecast(0, []))).toHaveLength(2);
    expect(retireWords(forecast(1, []))[1]).toContain('The favor you still hold is given up');
    const three = retireWords(forecast(3, [{ shownAs: 'the Emir', silver: 1200 }, { shownAs: 'the Raja', silver: 4 }]));
    expect(three[1]).toContain('The 3 favors');
    expect(three[2]).toContain('becomes a debt: 1,200 silver to the Emir and 4 silver to the Raja.');
  });
});

describe('a property and a retired career in words', () => {
  it('ask before buying by name and price, promising nothing about how long it is held', () => {
    const row = world.patrons.patrons.find((patron) => patron.id === 'kilwa')!.properties[1]!;
    expect(buyQuestionWords({ ...row, name: 'a yard by the creek', price: 40_000 }))
      .toBe('Buy a yard by the creek for 40,000 silver?');
  });

  it('give the price as the price and the yield as the yield', () => {
    const row = world.patrons.patrons.find((patron) => patron.id === 'kilwa')!.properties[1]!;
    const priced = { ...row, price: 40_000, yield: 1_500 };
    expect(buyButtonWords(priced)).toBe('Buy: 40,000 silver');
    expect(buyLabelWords(priced)).toBe(`Buy ${row.name}`);
  });

  it('head the card of a retired career’s slot as such', () => {
    expect(slotTitle(retiredSlot('abc'))).toBe('Retired career');
  });

  it('take the first day’s age from the data, and say in the help that the career is kept', () => {
    const lines = careerHelp({ ...world, career: { ...world.career, startAge: 33 } }).flatMap((section) => section.lines);
    expect(lines).toContain('You are 33 on the first day, and a year older on each anniversary. You may retire in any port.');
    expect(lines).toContain('A retired career is kept in the list of saved games, after your other saves. It can be read but not played, and later games do not replace it.');
  });
});

describe('the figures of a life', () => {
  const ids = (summary: LifeSummary) => figureWords(summary).map(({ id }) => id);

  it('speak of debts and of silver less debts only to a debtor, with the loss marked', () => {
    expect(ids(fresh())).not.toContain('debts');
    expect(ids(fresh())).not.toContain('worth');
    const owing = { ...fresh(), silver: 40, debts: 1040, worth: -1000 };
    expect(figureWords(owing).find(({ id }) => id === 'worth')).toMatchObject({ value: '\u22121,000 silver', loss: true });
    expect(figureWords({ ...owing, silver: 2000, worth: 960 }).find(({ id }) => id === 'worth')!.loss).toBe(false);
  });

  it('count the great favours among those done', () => {
    const done = (great: number) =>
      figureWords({ ...fresh(), favours: { done: 5, great, failed: 0 } }).find(({ id }) => id === 'done')!.value;
    expect([done(0), done(2)]).toEqual(['5', '5 (2 great)']);
  });

  it('give one year, or two, and days before a year is out', () => {
    const summary = fresh();
    expect(lifeSpanWords(world, summary)).toMatch(/^\d{4} \u00b7 0 days at sea \u00b7 aged \d+$/);
    const later = { ...summary, endDay: summary.startDay + 400, yearsAtSea: { years: 1, days: 35 } };
    expect(lifeSpanWords(world, later)).toMatch(/^\d{4} to \d{4} \u00b7 1 year at sea/);
  });
});

describe('a house in the table', () => {
  it('is faint only where nothing was made of it', () => {
    const house = fresh().patrons[0]!;
    expect(houseUntouched(house)).toBe(true);
    for (const made of [{ debt: 1 }, { title: 'Agent' }] satisfies Partial<PatronSummary>[]) {
      expect(houseUntouched({ ...house, ...made })).toBe(false);
    }
  });

  it('lists the tiers held in one phrase', () => {
    const house = fresh().patrons[0]!;
    const held = (['house', 'compound', 'land'] as const).map((tier) => ({ tier })) as PatronSummary['properties'];
    expect(houseWords({ ...house, properties: held })[3]).toBe('House, compound and land');
    expect(houseWords(house).slice(2)).toEqual(['\u2014', '\u2014', '\u2014']);
  });
});
