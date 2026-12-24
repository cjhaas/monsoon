// The audience, the favours list, and what the calendar, the market and the news say of them.

import type { Locator, Page } from '@playwright/test';
import { MAP_WIDTH } from '../../src/chart/view';
import { dayOfYear, STRIP, xOfDay } from '../../src/ui/calendar-geometry';
import { favourVoyage, formatDate, fromDayNumber, type GameState } from '../../src/sim';
import { dateWords } from '../../src/ui/words';
import { expect, test } from './fixtures';
import {
  button, captain, carrying, fits, fullest, holding, JOBS, known, load, offering, sized, stand, world,
} from './patron-states';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const audience = (page: Page) => button(page, 'Audience (A)');
const lately = (page: Page) => page.locator('#lately');

/** Opens the game, loads the state, and goes to the audience unless told not to. */
async function at(open: (query: string) => Promise<{ page: Page; app: unknown }>, state: GameState, enter = true): Promise<Page> {
  const page = await sized(await open(QUERY) as Parameters<typeof sized>[0]);
  await load(page, state);
  if (enter) await audience(page).click();
  return page;
}

test.describe('the port menu', () => {
  test('has an audience by the office where there is a ruler, and no list with nothing to list', async ({ open }) => {
    const page = await at(open, captain(), false);
    await expect(audience(page)).toHaveText('Audience (A)');
    await expect(button(page, /^Favours/)).toHaveCount(0);
    await page.keyboard.press('f');
    await expect(page.locator('.port-menu')).toBeVisible();
    await page.keyboard.press('a');
    await expect(page.getByRole('heading', { name: 'The Shahbandar of Calicut', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.port-menu')).toBeVisible();
  });

  test('has no audience where there is no ruler', async ({ open }) => {
    const page = await at(open, captain('mogadishu'), false);
    await expect(audience(page)).toHaveCount(0);
    await page.keyboard.press('a');
    await expect(page.locator('.port-menu')).toBeVisible();
  });
});

test.describe('the audience', () => {
  test('with nothing on offer, says when there may be', async ({ open }) => {
    const page = await at(open, offering(captain(), null));
    await expect(page.locator('#nothing')).toHaveText('Nothing is on offer. The house may have something new to ask from 1 December 1480.');
    await expect(page.locator('#offer')).toHaveCount(0);
    await fits(page);
  });

  const OFFERS = {
    deliver: ['Bring 2 units of rice here. You are paid 500 silver for the lot.', 'bought in another port', 'Done, it raises your standing here.'],
    houseGoods: ['4 units of pepper will be put aboard now. You must bring back 400 silver', 'falls by 15'],
    envoy: ['Carry an envoy to Colombo', 'takes 4 units of the hold, and eats and drinks as 3 more crew', 'Done, it raises your standing here.'],
    stayAway: ['Do not buy or sell goods at Colombo until the turn after next. The last day is expected between 30 March and 18 April 1481.', 'Done, it raises your standing here. Fail, and it falls a little.', 'ends by itself'],
  } as const;
  for (const [kind, said] of Object.entries(OFFERS)) {
    test(`offers a favour of kind ${kind}, with its figures, its deadline and until when`, async ({ open }) => {
      const page = await at(open, offering(captain(), JOBS[kind as keyof typeof JOBS]));
      for (const words of said) await expect(page.locator('#offer')).toContainText(words);
      await expect(page.locator('#deadline')).toHaveText('By the turn after next. The last day is expected between 30 March and 18 April 1481: 149 to 168 days left.');
      await expect(page.locator('#lapse')).toHaveText('This offer stands until 30 November 1480. After that day it cannot be accepted.');
      await expect(page.locator('#great')).toHaveCount(0);
      await expect(button(page, 'Accept')).toBeEnabled();
      await fits(page);
      await button(page, 'Decline').click();
      await expect(page.locator('#result')).toHaveText('You have declined the favour asked by the Shahbandar of Calicut');
      await expect(page.locator('#nothing')).toContainText('from 1 December 1480');
    });
  }

  test('gives no day to accept by when an earlier one hangs on the true days', async ({ open }) => {
    const page = await at(open, offering(captain(), { ...JOBS.deliver, acceptBy: 17 }));
    await expect(page.locator('#lapse')).toHaveText(
      'The house will withdraw this offer once it is too late to be done. Do not wait long.');
    await expect(page.locator('#offer')).not.toContainText('18 November');
  });

  test('gives dates once the turn they hang on has come', async ({ open }) => {
    const { state, job } = known();
    const page = await at(open, offering(holding(state, 'aden', job), job));
    const last = dateWords(world, state.favours[0]!.lastDay);
    await expect(page.locator('#deadline')).toHaveText(`By ${last}, within 25 days of the turn: 24 days left.`);
    await fits(page);
  });

  test('marks a great favour', async ({ open }) => {
    const page = await at(open, offering(stand(captain(), 'calicut', 62), { ...JOBS.deliver, great: true }));
    await expect(page.locator('#great')).toContainText('A great favour. It counts for more');
  });

  test('will not let goods be taken that there is no room for', async ({ open }) => {
    const page = await at(open, offering(captain(), { ...JOBS.houseGoods, units: 30, sum: 3000 }));
    await expect(button(page, 'Accept')).toBeDisabled();
    await expect(page.locator('#why-accept')).toContainText('There is not room in the hold for the goods');
  });

  test('will not let a fourth favour be taken', async ({ open }) => {
    const state = offering(captain(), JOBS.deliver);
    for (const patron of ['aden', 'kilwa', 'malindi']) holding(state, patron, JOBS.stayAway);
    const page = await at(open, state);
    await expect(button(page, 'Accept')).toBeDisabled();
    await expect(page.locator('#why-accept')).toHaveText('You already hold 3 favours, as many as you may: finish one first.');
  });

  const held = (state: GameState) => offering(state, null);
  const HELD: [string, () => GameState, string, string | null, string | null][] = [
    ['goods ready', () => carrying(holding(held(captain()), 'calicut', JOBS.deliver), 'rice', 2, 'colombo'),
      '2 of the 2 units of rice wanted are aboard.', 'Hand over', null],
    ['goods bought here', () => carrying(holding(held(captain()), 'calicut', JOBS.deliver), 'rice', 2, 'calicut'),
      'None of the 2 units of rice wanted is aboard yet. 2 more aboard do not count: bought here.', 'Hand over', 'must come from another port'],
    ['a sum ready', () => holding(held(captain()), 'calicut', JOBS.houseGoods, { calledElsewhere: true }),
      'so the house will take it', 'Pay the sum', null],
    ['a sum before calling elsewhere', () => holding(held(captain()), 'calicut', JOBS.houseGoods),
      'until you have called at another port', 'Pay the sum', 'expects its goods sold abroad'],
    ['a reply aboard', () => holding(held(captain()), 'calicut', JOBS.envoy, { party: 'ashore' }),
      'gone ashore at Colombo, and the reply is aboard', 'Deliver the reply', null],
    ['an envoy aboard', () => holding(held(captain()), 'calicut', JOBS.envoy),
      'It must first go ashore at Colombo.', 'Deliver the reply', 'There is no reply yet'],
    ['staying away', () => holding(held(captain()), 'calicut', JOBS.stayAway),
      'Kept so far. Keep it until the turn after next. The last day is expected between 30 March and 18 April 1481, and it then ends by itself.', null, null],
  ];
  for (const [name, state, words, label, refusal] of HELD) {
    test(`shows a favour held: ${name}`, async ({ open }) => {
      const page = await at(open, state());
      const card = page.locator('.held');
      await expect(card.locator('.held-state')).toContainText(words);
      await expect(card.locator('.held-by')).toContainText('By the turn after next. The last day is expected between 30 March and 18 April 1481: 149 to 168 days left.');
      await expect(page.locator('#nothing')).toContainText('while you hold a favour');
      if (label === null) await expect(card.getByRole('button')).toHaveCount(0);
      else if (refusal === null) await expect(button(page, label)).toBeEnabled();
      else {
        await expect(button(page, label)).toBeDisabled();
        await expect(card.locator('.why')).toContainText(refusal);
      }
      await fits(page);
    });
  }

  test('gives a title, and says so', async ({ open }) => {
    const page = await at(open, offering(stand(captain(), 'calicut', 62), null));
    const title = world.patrons.patrons.find((patron) => patron.id === 'calicut')!.title.name;
    await expect(page.locator('#title-given')).toHaveText(`The Shahbandar of Calicut gives you a title: ${title}.`);
    await expect(page.locator('#band-here')).toContainText(`the title ${title}`);
    // Said once: coming again, the title is simply held.
    await page.keyboard.press('Escape');
    await expect(lately(page)).toContainText(`has given you a title: ${title}`);
    await audience(page).click();
    await expect(page.locator('#title-given')).toBeHidden();
    await expect(page.locator('#band-here')).toContainText(`the title ${title}`);
  });

  for (const [silver, can] of [[5000, true], [100, false]] as const) {
    test(`in debt shows the debt and the way to pay it, and nothing else, with ${silver} silver`, async ({ open }) => {
      const state = captain('calicut', silver);
      state.patrons['calicut']!.debt = 920;
      const page = await at(open, state);
      await expect(page.locator('#debt')).toContainText('You owe the Shahbandar of Calicut 920 silver');
      for (const gone of ['#offer', '#nothing', '#gift-card', '.held']) await expect(page.locator(gone)).toHaveCount(0);
      const pay = button(page, 'Pay 920 silver');
      if (!can) {
        await expect(pay).toBeDisabled();
        await expect(page.locator('#why-pay-debt')).toHaveText('There is not enough silver to pay the 920 you owe.');
        return;
      }
      await fits(page);
      await pay.click();
      await expect(page.locator('#result')).toHaveText('Your debt to the Shahbandar of Calicut is paid: −920 silver');
      await expect(page.locator('#debt')).toHaveCount(0);
      expect((await stateOf(page)).silver).toBe(4080);
    });
  }

  test('takes a gift, and says why when it will take no more', async ({ open }) => {
    const page = await at(open, offering(captain(), null));
    const gift = button(page, 'Give a gift of 500 silver');
    await gift.click();
    await expect(page.locator('#result')).toHaveText(
      'Your gift of 500 silver is taken: your standing with the Shahbandar of Calicut has risen by 2.');
    await expect(gift).toBeFocused();
    await gift.click();
    await expect(gift).toBeDisabled();
    await expect(page.locator('#why-gift')).toHaveText('No more gifts to the Shahbandar of Calicut can be given this year.');
  });

  for (const [name, state, words] of [
    ['the standing is past gifts', () => offering(stand(captain(), 'calicut', 59), null), 'no further'],
    ['there is not the silver', () => offering(captain('calicut', 100), null), 'not enough silver for a gift'],
  ] as const) {
    test(`refuses a gift when ${name}`, async ({ open }) => {
      const page = await at(open, state());
      await expect(button(page, 'Give a gift of 500 silver')).toBeDisabled();
      await expect(page.locator('#why-gift')).toContainText(words);
    });
  }

  for (const [value, band, next] of [
    [0, 'Stranger', 'At Known'], [25, 'Known', 'At Trusted'], [45, 'Trusted', 'At Favoured'],
    [65, 'Favoured', 'Next, Of the house: you may buy land'], [90, 'Of the house', 'highest standing'],
  ] as const) {
    test(`shows the standing of ${band}`, async ({ open }) => {
      const page = await at(open, offering(stand(captain(), 'calicut', value), null));
      await expect(page.locator('#band')).toHaveText(`Your standing: ${band}`);
      await expect(page.locator('.band.now')).toHaveText(band);
      await expect(page.locator('.band')).toHaveText(world.patrons.bands.map((each) => each.name));
      await expect(page.locator('.standing-mark')).toHaveAttribute('data-at', String(value));
      await expect(page.locator('#band-next')).toContainText(next);
      await fits(page);
    });
  }

  test('puts the captain’s mark where the standing is, within its band', async ({ open }) => {
    const page = await at(open, offering(stand(captain(), 'calicut', 22), null), false);
    /** How far along the bar the middle of the mark is, from 0 to 1. */
    const placed = async () => {
      await audience(page).click();
      const bar = (await page.locator('.standing-bar').boundingBox())!;
      const mark = (await page.locator('.standing-mark').boundingBox())!;
      return (mark.x + mark.width / 2 - bar.x) / bar.width;
    };
    expect(await placed()).toBeCloseTo(0.22, 2);
    await page.keyboard.press('Escape');
    await load(page, offering(stand(captain(), 'calicut', 38), null));
    expect(await placed()).toBeCloseTo(0.38, 2);
  });

  test('takes no key struck twice for a yes', async ({ open }) => {
    const page = await at(open, offering(captain(), JOBS.deliver), false);
    const before = await stateOf(page);
    await page.keyboard.press('a');
    await expect(button(page, 'Back to port')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.port-menu')).toBeVisible();
    expect(await stateOf(page)).toEqual(before);
  });

  /** The focus is on a button of the screen, and on this one. */
  const focusOn = async (page: Page, name: string) => {
    await expect(button(page, name)).toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  };

  for (const [name, state, press] of [
    ['accepting', () => offering(captain(), JOBS.deliver), 'Accept'],
    ['declining', () => offering(captain(), JOBS.deliver), 'Decline'],
    ['handing over', () => carrying(holding(offering(captain(), null), 'calicut', JOBS.deliver), 'rice', 2, 'colombo'), 'Hand over'],
    ['paying a debt', () => {
      const owing = captain();
      owing.patrons['calicut']!.debt = 920;
      return owing;
    }, 'Pay 920 silver'],
  ] as const) {
    test(`keeps the focus on the screen after ${name}`, async ({ open }) => {
      const page = await at(open, state());
      await button(page, press).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#result')).toBeVisible();
      await focusOn(page, 'Back to port');
    });
  }

  test('keeps the focus on the market’s button after a trade, or else on the way out', async ({ open }) => {
    const page = await at(open, captain('colombo'), false);
    await button(page, 'Market').click();
    const rice = page.locator('#good-rice');
    const buy = rice.getByRole('button', { name: /^Buy/ });
    await buy.focus();
    await page.keyboard.press('Enter');
    await expect(buy).toBeFocused();
    await rice.getByRole('button', { name: /^All aboard/ }).click();
    const sell = rice.getByRole('button', { name: /^Sell/ });
    await sell.focus();
    await page.keyboard.press('Enter');
    await expect(sell).toBeDisabled();
    await focusOn(page, 'Back to port');
    const supplies = page.locator('.supplies button').first();
    await supplies.focus();
    await page.keyboard.press('Enter');
    await expect(supplies).toBeFocused();
  });

  test('at its fullest fits the stage, before and after a command', async ({ open }) => {
    const page = await at(open, fullest());
    for (const shown of ['#title-given', '#great', '#offer', '#why-accept', '#why-gift', '#gift-card']) {
      await expect(page.locator(shown)).toBeVisible();
    }
    await fits(page);
    await button(page, 'Decline').click();
    await expect(page.locator('#result')).toBeVisible();
    await fits(page);
  });

  test('has help of its own', async ({ open }) => {
    const page = await at(open, offering(captain(), null));
    for (const openIt of [() => page.keyboard.press('F1'), () => button(page, 'Help (F1)').click()]) {
      await openIt();
      const help = page.getByRole('dialog', { name: 'Patrons and favours' });
      await expect(help).toContainText('You may hold 3 favours at once');
      await expect(help).toContainText('If the house’s goods are not paid for by the last day, the sum becomes a debt.');
      await fits(page);
      await page.keyboard.press('Escape');
      await expect(help).toHaveCount(0);
      await expect(page.locator('#standing')).toBeVisible();
    }
  });
});

// --- One whole favour of each kind, with the mouse and with the keys ---

type Press = (control: Locator) => Promise<void>;

const HOW: Record<'mouse' | 'keys', (page: Page) => Press> = {
  mouse: () => (control) => control.click(),
  keys: (page) => async (control) => {
    await control.focus();
    await page.keyboard.press('Enter');
  },
};

/** Sails from the port to another. A place is chosen on the chart with the mouse, as there is no other way. */
async function sail(page: Page, how: 'mouse' | 'keys', id: string): Promise<void> {
  const press = HOW[how](page);
  const port = world.ports.find((entry) => entry.id === id)!;
  await press(button(page, 'Set sail'));
  await page.waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
  const point = await page.evaluate((position) => window.monsoonChart!.project(position), port);
  const box = (await page.locator('.chart-map').boundingBox())!;
  await page.mouse.click(box.x + (point.x * box.width) / MAP_WIDTH, box.y + (point.y * box.width) / MAP_WIDTH);
  await expect(page.locator('#proposal-destination')).toBeVisible();
  if (how === 'mouse') {
    await button(page, '8×').click();
    await button(page, 'Sail this course').click();
  } else {
    await page.keyboard.press('4');
    await page.keyboard.press('Enter');
  }
  await expect(page.getByRole('heading', { name: port.name })).toBeVisible({ timeout: 60_000 });
}

async function enter(page: Page, how: 'mouse' | 'keys'): Promise<void> {
  if (how === 'mouse') await audience(page).click();
  else await page.keyboard.press('a');
  await expect(page.locator('#standing')).toBeVisible();
}

async function leave(page: Page, how: 'mouse' | 'keys'): Promise<void> {
  if (how === 'mouse') await button(page, 'Back to port').click();
  else await page.keyboard.press('Escape');
  await expect(page.locator('.port-menu')).toBeVisible();
}

for (const how of ['mouse', 'keys'] as const) {
  test.describe(`a whole favour, by ${how}`, () => {
    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'two voyages: once is enough');
      test.setTimeout(120_000);
    });

    async function begin(open: Parameters<typeof at>[0], kind: keyof typeof JOBS): Promise<Page> {
      const page = await at(open, offering(captain(), JOBS[kind]), false);
      await enter(page, how);
      await HOW[how](page)(button(page, 'Accept'));
      await expect(page.locator('#result')).toContainText('You have taken on a favour for the Shahbandar of Calicut');
      await leave(page, how);
      return page;
    }

    test('goods bought abroad and handed over', async ({ open }) => {
      const page = await begin(open, 'deliver');
      const press = HOW[how](page);
      await sail(page, how, 'colombo');
      await press(button(page, 'Market'));
      await page.locator('#good-rice input').fill('2');
      await press(page.locator('#good-rice').getByRole('button', { name: /^Buy/ }));
      await leave(page, how);
      await sail(page, how, 'calicut');
      await enter(page, how);
      const before = (await stateOf(page)).silver;
      await press(button(page, 'Hand over'));
      await expect(page.locator('#result')).toContainText('The favour for the Shahbandar of Calicut is done: +500 silver');
      await expect(page.locator('#result')).toContainText('has risen by 6');
      expect((await stateOf(page)).silver).toBe(before + 500);
      await leave(page, how);
      await expect(lately(page)).toContainText('The favour for the Shahbandar of Calicut is done');
    });

    test('the house’s goods sold abroad and paid for', async ({ open }) => {
      const page = await begin(open, 'houseGoods');
      const press = HOW[how](page);
      expect((await stateOf(page)).cargo['pepper']).toBe(4);
      await sail(page, how, 'colombo');
      await press(button(page, 'Market'));
      await press(page.locator('#good-pepper').getByRole('button', { name: /^All aboard/ }));
      await press(page.locator('#good-pepper').getByRole('button', { name: /^Sell/ }));
      await leave(page, how);
      await sail(page, how, 'calicut');
      await enter(page, how);
      await press(button(page, 'Pay the sum'));
      await expect(page.locator('#result')).toContainText('−400 silver paid for the goods');
      await expect(page.locator('#result')).toContainText('has risen by 8');
      expect((await stateOf(page)).favours).toEqual([]);
    });

    test('an envoy taken and the reply brought back', async ({ open }) => {
      const page = await begin(open, 'envoy');
      await sail(page, how, 'colombo');
      await expect(lately(page)).toContainText('The envoy of the Shahbandar of Calicut has gone ashore at Colombo: the reply is aboard');
      await sail(page, how, 'calicut');
      await enter(page, how);
      await HOW[how](page)(button(page, 'Deliver the reply'));
      await expect(page.locator('#result')).toContainText('The reply is delivered to the Shahbandar of Calicut: +400 silver');
      expect((await stateOf(page)).favours).toEqual([]);
    });
  });

  test(`stays away to the last day and is told so, by ${how}`, async ({ open }) => {
    const page = await at(open, offering(captain(), { ...JOBS.stayAway, deadline: 'thisSeason' }), false);
    const press = HOW[how](page);
    await enter(page, how);
    await press(button(page, 'Accept'));
    await leave(page, how);
    const last = (await stateOf(page)).favours[0]!.lastDay;
    for (let day = 0; day <= last; day += 1) await press(button(page, 'Sleep one day'));
    await expect(lately(page)).toContainText('You have stayed away from Colombo as the Shahbandar of Calicut asked: the favour is done');
    expect((await stateOf(page)).favours).toEqual([]);
  });

  test(`answers the help before the market’s question on Escape, by ${how}`, async ({ open }) => {
    const page = await at(open, holding(captain('colombo'), 'calicut', JOBS.stayAway), false);
    const press = HOW[how](page);
    await press(button(page, 'Market'));
    await press(page.locator('#good-rice').getByRole('button', { name: /^Buy/ }));
    await page.keyboard.press('F1');
    const help = page.getByRole('dialog');
    await expect(help).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await expect(page.locator('#break-question')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#break-question')).toHaveCount(0);
    await expect(page.locator('#silver')).toBeVisible();
    expect((await stateOf(page)).cargo['rice']).toBe(0);
  });

  test(`breaks a stay-away only after the market has asked, by ${how}`, async ({ open }) => {
    const page = await at(open, holding(captain('colombo'), 'calicut', JOBS.stayAway), false);
    const press = HOW[how](page);
    await press(button(page, 'Market'));
    const warning = page.locator('#broken-warning');
    await expect(warning).toHaveText('⚠ Buying or selling goods here breaks your word to the Shahbandar of Calicut. Supplies, crew and repairs do not.');
    const buy = page.locator('#good-rice').getByRole('button', { name: /^Buy/ });
    await press(buy);
    await expect(page.locator('#break-question')).toHaveText(
      'Buy 1 unit of rice here? It breaks your word to the Shahbandar of Calicut: the favour fails and your standing falls by 3.');
    await expect(button(page, 'Cancel')).toBeFocused();
    await fits(page);
    await press(button(page, 'Cancel'));
    expect((await stateOf(page)).cargo['rice']).toBe(0);
    // Escape answers the question and no more.
    await press(buy);
    await page.keyboard.press('Escape');
    await expect(page.locator('#break-question')).toHaveCount(0);
    await expect(buy).toBeFocused();
    expect((await stateOf(page)).cargo['rice']).toBe(0);
    await press(buy);
    await press(button(page, 'Buy anyway'));
    expect((await stateOf(page)).cargo['rice']).toBe(1);
    await expect(page.locator('#message')).toContainText('the favour has failed (standing −3)');
    await expect(warning).toBeHidden();
    // Asked once: the next goes through.
    await press(buy);
    expect((await stateOf(page)).cargo['rice']).toBe(2);
  });
}

// --- The list, the calendar and the news ---

const three = () => {
  const state = captain();
  holding(state, 'aden', { ...JOBS.envoy, port: 'cambay' });
  holding(state, 'calicut', { ...JOBS.deliver, deadline: 'thisSeason' });
  holding(state, 'cochin', { ...JOBS.stayAway, deadline: 'beforeClose' });
  return state;
};

test.describe('the favours list', () => {
  test('lists soonest first, with the way still to go, from the port and from the chart', async ({ open }) => {
    const page = await at(open, three(), false);
    await page.keyboard.press('f');
    const cards = page.locator('.favours-view .card');
    await expect(cards.locator('h3')).toHaveText(['The Shahbandar of Calicut', 'The Emir of Aden', 'The Raja of Cochin']);
    await expect(cards.nth(0)).toContainText('Before the wind turns. The last day is expected between 5 and 6 November 1480: 4 to 5 days left.');
    await expect(cards.nth(0).locator('.voyage')).toHaveText('None of the 2 units is aboard yet. They must be bought in another port.');
    await expect(cards.nth(0).locator('.where')).toHaveCount(0);
    await expect(cards.nth(2).locator('.voyage')).toContainText('No voyage: keep away until the coast closes. The last day is expected between');
    await expect(cards.nth(1).locator('.voyage')).toContainText(
      /About \d+ days from here by the usual winds, by way of Cambay\. If the winds are as usual, some \d+ days to spare\./);
    await expect(cards.nth(1).locator('.where')).toHaveText('To be finished at Aden.');
    await fits(page);
    await button(page, 'Back to port').click();
    await button(page, 'Favours (F)').click();
    await page.keyboard.press('Escape');
    await button(page, 'Set sail').click();
    const map = page.locator('.chart-map');
    await expect(map).toBeVisible();
    await button(page, 'Favours').click();
    await expect(cards).toHaveCount(3);
    await fits(page);
    await page.keyboard.press('F1');
    await expect(page.getByRole('dialog', { name: 'Patrons and favours' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cards).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(page.locator('.favours-view')).toHaveCount(0);
    await expect(button(page, 'Favours')).toBeFocused();
  });

  test('over the chart leaves a course being planned as it was', async ({ open }) => {
    const page = await at(open, captain(), false);
    await button(page, 'Set sail').click();
    await page.waitForFunction(() => window.monsoonChart?.drawn() != null && !window.monsoonChart.settling());
    const colombo = world.ports.find((port) => port.id === 'colombo')!;
    const point = await page.evaluate((position) => window.monsoonChart!.project(position), colombo);
    const box = (await page.locator('.chart-map').boundingBox())!;
    await page.mouse.click(box.x + (point.x * box.width) / MAP_WIDTH, box.y + (point.y * box.width) / MAP_WIDTH);
    await button(page, 'Favours').click();
    await expect(page.locator('#no-favours')).toContainText('You hold no favour.');
    await button(page, 'Back to the chart').click();
    await expect(page.locator('#proposal-destination')).toHaveText('To Colombo');
  });

  test('lists debts, with the house and the sum, and warns of what cannot be done', async ({ open }) => {
    const state = holding(captain('kilwa'), 'aden', { ...JOBS.deliver, deadline: 'thisSeason' });
    state.patrons['calicut']!.debt = 920;
    const page = await at(open, state, false);
    await button(page, 'Favours (F)').click();
    await expect(page.locator('#debts')).toContainText('⚠ You owe the Shahbandar of Calicut 920 silver. It can be paid only in Calicut.');
    await expect(page.locator('.voyage')).toContainText('it can no longer be done in time');
    await fits(page);
  });

  test('warns where the ship may or may not be there in time', async ({ open }) => {
    // From Colombo the way is within the span of the turn after next, on a day late enough.
    const state = holding(captain('colombo'), 'calicut', JOBS.deliver);
    const favour = state.favours[0]!;
    const on = (day: number) => Object.assign(state, { step: day * world.config.stepsPerDay });
    let day = favour.lastDay - 40;
    while (day < favour.lastDay && favourVoyage(world, on(day), favour)!.fit !== 'maybe') day += 1;
    expect(favourVoyage(world, on(day), favour)!.fit).toBe('maybe');
    const page = await at(open, state, false);
    await button(page, 'Favours (F)').click();
    await expect(page.locator('.voyage')).toContainText('it may not be done in time.');
  });

  test('is in the menu for a debt alone', async ({ open }) => {
    const state = captain();
    state.patrons['aden']!.debt = 100;
    const page = await at(open, state, false);
    await button(page, 'Favours (F)').click();
    await expect(page.locator('#no-favours')).toBeVisible();
    await expect(page.locator('#debts')).toContainText('100 silver');
  });
});

test('the calendar draws the span of each favour’s last day, and no true day', async ({ open }) => {
  const page = await at(open, three(), false);
  await button(page, 'Wind calendar').click();
  await expect(page.locator('.calendar .due-span')).not.toHaveCount(0);
  await expect(page.locator('#due-list')).toContainText(
    'Favours due, by number; hatched where the day is not yet known. 1: the Shahbandar of Calicut, between 5 and 6 November 1480. '
    + '2: the Emir of Aden, between 30 March and 18 April 1481. 3: the Raja of Cochin, between');
  await fits(page);
});

test('the calendar marks a day that is known, on that day', async ({ open }) => {
  const { state, job } = known();
  const page = await at(open, holding(state, 'calicut', job), false);
  await button(page, 'Wind calendar').click();
  await expect(page.locator('.calendar .due')).toHaveCount(1);
  await expect(page.locator('.calendar .due-span')).toHaveCount(0);
  const due = fromDayNumber(state.favours[0]!.lastDay, world.config.startDate);
  await expect(page.locator('#due-list')).toContainText(`1: the Shahbandar of Calicut, ${formatDate(due)}.`);
  const mark = page.locator('.calendar .due rect');
  const middle = Number(await mark.getAttribute('x')) + Number(await mark.getAttribute('width')) / 2;
  expect(middle).toBeCloseTo(xOfDay(STRIP, dayOfYear(due)), 1);
});

test('the news tells of favours failed while the captain slept, with what was lost', async ({ open }) => {
  const days = { firstDay: null, lastDay: 0, change: 'autumn-turn' };
  const state = holding(captain(), 'calicut', { ...JOBS.houseGoods, days });
  holding(state, 'aden', { ...JOBS.deliver, days });
  const page = await at(open, carrying(state, 'pepper', 4, 'calicut'), false);
  await button(page, 'Sleep one day').click();
  await expect(lately(page)).toContainText('The favour for the Shahbandar of Calicut has failed: its last day has passed (standing −15)');
  await expect(lately(page)).toContainText('You owe the Shahbandar of Calicut 400 silver');
  await expect(lately(page)).toContainText('The favour for the Emir of Aden has failed');
});
