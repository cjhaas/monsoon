import { z } from 'zod';

const ring = z.array(z.array(z.number()).length(2)).min(3);

export const coastSchema = z.strictObject({
  polygons: z.array(z.array(ring).min(1)).min(1).describe('each the outer ring first, then any lakes'),
});

export type CoastData = z.infer<typeof coastSchema>;
