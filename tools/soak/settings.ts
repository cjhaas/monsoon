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
  retireWithinDays: count.describe('days after the end date in which a career must have reached a port and retired'),
  courtier: z.strictObject({
    reserveSilver: fromZero.describe('silver kept back when buying property or giving a gift'),
    workingSilver: fromZero.describe('silver not spent on a favour\u2019s goods'),
    giftSpareSilver: fromZero.describe('silver above the reserve before a gift is given'),
    waitFirstDays: z.int().nonnegative().describe('the longest she lies in the house\u2019s port waiting for the first day'),
    minShareWithHouse: z.number().min(0).max(1).describe('courtier careers that must end holding property'),
    supplyMarginFraction: fromZero.describe('share of a leg\u2019s days added when food and water are bought'),
    supplyExtraDays: fromZero.describe('days added as well'),
    changeMarginFraction: fromZero.describe('the share for a leg begun near a usual day of change of the wind'),
    changeExtraDays: fromZero.describe('the days for such a leg'),
    nearChangeDays: fromZero.describe('days either side of a usual day of change that count as near it'),
    turnHomeSpareDays: fromZero.describe('with goods waiting for a first day, days in hand at which she turns for home'),
    windUpDays: fromZero.describe('days before the end date, over the voyage, at which she sets out to pay a house'),
    idleDays: count.describe('days in one port with nothing worth carrying before she moves on regardless'),
    latelyDays: fromZero.describe('a port traded at within these days is not moved on to'),
    windGrainDays: count.describe('a leg by ports between is reckoned once for so many days of the year'),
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
