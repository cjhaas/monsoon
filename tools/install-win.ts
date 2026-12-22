// Copies the packaged app to %LOCALAPPDATA%\Programs\Monsoon and puts a shortcut on the
// Windows desktop. Saves, in %APPDATA%\Monsoon, are never touched.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runPowershell, toWindowsPath } from './lib/powershell.ts';
import { installScript } from './lib/windows.ts';

const folder = fileURLToPath(new URL('../out/Monsoon-win32-x64', import.meta.url));
if (!existsSync(folder)) {
  console.error('There is no packaged app. Run npm run package:win first.');
  process.exit(1);
}
const { code, output } = runPowershell(installScript(toWindowsPath(folder)));
console.log(output);
process.exit(code);
