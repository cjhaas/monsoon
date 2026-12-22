// The shared fixture is shown its faults: each of these tests must fail.

import { test } from './fixtures';

test('a console error fails a test', async ({ open }) => {
  test.fail();
  const { page } = await open();
  await page.evaluate(() => console.error('a deliberate error'));
});

test('an uncaught error fails a test', async ({ open }) => {
  test.fail();
  const { page } = await open();
  const thrown = page.waitForEvent('pageerror');
  await page.evaluate(() => void setTimeout(() => { throw new Error('a deliberate error'); }));
  await thrown;
});

test('a failed request fails a test', async ({ open }) => {
  test.fail();
  const { page } = await open();
  const asked = page.waitForEvent('response');
  await page.evaluate(() => fetch('./no-such-file').catch(() => undefined));
  await asked;
});
