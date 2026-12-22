// What the soak test can be tuned by: data/soak.json. It is no part of the game's world.

import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { isValidDate } from '../../src/sim/index.ts';

const count = z.int().positive();
const fromZero = z.number().nonnegative();

export const soakSchema = z.strictObject({
  endDate: z.strictObject({ year: z.int(), month: z.int(), day: z.int() }).refine(isValidDate, 'not a calendar date'),
  shortCareers: count,
  fullCareers: count,
  shortReplayFirst: z.int().nonnegative(),
  fullReplayEvery: count,
  maxDaysKeptInPort: count,
  workerYoungGenerationMb: count,
  maxCommandsWithoutTime: count.describe('a player sending more than this in one moment is stuck'),
  trader: z.strictObject({
    supplyMarginFraction: fromZero,
    supplyExtraDays: fromZero,
    reserveDays: fromZero.describe('days of wages and port charges kept back from buying cargo'),
    repairBelowHull: z.number().min(0).max(1),
    unitsPerGood: count,
    minMarginFraction: fromZero,
    unknownPortValue: fromZero,
    upgradeSilverMultiple: z.number().positive(),
    waitSleepDays: count,
    silverPerHeadHired: z.number().positive().describe('silver held for each of the crew hired up to'),
  }),
  seasonTrader: z.strictObject({
    slowestAccepted: z.number().positive().describe('times the days the ship would take at her base speed'),
    shortVoyageDays: fromZero.describe('a voyage this short is taken whatever the wind'),
    closingMarginFraction: fromZero,
  }),
  waiter: z.strictObject({
    daysAfterTurn: count,
    partners: z.record(z.string(), z.string()).describe('by start port, the port across the sea'),
  }),
  random: z.strictObject({
    maxAdvanceDays: count,
    seaPointChance: z.number().min(0).max(1),
    otherCommandsPerWait: count,
  }),
});

export type SoakSettings = z.infer<typeof soakSchema>;

export function readSettings(url = new URL('../../data/soak.json', import.meta.url)): SoakSettings {
  return soakSchema.parse(JSON.parse(readFileSync(url, 'utf8')));
}
