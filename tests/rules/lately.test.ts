import { describe, expect, it } from 'vitest';
import { addEvent, eventWords, type LogEntry } from '../../src/ui/sailing-words';
import type { SimEvent } from '../../src/sim';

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
      addEvent(log, day, { type: 'hullDamaged', points: 3 }, day - 1);
      addEvent(log, day, { type: 'crewDied', count: 1, cause: day === 7 ? 'thirst' : 'hunger' }, day - 1);
    }
    expect(lines(log)).toEqual([
      [6, '⚠ −2 crew over 2 days, dead of hunger'],
      [7, '⚠ Hull damaged over 3 days: −9 points'],
      [7, '⚠ −1 crew, dead of thirst'],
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
      text: 'The favour for the Emir of Aden is done: +700 silver', loss: false,
    });
  });
});
