// npm run career-runs                                              the full run of simulated careers
// npm run career-runs -- --careers 200                             fewer careers
// npm run career-runs -- --player courtier --careers 400           careers of one player only, with its own report
// npm run career-runs -- --seed 7 --player waiter --port aden      one career again, with its failures

import { parseArgs } from 'node:util';
import { playAndReplay } from './career.ts';
import { PLAYERS, type PlayerName } from './players.ts';
import { fullReportPath, isReplayed, playerReportPath, runSimulatedCareers } from './run-all.ts';
import { readSettings } from './settings.ts';
import { careerRunsWorld } from './world.ts';

const { values } = parseArgs({
  options: { careers: { type: 'string' }, seed: { type: 'string' }, player: { type: 'string' }, port: { type: 'string' } },
});
const settings = readSettings();

const only = values.seed === undefined && values.port === undefined ? values.player as PlayerName | undefined : undefined;
if (only !== undefined && !PLAYERS.includes(only)) {
  console.error(`--player takes one of ${PLAYERS.join(', ')}.`);
  process.exit(2);
}

if (values.seed !== undefined || values.port !== undefined) {
  const { seed, player, port } = values;
  if (seed === undefined || port === undefined || !PLAYERS.includes(player as PlayerName)) {
    console.error(`One career needs --seed, --port and --player (${PLAYERS.join(', ')}).`);
    process.exit(2);
  }
  const spec = { seed: Number(seed), player: player as PlayerName, port };
  const result = playAndReplay(careerRunsWorld(), settings, spec, true);
  const { silver, worth, daysAtSea, daysInPort, stakes, finalHash } = result;
  console.log({ silver, worth, daysAtSea, daysInPort, stakes, finalHash });
  console.log(`${result.failureCount} failed checks.`);
  for (const failure of result.failures) console.log(`day ${failure.day} (${failure.date}): ${failure.problem}`);
  process.exitCode = result.failureCount > 0 ? 1 : 0;
} else {
  const careers = values.careers === undefined ? settings.fullCareers : Number(values.careers);
  if (!Number.isInteger(careers) || careers < 1) {
    console.error('--careers takes a whole number of at least 1.');
    process.exit(2);
  }
  const path = only === undefined ? fullReportPath : playerReportPath(only);
  // With one player there is no turn of players to spread the replays over.
  const replayed = only === undefined
    ? (k: number) => isReplayed(k, settings.fullReplayEvery) : (k: number) => k % settings.fullReplayEvery === 0;
  const { results, runFailures, report } = await runSimulatedCareers(settings, careers, replayed, path, only);
  const failures = results.reduce((total, result) => total + result.failureCount, runFailures.length);
  console.log(report.split('\n## Recorded voyages')[0]);
  console.log(`The whole report: ${path}`);
  process.exitCode = failures > 0 ? 1 : 0;
}
