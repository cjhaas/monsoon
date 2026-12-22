// Calls from WSL to Windows.

import { execFileSync, spawnSync } from 'node:child_process';
import { powershellArgs } from './windows.ts';

export function toWindowsPath(path: string): string {
  return execFileSync('wslpath', ['-w', path], { encoding: 'utf8' }).trim();
}

export function toLinuxPath(path: string): string {
  return execFileSync('wslpath', ['-u', path], { encoding: 'utf8' }).trim();
}

export function runPowershell(script: string): { code: number; output: string } {
  const result = spawnSync('powershell.exe', powershellArgs(script), { encoding: 'utf8', timeout: 600_000 });
  if (result.error) throw new Error(`powershell.exe did not run: ${result.error.message}`);
  return { code: result.status ?? 1, output: `${result.stdout}${result.stderr}`.replaceAll('\r', '').trim() };
}
