import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readWorld } from '../../src/shell/read-data';
import type { RawFiles, World } from '../../src/sim';
import { DATA_FILES, newGame, type GameState } from '../../src/sim';

export const dataDir = fileURLToPath(new URL('../../data', import.meta.url));

export function readData(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../../data/${name}`, import.meta.url), 'utf8'));
}

/** A fresh copy of every data file, for tests that break one. */
export function rawData(): RawFiles {
  return Object.fromEntries(DATA_FILES.map((file) => [file, readData(file)]));
}

export function testWorld(): World {
  const result = readWorld(dataDir);
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.world;
}

/** A new game in the default port, for tests that have no wish to handle a refusal. */
export function newState(world: World, seed: number): GameState {
  const result = newGame(world, seed);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}
