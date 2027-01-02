import { z } from 'zod';
import { isValidDate } from './calendar.ts';

export const configSchema = z.strictObject({
  stepsPerDay: z.int().positive(),
  reckoningStepsPerDay: z.int().positive().describe('times a day the wind is read afresh, and steps a day voyages are estimated in'),
  startDate: z
    .strictObject({ year: z.int(), month: z.int(), day: z.int() })
    .refine(isValidDate, 'not a calendar date'),
  secondsPerDayAt1x: z.number().positive(),
  speedSettings: z.array(z.number().positive()).min(1),
  defaultStartPort: z.string().min(1),
  starterShip: z.string().min(1),
  startingCrew: z.int().positive(),
  startingSilver: z.int().nonnegative(),
  startingSupplyDays: z.int().nonnegative().describe('days of food and water aboard for the starting crew'),
  maxStepsPerFrame: z.int().positive().describe('most steps the sailing clock passes in one drawn frame'),
  maxStepsPerCommand: z.int().positive().describe('most time steps one command may advance'),
  saveVersionsKept: z.int().nonnegative().describe('earlier versions kept of each save'),
  saveSlots: z.int().positive().describe('manual save slots, not counting the autosave'),
  autosaveEveryDays: z.int().positive().describe('game days after which the game saves itself again'),
  longWaitWeeks: z.int().positive().describe('a wind change further off than this is listed and spoken of as far off'),
  ledgerOldDays: z.int().positive().describe('prices in the ledger seen more than this many days ago are marked old'),
});

export type Config = z.infer<typeof configSchema>;

/** Throws a ZodError naming the field if `raw` is not a valid config. */
export function parseConfig(raw: unknown): Config {
  return configSchema.parse(raw);
}
