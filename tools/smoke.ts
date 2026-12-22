// The same smoke run on the Linux build, into reports/smoke-linux/.

import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSmokeApp } from './lib/smoke-run.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'reports', 'smoke-linux');
rmSync(out, { recursive: true, force: true });
const electron = createRequire(import.meta.url)('electron') as unknown as string;
const status = runSmokeApp({ electron, app: root, out, env: { ...process.env, DISPLAY: process.env['DISPLAY'] ?? ':0' } });
const result = join(out, 'smoke-result.json');
console.log(existsSync(result) ? readFileSync(result, 'utf8') : 'No smoke-result.json was written.');
process.exit(status ?? 1);
