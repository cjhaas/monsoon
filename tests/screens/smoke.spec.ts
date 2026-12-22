// The smoke run on the Linux build, and the single instance. Both need the real app, so
// these start it themselves.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runSmokeApp } from '../../tools/lib/smoke-run';
import { expect, test } from './fixtures';

const electron = createRequire(import.meta.url)('electron') as unknown as string;

test.beforeEach(() => test.skip(test.info().project.name !== 'electron', 'Electron only'));

/** Starts the built app and waits for it to end. */
function run(args: string[], env: Record<string, string> = {}): Promise<number | null> {
  const child = spawn(electron, ['--no-sandbox', '.', ...args], { env: { ...process.env, ...env }, stdio: 'ignore' });
  return new Promise((done, failed) => child.on('error', failed).on('exit', done));
}

const resultIn = (folder: string) =>
  JSON.parse(readFileSync(join(folder, 'smoke-result.json'), 'utf8')) as {
    ok: boolean;
    steps: { name: string; ok: boolean; message: string }[];
  };

const smokeArgs = (out: string, data: string) => ['--smoke', `--smoke-out=${out}`, `--smoke-data=${data}`];

test('the smoke run passes, writes both files, and leaves the given saves alone and no folder', async ({ userData }) => {
  // A folder with a space in its name, as the Windows profile has.
  const out = join(userData, 'smoke out');
  const temp = join(userData, 'temp');
  mkdirSync(temp);
  // Through what `npm run smoke` uses, with a temporary folder of this test's own.
  const status = runSmokeApp({
    electron, app: '.', out, temp, env: { ...process.env, TMPDIR: temp }, args: [`--user-data-dir=${userData}`],
  });
  expect(status).toBe(0);
  expect(readdirSync(temp).filter((name) => name.startsWith('monsoon'))).toEqual([]);
  const result = resultIn(out);
  expect(result.steps.filter((step) => !step.ok)).toEqual([]);
  expect(result.ok).toBe(true);
  expect(result.steps.map((step) => step.name)).toEqual(
    ['load data', 'new game', 'set course', 'pass 100 steps', 'save', 'load', 'draw the chart', 'screenshot'],
  );
  expect(statSync(join(out, 'smoke.png')).size).toBeGreaterThan(10_000);
  expect(existsSync(join(userData, 'saves'))).toBe(false);
});

test('a save that fails makes a failing result and exit 1', async ({ userData }) => {
  const out = join(userData, 'out');
  expect(await run(smokeArgs(out, join(userData, 'data')), { MONSOON_SMOKE_FAIL_SAVE: '1' })).toBe(1);
  const result = resultIn(out);
  expect(result.ok).toBe(false);
  const save = result.steps.find((step) => step.name === 'save')!;
  expect(save.ok).toBe(false);
  expect(save.message).toContain('MONSOON_SMOKE_FAIL_SAVE');
});

for (const [name, variable, step, message] of [
  ['a loaded game unlike the saved one', 'MONSOON_SMOKE_CHANGE_LOAD', 'load', 'not the game saved'],
  ['a console error', 'MONSOON_SMOKE_CONSOLE_ERROR', 'console error', 'MONSOON_SMOKE_CONSOLE_ERROR'],
] as const) {
  test(`${name} fails the smoke run`, async ({ userData }) => {
    const out = join(userData, 'out');
    const data = join(userData, 'data');
    expect(await run(smokeArgs(out, data), { [variable]: '1' })).toBe(1);
    const result = resultIn(out);
    expect(result.ok).toBe(false);
    const failed = result.steps.filter((each) => !each.ok);
    expect(failed.map((each) => each.name)).toEqual([step]);
    expect(failed[0]!.message).toContain(message);
    // The run worked in the folder it was given.
    expect(existsSync(join(data, 'saves', 'slot-1.json'))).toBe(true);
  });
}

test('a second start ends at once and the first goes on', async ({ open, userData }) => {
  const { page, app } = await open();
  await app!.evaluate(({ app: main }) => {
    main.on('second-instance', () => ((globalThis as { seconds?: number }).seconds = 1));
  });
  expect(await run([`--user-data-dir=${userData}`])).toBe(0);
  await expect.poll(() => app!.evaluate(() => (globalThis as { seconds?: number }).seconds)).toBe(1);
  expect(await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
});
