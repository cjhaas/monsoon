// The short soak. `npm run soak` runs the full one.

import { describe, expect, it } from 'vitest';
import { runSoak } from '../../tools/soak/run-soak.ts';
import { PLAYERS } from '../../tools/soak/players.ts';
import { readSettings } from '../../tools/soak/settings.ts';
import { soakWorld } from '../../tools/soak/world.ts';

const settings = readSettings();

describe('the short soak', () => {
  it(`plays ${settings.shortCareers} careers to 1519 with no failed check`, async () => {
    const { results, runFailures } = await runSoak(settings, settings.shortCareers, (k) => k < settings.shortReplayFirst);
    expect(results).toHaveLength(settings.shortCareers);
    expect(results.flatMap((result) => result.failures).slice(0, 10)).toEqual([]);
    expect(results.reduce((sum, result) => sum + result.failureCount, 0)).toBe(0);
    // Every player and port is dealt, and the careers were in fact played.
    expect(runFailures).toEqual([]);
    expect(results.every((result) => result.retired)).toBe(true);
    expect(new Set(results.map((result) => result.player)).size).toBe(PLAYERS.length);
    expect(new Set(results.map((result) => result.port)).size).toBe(soakWorld().ports.length);
    for (const result of results) expect(result.daysAtSea + result.daysInPort).toBeGreaterThan(14_000);
  }, 300_000);
});
