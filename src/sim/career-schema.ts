// The captain's age, the end of the career and the reckoning of a life.

import { z } from 'zod';

const positive = z.int().positive();

export const careerSchema = z.strictObject({
  startAge: positive.describe('the captain\u2019s age on the first day'),
  careerLastYear: positive.describe('the last calendar year in which the captain trades'),
  silverPerPoint: positive.describe('silver that earns one point of the score'),
  silverPointsMax: positive.describe('the most points silver can earn'),
  closingLines: z
    .array(z.strictObject({ fromScore: z.int().nonnegative().describe('lowest score for the line'), line: z.string().min(1) }))
    .length(6)
    .superRefine((rows, context) => {
      rows.forEach((row, index) => {
        const fault = (message: string) => context.addIssue({ code: 'custom', path: [index, 'fromScore'], message });
        if (index === 0 && row.fromScore !== 0) fault('the first line must start at 0');
        if (index > 0 && row.fromScore <= rows[index - 1]!.fromScore) fault('must be above the line before');
      });
    }),
});

export type CareerData = z.infer<typeof careerSchema>;
