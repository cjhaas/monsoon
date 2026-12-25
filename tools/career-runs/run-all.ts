// Deals out the careers, plays them on worker threads and writes the report.

import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { World } from '../../src/sim/index.ts';
import type { CareerResult, CareerSpec } from './career.ts';
import { houseShareFault } from './checks.ts';
import { PLAYERS, type PlayerName } from './players.ts';
import { buildReport } from './report.ts';
import type { CareerRunsSettings } from './settings.ts';
import { careerRunsWorld } from './world.ts';

const inReports = (name: string) => fileURLToPath(new URL(`../../reports/${name}`, import.meta.url));
/** The 45-career run inside `npm run check` and the full run each have their own, so that neither writes over the other. */
export const reportPath = inReports('career-runs.md');
export const fullReportPath = inReports('career-runs-full.md');
/** A run of one player only has its own too. */
export const playerReportPath = (player: PlayerName) => inReports(`career-runs-${player}.md`);

const CAREERS_AT_A_PORT = 4;

/** Career k: the players in turn, and each start port for four careers running. */
export function careerSpec(world: World, k: number): CareerSpec {
  const port = world.ports[Math.floor(k / CAREERS_AT_A_PORT) % world.ports.length]!;
  return { seed: k + 1, player: PLAYERS[k % PLAYERS.length]!, port: port.id };
}

/**
 * Career k of a run of one player: seeds 1 on, each with the port the full deal would give
 * that seed, so that any of them can be played again alone.
 */
export function playerSpec(world: World, k: number, player: PlayerName): CareerSpec {
  return { ...careerSpec(world, k), player };
}

/** One career in `every` is played twice, a different player each time round. */
export function isReplayed(k: number, every: number): boolean {
  return k % every === Math.floor(k / every) % Math.min(every, PLAYERS.length);
}

function playOnThreads(
  settings: CareerRunsSettings,
  jobs: { spec: CareerSpec; replay: boolean }[],
): Promise<CareerResult[]> {
  const results: CareerResult[] = new Array(jobs.length);
  // Courtiers' and season traders' careers are by far the slowest, so they are started first:
  // a slow one left to the end would be played with the other threads idle.
  const slow = (index: number) => ['season-trader', 'courtier'].indexOf(jobs[index]!.spec.player) + 1;
  const order = jobs.map((_, index) => index).sort((a, b) => slow(b) - slow(a));
  let sent = 0;
  let done = 0;
  const workers: Worker[] = [];
  return new Promise<CareerResult[]>((resolve, reject) => {
    const threads = Math.min(jobs.length, Math.max(1, availableParallelism() - 1));
    for (let i = 0; i < threads; i += 1) {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), {
        workerData: { settings },
        // With many threads at once, a small young generation stays in the processor's cache.
        resourceLimits: { maxYoungGenerationSizeMb: settings.workerYoungGenerationMb },
      });
      workers.push(worker);
      const next = () => {
        if (sent < jobs.length) {
          const index = order[sent]!;
          worker.postMessage({ index, ...jobs[index] });
          sent += 1;
        }
      };
      worker.on('message', ({ index, result }: { index: number; result: CareerResult }) => {
        results[index] = result;
        done += 1;
        if (done === jobs.length) resolve(results);
        else next();
      });
      worker.on('error', reject);
      worker.on('exit', (code) => {
        if (done < jobs.length) reject(new Error(`A career-runs worker stopped early, with code ${code}.`));
      });
      next();
    }
  }).finally(() => Promise.all(workers.map((worker) => worker.terminate())));
}

export async function runSimulatedCareers(
  settings: CareerRunsSettings,
  careers: number,
  replayed: (k: number) => boolean,
  path = reportPath,
  /** If given, every career is this player's. */
  only?: PlayerName,
): Promise<{ results: CareerResult[]; runFailures: string[]; report: string }> {
  const started = performance.now();
  const world = careerRunsWorld();
  const jobs = Array.from({ length: careers }, (_, k) => ({
    spec: only === undefined ? careerSpec(world, k) : playerSpec(world, k, only), replay: replayed(k),
  }));
  const results = await playOnThreads(settings, jobs);
  const seconds = (performance.now() - started) / 1000;
  // Faults of the run as a whole, which no one career can be charged with.
  const runFailures = houseShareFault(results, settings.courtier.minShareWithHouse);
  const report = buildReport(world, results, { seconds, startingSilver: world.config.startingSilver, runFailures });
  mkdirSync(fileURLToPath(new URL('../../reports', import.meta.url)), { recursive: true });
  writeFileSync(path, report);
  return { results, runFailures, report };
}
