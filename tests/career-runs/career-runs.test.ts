// The 45-career run inside `npm run check`. `npm run career-runs` does the full run.

import { describe, expect, it } from 'vitest';
import { runSimulatedCareers } from '../../tools/career-runs/run-all.ts';
import { PLAYERS } from '../../tools/career-runs/players.ts';
import { readSettings } from '../../tools/career-runs/settings.ts';
import { careerRunsWorld } from '../../tools/career-runs/world.ts';

const settings = readSettings();

describe(`the ${settings.shortCareers}-career run inside \`npm run check\``, () => {
  it(`plays ${settings.shortCareers} careers to 1519 with no failed check`, async () => {
    const { results, runFailures } = await runSimulatedCareers(settings, settings.shortCareers, (k) => k < settings.shortReplayFirst);
    expect(results).toHaveLength(settings.shortCareers);
    expect(results.flatMap((result) => result.failures).slice(0, 10)).toEqual([]);
    expect(results.reduce((sum, result) => sum + result.failureCount, 0)).toBe(0);
    // Every player and port is dealt, and the careers were in fact played.
    expect(runFailures).toEqual([]);
    expect(results.every((result) => result.retired)).toBe(true);
    expect(new Set(results.map((result) => result.player)).size).toBe(PLAYERS.length);
    expect(new Set(results.map((result) => result.port)).size).toBe(careerRunsWorld().ports.length);
    for (const result of results) expect(result.daysAtSea + result.daysInPort).toBeGreaterThan(14_000);
  }, 300_000);
});
