// Shared by every screen test: opens the game in the project's host, and fails the test on
// any console error, page error or failed request.

import {
  _electron, expect, test as base, type BrowserContext, type ElectronApplication, type Page,
} from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Game {
  page: Page;
  /** Only in the electron project. */
  app: ElectronApplication | null;
}

interface Fixtures {
  /** A fresh folder for Electron's user data, so that no test touches real saves. */
  userData: string;
  problems: string[];
  /** Opens the game; a second call in Electron starts the app again on the same folder. */
  open: (query?: string) => Promise<Game>;
}

function watch(context: BrowserContext, problems: string[]): void {
  context.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  context.on('weberror', (error) => problems.push(`page error: ${error.error().message}`));
  context.on('requestfailed', (request) => problems.push(`request failed: ${request.url()}`));
  context.on('response', (response) => {
    if (response.status() >= 400) problems.push(`request refused (${response.status()}): ${response.url()}`);
  });
}

export const test = base.extend<Fixtures>({
  userData: async ({}, use) => {
    const folder = mkdtempSync(join(tmpdir(), 'monsoon-screens-'));
    await use(folder);
    // A process of the app may still be writing for a moment after it is closed.
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },

  problems: async ({}, use) => {
    const problems: string[] = [];
    await use(problems);
    expect(problems).toEqual([]);
  },

  open: async ({ context, userData, problems }, use, testInfo) => {
    const apps: ElectronApplication[] = [];
    let watched = false;
    await use(async (query = 'seed=1') => {
      if (testInfo.project.name === 'chromium') {
        if (!watched) watch(context, problems);
        watched = true;
        const page = await context.newPage();
        await page.goto(`/?${query}`);
        return { page, app: null };
      }
      const app = await _electron.launch({ args: ['--no-sandbox', '.', `--user-data-dir=${userData}`] });
      apps.push(app);
      const page = await app.firstWindow();
      // Loaded again once watched, so that nothing on loading is missed. The first load is
      // let finish, or its cut-off requests would count as failures.
      await page.waitForLoadState('load');
      await page.evaluate(() => document.fonts.ready);
      watch(app.context(), problems);
      await page.goto(`app://monsoon/index.html?${query}`);
      return { page, app };
    });
    for (const app of apps) await app.close().catch(() => undefined);
  },
});

export { expect };

export async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `reports/screens/${test.info().project.name}-${name}.png` });
}
