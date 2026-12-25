import { fileURLToPath } from 'node:url';
import type { World } from '../../src/sim/index.ts';
import { readWorld } from '../../src/shell/read-data.ts';

export function careerRunsWorld(): World {
  const result = readWorld(fileURLToPath(new URL('../../data', import.meta.url)));
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.world;
}
