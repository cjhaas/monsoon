import { z } from 'zod';

const fromZero = z.int().nonnegative();

export const harbourSchema = z.strictObject({
  springTurnName: z.string().min(1),
  autumnTurnName: z.string().min(1),
  forecastMaxWidthDays: fromZero.describe('widest span of days forecast for a wind change'),
  estimateWarnDays: z.int().positive().describe('days the worst reckoning of a voyage must be over the usual one to be told'),
  forecastWidthPerDayAhead: z.number().nonnegative().describe('days of width for each day the change is away'),
  repairSilverPerHullPoint: fromZero.describe('silver'),
  repairHullPointsPerDay: z.int().positive(),
  tradeInFraction: z.number().min(0).max(1).describe('share of its price an undamaged ship fetches'),
  stakeSilver: fromZero.describe('advanced to a captain in port with no silver and no cargo'),
  stakeMinDaysApart: fromZero.describe('fewest days from one stake to the next'),
  rumourDays: z.int().positive().describe('days a tavern rumour speaks of the same port'),
});

export type HarbourData = z.infer<typeof harbourSchema>;
