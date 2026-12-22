import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/sim';
import { readData } from './helpers';

const raw = readData('config.json') as Record<string, unknown>;

describe('config', () => {
  it('loads the real file', () => {
    expect(parseConfig(raw)).toEqual(raw);
  });

  it.each([
    ['an unknown extra field', { ...raw, windiness: 3 }, /windiness/],
    ['steps per day of 0', { ...raw, stepsPerDay: 0 }, /stepsPerDay/],
    ['a start date that does not exist', { ...raw, startDate: { year: 1480, month: 2, day: 29 } }, /startDate/],
    ['no speeds', { ...raw, speedSettings: [] }, /speedSettings/],
    ['a missing field', { ...raw, defaultStartPort: undefined }, /defaultStartPort/],
  ])('refuses %s', (_name, broken, message) => {
    expect(() => parseConfig(broken)).toThrow(message);
  });
});
