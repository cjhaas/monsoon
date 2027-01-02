import { z } from 'zod';

const fraction = z.number().positive().max(1);
const wholeFromZero = z.int().nonnegative();

export const sailingSchema = z.strictObject({
  acrossFactor: fraction.describe('speed with the wind on the beam, against speed with it behind'),
  strengthFactors: z
    .array(z.tuple([z.number().min(0).max(4), z.number().positive()]))
    .min(2)
    .refine(
      (points) =>
        points[0]?.[0] === 0 &&
        points.at(-1)?.[0] === 4 &&
        points.every((point, i) => i === 0 || point[0] > (points[i - 1]?.[0] ?? 0)),
      'strengths must rise from 0 to 4',
    )
    .describe('[wind strength, speed factor] points; straight lines between them'),
  hullSlowestFactor: fraction.describe('speed factor with no hull left'),
  hullWarnBelow: fraction.describe('the screens warn of a hull below this share of a new one'),
  crewSlowestFactor: fraction.describe('speed factor with no crew'),
  minSpeedKmPerDay: z.number().positive().describe('a ship always makes this much'),
  galeStrengthName: z.string().min(1).describe('the wind level that damages a ship at sea'),
  galeDamagePerDay: wholeFromZero.describe('hull points'),
  closedZoneDamagePerDay: wholeFromZero.describe('hull points, inside a closed zone'),
  sightKm: z.number().positive().describe('how far the captain sees, the same in every weather'),
  lowStoresDays: wholeFromZero.describe('food or water under this many days is shown in the warning look'),
});

export type SailingData = z.infer<typeof sailingSchema>;
