// The ways to the planning chart, which lies behind the sailing view.

import { expect, type Page } from '@playwright/test';

/** From a port: sets sail, which opens the sailing view, and goes on to the planning chart. */
export async function openPlanningChart(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Set sail' }).click();
  await chartFromSea(page);
}

export async function chartFromSea(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(page.locator('.chart-panel')).toBeVisible();
}

/** Sails the course proposed on the planning chart, which goes to the sailing view, and comes back. */
export async function sailAndReturn(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sail this course' }).click();
  await chartFromSea(page);
}
