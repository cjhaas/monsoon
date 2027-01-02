import { z } from 'zod';
import { isValidDate } from './calendar.ts';

const id = z.string().regex(/^[a-z]+(-[a-z]+)*$/, 'must be lower-case words joined by hyphens');
const whole = z.int().nonnegative();
const polygon = z
  .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]))
  .min(3)
  .describe('corners as [longitude, latitude]');

// A month and day of any year (years are all alike).
const yearDay = z
  .strictObject({ month: z.int(), day: z.int() })
  .refine(({ month, day }) => isValidDate({ year: 1, month, day }), 'not a calendar day');

export const windSchema = z
  .strictObject({
    levels: z
      .array(z.strictObject({ name: z.string().min(1), from: z.number().min(0).max(4) }))
      .min(1)
      .describe('strength names: each holds from its number up to the next'),
    turns: z.strictObject({ spring: yearDay, autumn: yearDay }).describe('usual days of the turns'),
    maxShiftDays: whole.describe('most days a turn comes early or late'),
    fullShiftDays: whole.describe('days either side of a turn that move by the whole shift'),
    taperDays: z.int().positive().describe('days either side of a turn beyond which nothing moves'),
    closedZones: z.array(
      z.strictObject({
        id,
        name: z.string().min(1),
        closes: yearDay.describe('usual first closed day; moves with the spring turn'),
        opens: yearDay.describe('usual first open day; moves with the autumn turn'),
        polygon,
        reachDegrees: z.number().positive().max(1.4).optional()
          .describe('how far from the mainland shore the water is closed; absent, all of the outline'),
        standOffDegrees: z.number().nonnegative().max(0.5).optional()
          .describe('how far outside the closed water a held heading stops and a plotted course keeps; absent, not at all'),
      }),
    ),
    regions: z
      .array(
        z.strictObject({
          id,
          name: z.string().min(1),
          polygon,
          months: z
            .array(
              z.strictObject({
                toward: z.number().min(0).lt(360).describe('compass bearing the wind blows toward'),
                strength: z.number().min(0).max(4),
              }),
            )
            .length(12)
            .describe('January to December, each the wind on the 15th'),
        }),
      )
      .min(1),
  })
  .superRefine((wind, context) => {
    const issue = (path: (string | number)[], message: string) =>
      context.addIssue({ code: 'custom', path, message });
    if (wind.levels[0]?.from !== 0 || wind.levels.some((level, i) => level.from < (wind.levels[i - 1]?.from ?? 0))) {
      issue(['levels'], 'must start at 0 and rise');
    }
    // Otherwise the shifted calendar could run backwards.
    if (wind.maxShiftDays >= wind.taperDays - wind.fullShiftDays) {
      issue(['taperDays'], 'must exceed fullShiftDays by more than maxShiftDays');
    }
    for (const list of ['regions', 'closedZones'] as const) {
      const seen = new Set<string>();
      wind[list].forEach((entry, i) => {
        if (seen.has(entry.id)) issue([list, i, 'id'], `duplicate id "${entry.id}"`);
        seen.add(entry.id);
      });
    }
  });

export type WindData = z.infer<typeof windSchema>;
