// The display settings of the screen of a new game, from data/start-screen.json. They choose
// what the screen says and no rule of the game reads them, so their schema is here.

import { z } from 'zod';
import settings from '../../data/start-screen.json' with { type: 'json' };

export const startScreenSchema = z.strictObject({
  cheapGoodsNamed: z.int().positive().describe('most goods named as cheap at a port'),
  cheapGoodsRank: z.int().positive().describe('a good is named where the port\u2019s price is among this many of the lowest'),
});

export type StartScreenSettings = z.infer<typeof startScreenSchema>;

export const START_SCREEN: StartScreenSettings = settings;

/** What is wrong with the settings, in the manner of the game\u2019s other data problems. */
export function startScreenProblems(raw: unknown = settings): string[] {
  const checked = startScreenSchema.safeParse(raw);
  return checked.success ? [] : checked.error.issues.map(
    (issue) => `start-screen.json, field ${issue.path.join('.') || '(whole file)'}: ${issue.message}`);
}
