// The smoke run, main side: `--smoke --smoke-out=<folder> --smoke-data=<folder>` plays a
// short game in the real window, writes `smoke-result.json` and `smoke.png` in the first
// folder, and exits 0 or 1. The page's part is ui/smoke.ts.
//
// The second folder is the run's user data. Whoever starts the run makes it, and removes
// it once the process has gone: the app cannot, being still at work in it.

import { app, ipcMain, type BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { release, tmpdir } from 'node:os';
import { join } from 'node:path';

// A healthy run takes a few seconds; a first start on a slow or scanned disk, much longer.
export const SMOKE_LIMIT_MS = 90_000;

export interface SmokeStep {
  name: string;
  ok: boolean;
  message: string;
}

export interface Smoke {
  /** Takes the window: hears its errors and waits for the page to finish. */
  watch(window: BrowserWindow): void;
  /** Ends the run as failed. */
  fail(name: string, message: string): void;
}

/** Must be called before the app is ready: it gives the run a user-data folder of its own. */
export function startSmoke(out: string, data: string): Smoke {
  const started = Date.now();
  const steps: SmokeStep[] = [];
  if (data === '') steps.push({ name: 'start', ok: false, message: '--smoke needs --smoke-data=<folder>.' });
  // With no folder given, one that is still not the player's.
  app.setPath('userData', data || join(out || tmpdir(), 'monsoon-smoke-no-data'));
  let window: BrowserWindow | null = null;
  let ending = false;

  async function finish(): Promise<void> {
    if (ending) return;
    ending = true;
    let ok = steps.length > 0;
    try {
      if (out === '') throw new Error('--smoke needs --smoke-out=<folder>.');
      mkdirSync(out, { recursive: true });
      if (window !== null && !window.isDestroyed()) {
        try {
          writeFileSync(join(out, 'smoke.png'), (await window.webContents.capturePage()).toPNG());
          steps.push({ name: 'screenshot', ok: true, message: 'smoke.png written' });
        } catch (error) {
          steps.push({ name: 'screenshot', ok: false, message: (error as Error).message });
        }
      }
      ok &&= steps.every((step) => step.ok);
      const result = {
        ok,
        steps,
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        platform: `${process.platform} ${process.arch} ${release()}`,
        tookMs: Date.now() - started,
      };
      writeFileSync(join(out, 'smoke-result.json'), `${JSON.stringify(result, null, 2)}\n`);
    } catch (error) {
      ok = false;
      console.error(`Smoke run: ${(error as Error).message}`);
    }
    // Not app.quit: nothing, the close guard included, may hold this up or change the code.
    app.exit(ok ? 0 : 1);
  }

  const fail = (name: string, message: string) => {
    steps.push({ name, ok: false, message });
    void finish();
  };
  setTimeout(() => fail('time limit', `The page did not finish in ${SMOKE_LIMIT_MS / 1000} s.`), SMOKE_LIMIT_MS);

  return {
    fail,
    watch(shown) {
      window = shown;
      const bad = (name: string, message: string) => steps.push({ name, ok: false, message });
      shown.webContents.on('console-message', (event) => {
        if (event.level === 'error') bad('console error', event.message);
      });
      shown.webContents.on('preload-error', (_event, _path, error) => bad('preload error', error.message));
      shown.webContents.on('did-fail-load', (_event, code, reason, url) => fail('load page', `${reason} (${code}) ${url}`));
      shown.webContents.on('render-process-gone', (_event, details) => fail('page process', `gone: ${details.reason}`));
      shown.on('closed', () => fail('window', 'closed before the run had finished'));
      ipcMain.on('smoke:step', (_event, name, ok, message) => {
        steps.push({ name: String(name), ok: ok === true, message: String(message) });
      });
      ipcMain.on('smoke:finish', () => void finish());
    },
  };
}
