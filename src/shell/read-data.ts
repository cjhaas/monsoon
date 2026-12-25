// Reads the data folder from disk. Used by the tests, the simulated careers and the Electron main process.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildWorld, DATA_FILES, type BuildResult, type RawFiles } from '../sim/index.ts';

export function readWorld(dataDir: string): BuildResult {
  const files: RawFiles = {};
  const unreadable: string[] = [];
  const problems: string[] = [];

  for (const file of DATA_FILES) {
    let text: string;
    try {
      text = readFileSync(join(dataDir, file), 'utf8');
    } catch (error) {
      // A file that does not exist is reported by buildWorld.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        unreadable.push(file);
        problems.push(`${file}: cannot be read (${(error as Error).message})`);
      }
      continue;
    }
    try {
      files[file] = JSON.parse(text);
    } catch (error) {
      unreadable.push(file);
      problems.push(`${file}: not valid JSON (${(error as Error).message})`);
    }
  }

  const result = buildWorld(files);
  if (result.ok) return result;
  // Drop the "file is missing" line for a file that is there but could not be parsed.
  const rest = result.problems.filter(
    (problem) => !unreadable.some((file) => problem === `${file}: file is missing`),
  );
  return { ok: false, problems: [...problems, ...rest] };
}
