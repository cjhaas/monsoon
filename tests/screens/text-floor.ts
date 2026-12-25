// The smallest text on the stage, for labels and short notes, is 16px.

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

export const TEXT_FLOOR = 16;

/**
 * Every element that itself holds text to be seen, or a box with something typed in it: the
 * smallest computed font size among them, and each one under the floor, named with its size.
 * Text drawn on the chart's canvas is not an element and is not read.
 */
export async function textSizes(page: Page): Promise<{ smallest: number; where: string; under: string[] }> {
  return page.evaluate((floor) => {
    const name = (each: Element) => {
      const nearest = each.id ? each : each.closest('[id]');
      const own = `${each.tagName.toLowerCase()}${each.id ? `#${each.id}` : ''}${[...each.classList].map((c) => `.${c}`).join('')}`;
      const within = nearest && nearest !== each ? ` in #${nearest.id}` : '';
      const words = (each instanceof HTMLInputElement ? each.value : each.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${own}${within} "${words}"`;
    };
    const holds = (each: Element) => (each instanceof HTMLInputElement
      ? !['radio', 'checkbox', 'hidden'].includes(each.type) && each.value.trim() !== ''
      : [...each.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent!.trim() !== ''));
    let smallest = Infinity;
    let where = '';
    const under: string[] = [];
    for (const each of document.body.querySelectorAll('*')) {
      if (!holds(each) || !each.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const size = Number.parseFloat(getComputedStyle(each).fontSize);
      if (size < smallest) [smallest, where] = [size, name(each)];
      if (size < floor) under.push(`${name(each)}: ${size}px`);
    }
    return { smallest, where, under };
  }, TEXT_FLOOR);
}

/** Fails on any text under the floor, and writes the smallest found into the test's output. */
export async function holdTextFloor(page: Page, state: string): Promise<void> {
  const { smallest, where, under } = await textSizes(page);
  console.log(`smallest text on ${state}: ${smallest}px, ${where}`);
  expect(under, `text under ${TEXT_FLOOR}px on ${state}`).toEqual([]);
}
