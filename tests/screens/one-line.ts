// Each value in the chart's side list stands on one line.

import { expect, type Page } from '@playwright/test';

export async function chartValuesOnOneLine(page: Page, state: string): Promise<void> {
  const broken = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.chart-panel .facts dd')]
    .filter((value) => {
      const words = document.createRange();
      words.selectNodeContents(value);
      const boxes = [...words.getClientRects()].sort((a, b) => a.top - b.top);
      // A second line starts below where the first ends; a sign in another font only sits a little off it.
      return boxes.some((box) => box.top >= boxes[0]!.bottom - 4);
    })
    .map((value) => `${value.id || value.className}: ${value.textContent}`));
  expect(broken, `values of the chart's list on more than one line, ${state}`).toEqual([]);
}
