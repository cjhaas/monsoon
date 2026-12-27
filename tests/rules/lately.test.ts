import { describe, expect, it } from 'vitest';
import { addEvent, eventWords, perilWarnings, type LogEntry } from '../../src/ui/sailing-words';
import { toDayNumber, type SimEvent } from '../../src/sim';
import { testWorld } from './helpers';

const lines = (log: LogEntry[]) => log.map((entry) => [entry.day, eventWords(entry.event, entry.days).text]);
const owed = (amount: number): SimEvent => ({ type: 'wagesUnpaid', owed: amount });
const left: SimEvent = { type: 'crewLeft', count: 1 };

describe('what happened lately', () => {
  it('gives a run of days one line each, though they come in turn', () => {
    const log: LogEntry[] = [];
    for (let day = 1; day <= 12; day += 1) {
      addEvent(log, day, owed(24 * day), day - 1);
      addEvent(log, day, left, day - 1);
    }
    expect(lines(log)).toEqual([
      [12, '⚠ Wages went unpaid for 12 days; 288 silver is owed.'],
      [12, '⚠ −12 crew over 12 days, gone over unpaid wages'],
    ]);
  });

  it('does the same for a gale’s damage and for deaths of one cause', () => {
    const log: LogEntry[] = [];
    for (const day of [5, 6, 7]) {
      addEvent(log, day, { type: 'hullDamaged', points: 3, cause: 'gale' }, day - 1);
      addEvent(log, day, { type: 'crewDied', count: 1, cause: day === 7 ? 'thirst' : 'hunger' }, day - 1);
    }
    expect(lines(log)).toEqual([
      [6, '⚠ −2 crew over 2 days, dead of hunger'],
      [7, '⚠ Hull damaged by a gale over 3 days: −9 points'],
      [7, '⚠ −1 crew, dead of thirst'],
    ]);
  });

  it('says what did the damage, and starts a new line when that changes', () => {
    const log: LogEntry[] = [];
    const coast = 'West coast of India';
    const wear = (day: number, cause: 'gale' | 'closed' | 'both', points = 2) => addEvent(
      log, day, { type: 'hullDamaged', points, cause, ...(cause === 'gale' ? {} : { coast }) }, day - 1,
    );
    wear(1, 'gale');
    wear(2, 'closed');
    wear(3, 'closed');
    wear(4, 'both', 4);
    wear(5, 'gale', 1);
    expect(lines(log)).toEqual([
      [1, '⚠ Hull damaged by a gale: −2 points'],
      [3, '⚠ Hull damaged on the closed west coast of India over 2 days: −4 points'],
      [4, '⚠ Hull damaged by a gale on the closed west coast of India: −4 points'],
      [5, '⚠ Hull damaged by a gale: −1 point'],
    ]);
  });

  it('starts a new line after a day without, and after a debt is paid off', () => {
    const log: LogEntry[] = [];
    addEvent(log, 1, owed(24), 0);
    addEvent(log, 4, owed(24), 3);
    expect(log).toHaveLength(2);
    addEvent(log, 5, { type: 'stakeGiven', silver: 500, settled: 24 }, 4);
    addEvent(log, 5, owed(10), 4);
    expect(lines(log).map(([, text]) => text)).toHaveLength(4);
  });

  it('follows a long wait straight on from the day it began', () => {
    const log: LogEntry[] = [];
    addEvent(log, 10, owed(24), 9);
    addEvent(log, 40, owed(48), 10);
    expect(lines(log)).toEqual([[40, '⚠ Wages went unpaid for 2 days; 48 silver is owed.']]);
  });
});

describe('the words for standing', () => {
  const band = (type: 'bandGained' | 'bandLost'): SimEvent =>
    ({ type, patron: 'aden', shownAs: 'the Emir of Aden', band: 'trusted', bandName: 'Trusted' });

  it('names the band gained, and is no loss', () => {
    expect(eventWords(band('bandGained'))).toEqual({
      text: 'Your standing with the Emir of Aden has risen to Trusted', loss: false,
    });
  });

  it('marks a band lost as a loss', () => {
    expect(eventWords(band('bandLost'))).toEqual({
      text: '⚠ Your standing with the Emir of Aden has fallen below Trusted', loss: true,
    });
  });

  it('marks a favour failed as a loss, and one done as none', () => {
    const patron = { patron: 'aden', shownAs: 'the Emir of Aden', favour: 1, standing: 3 };
    expect(eventWords({ type: 'favourFailed', ...patron }).loss).toBe(true);
    expect(eventWords({ type: 'favourDone', ...patron, payment: 700 })).toEqual({
      text: 'The favor for the Emir of Aden is done: +700 silver', loss: false,
    });
  });
});

describe('the warnings of a course', () => {
  const world = testWorld();
  const coast = 'West coast of India';
  const june = (date: number) => toDayNumber({ year: 1481, month: 6, day: date }, world.config.startDate);
  const peril = (cause: 'gale' | 'closed' | 'both', points: number, days: number, first: number, last: number) =>
    ({ cause, points, days, first, last, ...(cause === 'gale' ? {} : { coast }) });

  it('says the place, the cause and the points of each', () => {
    expect(perilWarnings(world, [
      peril('gale', 8, 4, june(29), june(29) + 3),
      peril('closed', 2, 1, june(1), june(1)),
    ], 100)).toEqual([
      '⚠ Gales on the way in June and July: expect about 8 hull points lost.',
      '⚠ The course runs 1 day along the closed west coast of India: expect about 2 hull points lost.',
    ]);
    expect(perilWarnings(world, [peril('both', 16, 4, june(10), june(13))], 100))
      .toEqual(['⚠ Gales on the closed west coast of India in June: expect about 16 hull points lost.']);
    expect(perilWarnings(world, [peril('closed', 6, 3, june(1), june(3)), peril('both', 8, 2, june(10), june(11))], 100)).toEqual([
      '⚠ The course runs 5 days along the closed west coast of India, with gales in June: expect about 14 hull points lost.',
    ]);
  });

  it('says when that would be all the hull has, and nothing of no peril', () => {
    expect(perilWarnings(world, [peril('closed', 8, 4, june(1), june(4))], 8)).toEqual([
      '⚠ The course runs 4 days along the closed west coast of India: expect about 8 hull points lost. That would leave the hull at nothing.',
    ]);
    expect(perilWarnings(world, [], 0)).toEqual([]);
  });
});
