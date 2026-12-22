// Runs the installed Windows exe with --smoke and brings its result to reports/smoke/.

import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runPowershell, toLinuxPath } from './lib/powershell.ts';
import { collectSmoke } from './lib/smoke-run.ts';
import { smokeScript, smokeVerdict } from './lib/windows.ts';

const report = fileURLToPath(new URL('../reports/smoke', import.meta.url));
rmSync(report, { recursive: true, force: true });
mkdirSync(report, { recursive: true });

const { code, output } = runPowershell(smokeScript());
console.log(output);
const out = /^OUT=(.+)$/m.exec(output)?.[1];
if (code !== 0 || out === undefined) process.exit(code || 1);

const { result, stderr, left } = collectSmoke(toLinuxPath(out), report);
console.log(result || 'No smoke-result.json was written.');
if (stderr.trim()) console.log(`The exe wrote to stderr:\n${stderr}`);
const verdict = smokeVerdict(result, output, left);
for (const problem of verdict.problems) console.error(problem);
process.exit(verdict.code);
