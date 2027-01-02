// The shape of data/settlements.json: the small places on the coast, found by sighting them.

import { z } from 'zod';
import { tileSchema } from './grid.ts';

const id = z.string().regex(/^[a-z]+(-[a-z]+)*$/, 'must be lower-case words joined by hyphens');
const positiveWhole = z.int().positive();

export const settlementSchema = z.strictObject({
  id,
  name: z.string().min(1),
  longitude: z.number().min(-180).max(180).describe('degrees east'),
  latitude: z.number().min(-90).max(90).describe('degrees north'),
  anchorage: tileSchema.describe('the sea tile where ships lie, which is what must come into sight'),
  labelSide: z.enum(['left', 'top', 'right', 'bottom']).describe('side of the huts its name is drawn'),
  lies: z.string().min(1).describe('where it lies, in a sentence shown to the player; no rule reads it'),
  foodPricePer100: positiveWhole.describe('silver for 100 rations of food'),
  waterPricePer100: positiveWhole.describe('silver for 100 rations of water'),
  sells: z.strictObject({
    good: id,
    price: positiveWhole.describe('silver the captain pays for a unit'),
    stock: positiveWhole.describe('most units to be had at once'),
    restockDays: positiveWhole.describe('one unit comes back each this many days'),
  }),
  buys: z.array(z.strictObject({
    good: id,
    price: positiveWhole.describe('silver the captain is paid for a unit'),
    units: positiveWhole.describe('most units it will take before it wants no more'),
    recoverDays: positiveWhole.describe('it wants one unit more each this many days'),
  })),
});

export type Settlement = z.infer<typeof settlementSchema>;
