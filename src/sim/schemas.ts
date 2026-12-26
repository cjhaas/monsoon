import { z } from 'zod';

const id = z.string().regex(/^[a-z]+(-[a-z]+)*$/, 'must be lower-case words joined by hyphens');
const name = z.string().min(1);
const positiveWhole = z.int().positive();

export const portSchema = z.strictObject({
  id,
  name,
  longitude: z.number().min(-180).max(180).describe('degrees east'),
  latitude: z.number().min(-90).max(90).describe('degrees north'),
  labelSide: z.enum(['left', 'top', 'right', 'bottom']).describe('side of the town its name is drawn'),
  picture: z.string().regex(/^[\w-]+\.webp$/, 'must name a .webp file').describe('the view of the port, in src/ui/assets/ports'),
  lies: name.describe('where the port lies, in a sentence shown to the player; no rule reads it'),
});

export const goodSchema = z.strictObject({
  id,
  name,
  holdSpace: positiveWhole.describe('hold units taken by one unit of the good'),
});

export const shipSchema = z
  .strictObject({
    id,
    name,
    holdSpace: positiveWhole.describe('hold units'),
    baseSpeed: positiveWhole.describe('kilometers per day with a moderate following wind'),
    windwardAbility: z
      .number()
      .positive()
      .max(1)
      .describe('fraction of base speed made good against the wind'),
    crewNeeded: positiveWhole.describe('people needed to sail at full speed'),
    crewMaximum: positiveWhole.describe('most people aboard'),
    sturdiness: positiveWhole.describe('hull points when undamaged'),
    price: positiveWhole.describe('silver'),
    hull: z.enum(['sewn', 'nailed']),
    soldAt: z.array(id).min(1).describe('ids of the ports that sell this ship'),
  })
  .refine((ship) => ship.crewNeeded <= ship.crewMaximum, {
    path: ['crewNeeded'],
    message: 'is more than crewMaximum',
  });

export type Port = z.infer<typeof portSchema>;
export type Good = z.infer<typeof goodSchema>;
export type Ship = z.infer<typeof shipSchema>;
