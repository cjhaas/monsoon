import { describe, expect, it } from 'vitest';
import { noSea, type CareerResult, type Voyage } from '../../tools/career-runs/career.ts';
import { buildReport, spread } from '../../tools/career-runs/report.ts';
import { testWorld } from '../rules/helpers';

const world = testWorld();

const career = (changes: Partial<CareerResult>): CareerResult => ({
  seed: 1, player: 'ledger-trader', port: 'calicut', failures: [], failureCount: 0, finalHash: '', silver: 0, worth: 0,
  daysAtSea: 0, daysInPort: 0, voyagesCompleted: 0, stakes: 0, hunger: 0, thirst: 0, deserted: 0, shipsBought: 0, calls: 0,
  bought: {}, sold: {}, profit: {}, trades: {}, voyages: [], favours: {}, failReasons: {}, audiences: {}, standing: {},
  titles: [], property: [], propertySpent: 0, yearlyYield: 0, age: 0, score: 0, closingLine: 0, debtsBegun: 0,
  owingAtEnd: 0, retired: true, mostSilver: 0, sea: noSea(), ...changes,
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

describe('the report of the simulated careers', () => {
  it('heads with the careers, the failures and the time', () => {
    expect(report).toContain('Careers: 2. Failed checks: 3. Run time: 12.3 s.');
    expect(report).toContain('- seed 2, ledger-trader, from Calicut, day 7 (8 October 1480): Silver is -1.');
  });

  it('gives low, middle and high and the averages for a player', () => {
    expect(spread([5, 1, 9])).toEqual(['1', '5', '9']);
    expect(spread([])).toEqual(['-', '-', '-']);
    expect(row('ledger-trader')).toBe(
      '| ledger-trader | 2 | 100 / 100 / 500 | 200 / 200 / 900 | 15 / 20 | 4 | 1 (50% none) | 2 / 0.5 / 0 | 0 | 0 |',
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

const tally = (offered: number, taken: number, done: number, failed: number, held = 0) =>
  ({ offered, taken, done, failed, held });
const heard = (asked: number, nothing: number, drawn: number, drawnNothing: number) => ({ asked, nothing, drawn, drawnNothing });

describe('the report of favours and retirement', () => {
  const careers = [
    career({
      player: 'courtier', worth: 500, age: 60, score: 9, closingLine: 2, propertySpent: 6000, yearlyYield: 200,
      favours: { 'aden|deliver|ordinary': tally(4, 3, 2, 1), 'aden|envoy|ordinary': tally(1, 1, 0, 0, 1), 'calicut|deliver|great': tally(2, 1, 1, 0) },
      failReasons: { 'deliver|last day passed with the goods not aboard': 1 },
      audiences: { 'aden|1': heard(4, 2, 2, 1), 'calicut|2': heard(2, 0, 1, 0) },
      standing: { aden: { band: 'trusted', highest: 'favoured' } },
      titles: ['aden'], property: [{ patron: 'aden', tier: 'house' }],
    }),
    career({
      player: 'courtier', worth: 100, age: 60, debtsBegun: 1, owingAtEnd: 50,
      favours: { 'aden|deliver|ordinary': tally(2, 2, 2, 0) },
      standing: { aden: { band: 'stranger', highest: 'stranger' } },
    }),
    career({ player: 'season-trader', worth: 1000, age: 60 }),
  ];
  const text = buildReport(world, careers, { seconds: 1, startingSilver: 1500, runFailures: ['Too few.'] });
  const section = (title: string) => text.split(`\n## ${title}`)[1]!.split('\n## ')[0]!;
  const line = (title: string, start: string) => section(title).split('\n').find((each) => each.startsWith(`| ${start} |`));

  it('counts the run\u2019s own failures', () => {
    expect(text).toContain('Failed checks: 1.');
    expect(text).toContain('- the run as a whole: Too few.');
  });

  it('tables favours by kind and patron, great ones apart, and why they failed', () => {
    expect(line('Favours', 'deliver')).toBe('| deliver | 8 | 6 | 5 | 1 | 0 | 83% |');
    expect(line('Favours', 'the Emir of Aden')).toBe('| the Emir of Aden | 7 | 6 | 4 | 1 | 1 | 80% |');
    expect(section('Favours').split('### Great favours, by kind')[1]).toContain('| deliver | 2 | 1 | 1 | 0 | 0 | 100% |');
    expect(line('Why favours failed', 'deliver')).toBe('| deliver | last day passed with the goods not aboard | 1 |');
  });

  it('gives the share of audiences with nothing, by patron and month', () => {
    expect(line('Audiences', 'the Emir of Aden')).toBe('| the Emir of Aden | 4 | 50% | 2 | 50% |');
    expect(line('Audiences', 'February')).toBe('| February | 2 | 0% | 1 | 0% |');
  });

  it('gives the standing reached, and titles and property', () => {
    expect(line('Standing reached', 'the Emir of Aden')).toBe('| the Emir of Aden | 50% | 0% | 50% | 0% | 0% | Favored | 50% |');
    expect(section('Titles and property')).toContain('Careers ending with property: 1 of 2 (50%).');
    expect(line('Titles and property', 'the Emir of Aden')).toBe('| the Emir of Aden | 1 | 1 | 0 | 0 |');
    expect(line('Titles and property', 'Silver spent on property')).toBe('| Silver spent on property | 0 | 0 | 0 | 0 | 6000 |');
  });

  it('gives age, wealth, closing lines and debts, and sets the courtier beside the season trader', () => {
    expect(line('Wealth at retirement', 'courtier')).toBe('| courtier | 100 | 100 | 100 | 100 | 500 |');
    expect(section('Wealth at retirement')).toContain('10% of the season trader');
    expect(line('Age at retirement', 'season-trader')).toBe('| season-trader | 60 | 60 | 60 | 60 | 60 |');
    expect(line('Life summary: closing lines', '3 (8)')).toBe('| 3 (8) | 0 | 1 |');
    expect(line('Debts to houses', 'courtier')).toBe('| courtier | 2 | 1 | 1 | 2 |');
  });
});
