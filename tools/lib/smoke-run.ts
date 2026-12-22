// Starting a smoke run and clearing up after it. The app cannot remove its own user-data
// folder while it runs, so that is done here, once the process has gone.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Windows may hold a file for a moment after the process has ended.
const REMOVE = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 } as const;

export interface SmokeRun {
  electron: string;
  /** The folder of the app to start. */
  app: string;
  out: string;
  /** Where the run's user-data folder is made. */
  temp?: string;
  env?: NodeJS.ProcessEnv;
  args?: string[];
}

/** Runs the built app with `--smoke` on this machine. Returns its exit code. */
export function runSmokeApp({ electron, app, out, temp = tmpdir(), env = process.env, args = [] }: SmokeRun): number | null {
  const data = mkdtempSync(join(temp, 'monsoon-smoke-'));
  try {
    const smoke = ['--smoke', `--smoke-out=${out}`, `--smoke-data=${data}`];
    return spawnSync(electron, ['--no-sandbox', app, ...smoke, ...args], { stdio: 'inherit', env, timeout: 120_000 }).status;
  } finally {
    rmSync(data, REMOVE);
  }
}

export interface Collected {
  /** The text of smoke-result.json and of stderr.txt, empty where there is none. */
  result: string;
  stderr: string;
  /** The run's folder could not be removed. */
  left: boolean;
}

/** Brings the files of a Windows run from its folder to `report`, then removes the folder. */
export function collectSmoke(from: string, report: string): Collected {
  for (const name of ['smoke-result.json', 'smoke.png', 'stdout.txt', 'stderr.txt']) {
    if (existsSync(join(from, name))) copyFileSync(join(from, name), join(report, name));
  }
  const read = (name: string) => (existsSync(join(report, name)) ? readFileSync(join(report, name), 'utf8') : '');
  let left = false;
  try {
    rmSync(from, REMOVE);
  } catch {
    left = true;
  }
  return { result: read('smoke-result.json'), stderr: read('stderr.txt'), left };
}
