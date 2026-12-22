import { describe, expect, it } from 'vitest';
import type { CareerResult, Voyage } from '../../tools/soak/career.ts';
import { buildReport, spread } from '../../tools/soak/report.ts';
import { testWorld } from '../rules/helpers';

const world = testWorld();

const career = (changes: Partial<CareerResult>): CareerResult => ({
  seed: 1, player: 'ledger-trader', port: 'calicut', failures: [], failureCount: 0, finalHash: '', silver: 0, worth: 0,
  daysAtSea: 0, daysInPort: 0, voyagesCompleted: 0, stakes: 0, hunger: 0, thirst: 0, deserted: 0, shipsBought: 0,
  bought: {}, sold: {}, profit: {}, trades: {}, voyages: [], ...changes,
});

const voyage = (from: string, to: string, month: number, date: number, days: number, lostCrew = false): Voyage =>
  ({ from, to, month, date, days, lostCrew });

const results = [
  career({
    silver: 100, worth: 200, daysAtSea: 10, daysInPort: 30, voyagesCompleted: 3, stakes: 2, hunger: 4, thirst: 1,
    bought: { pepper: 10 }, sold: { pepper: 8 }, profit: { pepper: 100 }, trades: { 'calicut|aden': 100 },
    voyages: [
      voyage('mombasa', 'calicut', 4, 24, 26), voyage('mombasa', 'calicut', 5, 2, 30, true),
      voyage('mombasa', 'calicut', 6, 1, 99), voyage('calicut', 'mombasa', 1, 5, 22),
      voyage('aden', 'mombasa', 10, 8, 20), voyage('aden', 'mombasa', 10, 19, 50),
    ],
  }),
  career({
    seed: 2, silver: 500, worth: 900, daysAtSea: 20, daysInPort: 10, voyagesCompleted: 5, bought: { pepper: 2 },
    failureCount: 3,
    failures: [{ seed: 2, player: 'ledger-trader', port: 'calicut', day: 7, date: '8 October 1480', problem: 'Silver is -1.' }],
    voyages: [voyage('mombasa', 'calicut', 5, 31, 28)],
  }),
];
const report = buildReport(world, results, { seconds: 12.34, startingSilver: 1500 });
const row = (start: string) => report.split('\n').find((line) => line.startsWith(`| ${start}`));

describe('the soak report', () => {
  it('heads with the careers, the failures and the time', () => {
    expect(report).toContain('Careers: 2. Failed checks: 3. Run time: 12.3 s.');
    expect(report).toContain('- seed 2, ledger-trader, from Calicut, day 7 (8 October 1480): Silver is -1.');
  });

  it('gives low, middle and high and the averages for a player', () => {
    expect(spread([5, 1, 9])).toEqual(['1', '5', '9']);
    expect(spread([])).toEqual(['-', '-', '-']);
    expect(row('ledger-trader')).toBe(
      '| ledger-trader | 2 | 100 / 100 / 500 | 200 / 200 / 900 | 15 / 20 | 4 | 1 (50% none) | 2 / 0.5 / 0 | 0 |',
    );
  });

  it('counts a recorded route only within its months and days', () => {
    expect(row('Mombasa → Calicut | April–May')).toContain('| 3 | 26 | 28 | 30 | 1 |');
    expect(row('Calicut → Mombasa, Kilwa | December–February')).toContain('| 1 | 22 | 22 | 22 | 0 |');
    expect(row('Aden → Mombasa, Mogadishu | 8–18 October')).toContain('| 1 | 20 | 20 | 20 | 0 |');
  });

  it('tables a route and month only from 5 voyages', () => {
    expect(row('Mombasa → Calicut | 5')).toBeUndefined();
    const many = [career({ voyages: Array.from({ length: 5 }, (_, i) => voyage('goa', 'aden', 3, i + 1, 10 + i)) })];
    expect(buildReport(world, many, { seconds: 1, startingSilver: 1500 })).toContain('| Goa → Aden | 3 | 5 | 10 | 12 | 14 | 0 |');
  });

  it('totals the trade and names what looks wrong', () => {
    expect(row('Pepper')).toBe('| Pepper | 12 | 8 | 12.5 |');
    expect(row('Calicut → Aden | 100')).toBeDefined();
    expect(report).toContain('- No trader ever bought horses.');
    expect(report).toContain('- The ledger-trader player ends poorer than it started: middle final worth 200, against 1500.');
  });
});
