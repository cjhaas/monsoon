import { z } from 'zod';

const share = z.number().min(0).max(1);

const marketSchema = z.strictObject({
  port: z.string().min(1),
  good: z.string().min(1),
  price: z.int().positive().describe('silver for one unit at the resting stock'),
  stock: z.int().positive().describe('resting stock'),
  sells: z.boolean().describe('whether the port sells the good; every port buys every good'),
});

export const economySchema = z.strictObject({
  spread: z.number().nonnegative().describe('share by which buying costs more than the mid price'),
  elasticity: z.number().positive().describe('how sharply price falls as stock rises'),
  minPriceFactor: z.number().positive().max(1).describe('lowest mid price, as a share of the base price'),
  maxPriceFactor: z.number().min(1).describe('highest mid price, as a share of the base price'),
  recoveryPerDay: share.describe('share of the gap to the resting stock closed each day'),
  dailyVariation: share.describe('largest daily nudge, as a share of the resting stock'),
  markets: z.array(marketSchema).min(1).describe('one row for every port and good'),
});

export type EconomyData = z.infer<typeof economySchema>;
export type Market = z.infer<typeof marketSchema>;
