import { z } from 'zod';

const fromZero = z.int().nonnegative();
const positive = z.int().positive();

export const upkeepSchema = z.strictObject({
  foodPerCrewPerDay: positive.describe('rations eaten by each person each day at sea'),
  waterPerCrewPerDay: positive.describe('rations drunk by each person each day at sea'),
  foodRationsPerHoldUnit: positive,
  waterRationsPerHoldUnit: positive,
  deathsPerDayWithoutFood: fromZero.describe('people'),
  deathsPerDayWithoutWater: fromZero.describe('people'),
  minimumCrew: positive.describe('the crew never falls below this'),
  portUpkeepPerCrewPerDay: fromZero.describe('silver, in port'),
  wagePerCrewPerDay: fromZero.describe('silver'),
  crewLeavingPerDayWhenOwed: fromZero.describe('people, in port while anything is owed'),
  hireCostPerCrew: fromZero.describe('silver'),
  foodPricePer100: fromZero.describe('silver for 100 rations'),
  waterPricePer100: fromZero.describe('silver for 100 rations'),
  supplyDaysOffered: z.array(positive).min(1).describe('days of food and water, one market button for each'),
});

export type UpkeepData = z.infer<typeof upkeepSchema>;
