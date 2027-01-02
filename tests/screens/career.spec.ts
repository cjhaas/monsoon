// Property, age, retirement, the life summary and the end of the career.

import type { Page } from '@playwright/test';
import {
  captainAge, dispatch, hashState, lifeSummary, propertyChoices, toSave, type GameState, type PropertyTier,
} from '../../src/sim';
import {
  beforeRetiringFullest, burdened, dayOn, loadSlot, middling, onDay, owning, poor, rich, richest,
} from './career-states';
import { expect, test, type Game } from './fixtures';
import { chartFromSea } from './to-chart';
import { button, captain, fits, holding, JOBS, offering, sized, stand, tokenColor, unbroken, world } from './patron-states';

const QUERY = 'debug=1&seed=1';
const stateOf = async (page: Page): Promise<GameState> => (await page.evaluate(() => window.monsoonGame!.state()))!;
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const menu = (page: Page) => page.locator('.port-menu button');

async function at(open: (query: string) => Promise<Game>, state: GameState): Promise<Page> {
  const page = await sized(await open(QUERY));
  await loadSlot(page, state);
  return page;
}

async function toProperty(page: Page): Promise<void> {
  await button(page, 'Audience').click();
  await button(page, 'Property and title').click();
  await expect(heading(page, 'Property')).toBeVisible();
  await expect(page.locator('.side-port')).toHaveText('Calicut');
  await expect(button(page, 'Back to the audience')).toBeFocused();
}

const row = (page: Page, tier: PropertyTier) => page.locator(`#property-${tier}`);

// --- Property ---

test.describe('property', () => {
  const standing = (value: number, silver = 500_000, great = 0) => {
    const state = stand(captain('calicut', silver), 'calicut', value);
    Object.assign(state.patrons['calicut']!, { favoursDone: great, greatFavoursDone: great });
    return offering(state, null);
  };

  for (const [name, state] of [
    ['a stranger with little silver', () => standing(0, 100)],
    ['the trusted, short of silver', () => standing(45, 100)],
    ['the trusted', () => standing(45)],
    ['the favored', () => standing(65)],
    ['of the house without a great favor', () => standing(85)],
    ['of the house with one', () => standing(85, 500_000, 1)],
  ] as const) {
    test(`shows each tier to ${name}: the button, or the game’s own reasons`, async ({ open }) => {
      const page = await at(open, state());
      await toProperty(page);
      const choices = propertyChoices(world, await stateOf(page), 'calicut');
      for (const { tier, row: offered, reasons } of choices) {
        await expect(row(page, tier)).toContainText(offered.name);
        await expect(row(page, tier)).toContainText(`${offered.price.toLocaleString('en-GB')} silver`);
        await expect(row(page, tier).locator('.why')).toHaveText(reasons);
        // The button stands on every card not held, with its sum; refused, it says why beside it.
        const buy = row(page, tier).getByRole('button', { name: `Buy ${offered.name}` });
        await expect(buy).toHaveText(`Buy: ${offered.price.toLocaleString('en-GB')} silver`);
        if (reasons.length === 0) await expect(buy).toBeEnabled();
        else {
          await expect(buy).toBeDisabled();
          await expect(buy).toHaveAccessibleDescription(reasons.join(' '));
        }
        await expect(row(page, tier).locator('.tile-figure')).toHaveText(
          [`${offered.price.toLocaleString('en-GB')} silver`, `${offered.yield.toLocaleString('en-GB')} silver`]);
        await expect(row(page, tier).locator('.tile .caps-label')).toHaveText(['Price', 'Yearly yield']);
        await expect(row(page, tier).locator('.tile-note')).toHaveText(['every 1 January']);
        // The title and the button keep their places at the head of the card; reasons run down from under it.
        const card = (await row(page, tier).boundingBox())!;
        const title = (await row(page, tier).locator('h3').boundingBox())!;
        const button_ = (await buy.boundingBox())!;
        const first = (await row(page, 'house').boundingBox())!;
        expect(title.y - card.y).toBeCloseTo((await row(page, 'house').locator('h3').boundingBox())!.y - first.y, 0);
        expect(button_.y - card.y).toBeCloseTo((await row(page, 'house').locator('.property-action button').boundingBox())!.y - first.y, 0);
        let above = button_.y + button_.height;
        for (const why of await row(page, tier).locator('.why').all()) {
          const box = (await why.boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(above);
          above = box.y + box.height;
        }
      }
      await unbroken(page, '.property-action');
      await expect(page.locator('#silver')).toHaveText((await stateOf(page)).silver.toLocaleString('en-GB'));
      await expect(page.locator('#date')).toHaveText('1 November 1480');
      await expect(page.locator('svg[data-seal]')).toHaveCount(1);
      await expect(row(page, 'house')).toContainText('In the town · passes to your heirs');
      await fits(page);
    });
  }

  test('names every reason there is: the band, the great favour and the silver', async ({ open }) => {
    const page = await at(open, standing(0, 100));
    await toProperty(page);
    await expect(row(page, 'land')).toContainText('must reach Of the house before you can buy');
    await expect(row(page, 'land')).toContainText('You must first have done a great favor');
    await expect(row(page, 'land')).toContainText('more than you have');
  });

  for (const how of ['mouse', 'keys'] as const) {
    test(`buys each tier, by ${how}, only after asking`, async ({ open }) => {
      const page = await at(open, standing(85, 500_000, 1));
      await toProperty(page);
      const press = async (name: string | RegExp) => {
        if (how === 'mouse') return button(page, name).click();
        await button(page, name).focus();
        await page.keyboard.press('Enter');
      };
      for (const { tier, row: offered } of propertyChoices(world, await stateOf(page), 'calicut')) {
        const before = await stateOf(page);
        const buy = row(page, tier).getByRole('button', { name: `Buy ${offered.name}` });
        await press(`Buy ${offered.name}`);
        await expect(button(page, 'Cancel')).toBeFocused();
        await expect(row(page, tier)).toContainText(`for ${offered.price.toLocaleString('en-GB')} silver?`);
        await fits(page);
        if (how === 'mouse') await button(page, 'Cancel').click();
        else await page.keyboard.press('Escape');
        await expect(buy).toBeFocused();
        expect(hashState(await stateOf(page))).toBe(hashState(before));
        await press(`Buy ${offered.name}`);
        await press('Buy it');
        await expect(row(page, tier).locator('.held-since')).toHaveText('✓ Yours since 1480');
        await expect(page.locator('#result')).toContainText(`You have bought ${offered.name}`);
        await expect(button(page, 'Back to the audience')).toBeFocused();
        expect((await stateOf(page)).silver).toBe(before.silver - offered.price);
        await expect(page.locator('#silver')).toHaveText((before.silver - offered.price).toLocaleString('en-GB'));
      }
      expect((await stateOf(page)).patrons['calicut']!.property.map((each) => each.tier)).toEqual(['house', 'compound', 'land']);
      await fits(page);
      await page.keyboard.press('Escape');
      await expect(page.locator('#standing')).toBeVisible();
    });
  }

  test('keeps the side panel where it is, whatever the state', async ({ open }) => {
    const page = await at(open, standing(0, 100));
    const places = async () => {
      await toProperty(page);
      return Promise.all(['svg[data-seal]', 'h2', '#date', '#silver']
        .map(async (part) => (await page.locator(`.side-panel ${part}`).boundingBox())!.y));
    };
    const without = await places();
    await button(page, 'Back to the audience').click();
    await button(page, 'Back to port').click();
    await loadSlot(page, standing(65));
    const titled = await places();
    await expect(page.locator('#title-held')).toBeVisible();
    for (const [i, y] of titled.entries()) expect(y).toBeCloseTo(without[i]!, 0);
  });

  test('shows the title held, and has help of its own', async ({ open }) => {
    const page = await at(open, standing(65));
    await toProperty(page);
    const { name } = world.patrons.patrons.find((patron) => patron.id === 'calicut')!.title;
    await expect(page.locator('.side-panel #title-held')).toHaveText(`You hold the title ${name}.`);
    await page.keyboard.press('F1');
    const help = page.getByRole('dialog', { name: 'Property, age and retirement' });
    await expect(help).toContainText('every 1 January');
    await expect(help).toContainText('1520');
    await fits(page);
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
  });

  test('is not offered to a captain in debt', async ({ open }) => {
    const state = captain();
    state.patrons['calicut']!.debt = 920;
    const page = await at(open, state);
    await button(page, 'Audience').click();
    await expect(page.locator('#debt')).toBeVisible();
    await expect(button(page, 'Property and title')).toBeHidden();
  });
});

// --- Age ---

test('the captain’s age has a tile of its own, and is a year more on the anniversary', async ({ open }) => {
  const page = await at(open, captain());
  await expect(page.locator('#date')).toHaveText('1 November 1480');
  await expect(page.locator('#age')).toHaveText('20');
  await page.evaluate((day) => window.monsoonGame!.setDay(day), dayOn(1481, 10, 31));
  await expect(page.locator('#age')).toHaveText('20');
  await button(page, 'Sleep one day').click();
  await expect(page.locator('#date')).toHaveText('1 November 1481');
  await expect(page.locator('#age')).toHaveText('21');
  expect(captainAge(world, await stateOf(page))).toBe(21);
});

// --- Retiring ---

test.describe('retiring', () => {
  const consequences = (page: Page) => page.locator('#consequences');

  test('says what is given up and what becomes owed, and “Not yet” changes nothing', async ({ open }) => {
    const page = await at(open, burdened());
    const before = hashState(await stateOf(page));
    for (const goBack of [() => button(page, 'Not yet').click(), () => page.keyboard.press('Escape')]) {
      await button(page, 'Retire').click();
      await expect(heading(page, 'Retire from the sea?')).toBeVisible();
      await expect(heading(page, 'If you retire today')).toBeVisible();
      await expect(button(page, 'Not yet')).toBeFocused();
      await expect(button(page, 'Retire for good')).toHaveClass('look-main');
      await expect(button(page, 'Not yet')).toHaveClass('look-quiet');
      await expect(button(page, 'Retire for good')).toHaveCSS('background-color', await tokenColor(page, 'lapis'));
      await expect(consequences(page)).toContainText('The career ends for good.');
      await expect(consequences(page)).toContainText('The 3 favors you still hold are given up');
      await expect(consequences(page)).toContainText('becomes a debt: 400 silver to the Shahbandar of Calicut.');
      await expect(page.locator('#figure-worth')).toHaveText('4,600 silver');
      await fits(page);
      await goBack();
      await expect(page.locator('.port-menu')).toBeVisible();
    }
    expect(hashState(await stateOf(page))).toBe(before);
    // The focus starts on “Not yet”: a key struck twice retires nobody.
    await page.keyboard.press('r');
    await page.keyboard.press('Enter');
    await expect(page.locator('.port-menu')).toBeVisible();
    expect(hashState(await stateOf(page))).toBe(before);
  });

  test('says nothing of favours or debts where there are none', async ({ open }) => {
    const page = await at(open, captain());
    await page.keyboard.press('R');
    await expect(consequences(page).locator('p')).toHaveCount(2);
    await expect(consequences(page)).not.toContainText('favour');
    await page.keyboard.press('F1');
    await expect(page.getByRole('dialog', { name: 'Property, age and retirement' })).toBeVisible();
    await fits(page);
  });

  test('for good opens the summary, saves it, and leaves no way back into the game', async ({ open }) => {
    const page = await at(open, burdened());
    await button(page, 'Retire').click();
    await button(page, 'Retire for good').click();
    await expect(heading(page, 'The life of a captain')).toBeVisible();
    await expect(page.locator('#retired')).toHaveText('This captain has retired. The career cannot be played on.');
    expect((await stateOf(page)).retired).not.toBeNull();
    await expect.poll(() => page.evaluate(async () => (await window.monsoon!.saves.read('autosave'))[0]?.text ?? ''))
      .toContain('"retired":1483');
    await expect.poll(() => careersIn(page)).toHaveLength(1);
    await fits(page);
    await noWayBack(page);
  });

  test('by the keys, from a port with no ruler', async ({ open }) => {
    const page = await at(open, captain('mogadishu'));
    await page.keyboard.press('r');
    await button(page, 'Retire for good').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#closing-line')).toBeVisible();
  });
});

/** Every key the port and the chart listen for does nothing but lead out to the title. */
async function noWayBack(page: Page): Promise<void> {
  const before = hashState(await stateOf(page));
  for (const key of ['a', 'f', 'r', ' ', '1', '2', '3', '4', 'Enter', 'ArrowLeft', '+', '-', 'Home', 'Tab']) {
    // The focused button takes Enter and Space: the way out is looked at last.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(key);
    await expect(heading(page, 'The life of a captain')).toBeVisible();
  }
  await expect(page.getByRole('button')).toHaveText(['Back to the title screen', 'HelpF1']);
  expect(hashState(await stateOf(page))).toBe(before);
}

// --- The summary ---

test.describe('the life summary', () => {
  for (const [name, make] of [['poorest', poor], ['middling', middling], ['rich', rich], ['fullest', richest]] as const) {
    test(`of the ${name} life gives the game’s own figures, and fits`, async ({ open }) => {
      const state = make();
      const page = await at(open, state);
      const told = lifeSummary(world, state);
      const silver = (amount: number) => `${amount < 0 ? '−' : ''}${Math.abs(amount).toLocaleString('en-GB')} silver`;
      await expect(page.locator('#closing-line')).toHaveText(told.closingLine);
      await expect(button(page, 'Back to the title screen')).toBeFocused();
      await expect(page.locator('#life-span')).toContainText(`aged ${told.age}`);
      await expect(page.locator('#life-span')).toContainText(`${told.yearsAtSea.years} years at sea`);
      await expect(page.locator('#figure-ports')).toHaveText(`${told.portsCalled} of ${told.portsInAll}`);
      await expect(page.locator('#figure-voyages')).toHaveText(told.voyages.toLocaleString('en-GB'));
      await expect(page.locator('#figure-done')).toContainText(`${told.favours.done}`);
      await expect(page.locator('#figure-failed')).toHaveText(`${told.favours.failed}`);
      await expect(page.locator('#figure-silver')).toHaveText(silver(told.silver));
      await expect(page.locator('#figure-yield')).toHaveText(silver(told.yearlyYield));
      if (told.debts === 0) await expect(page.locator('#figure-debts')).toHaveCount(0);
      else {
        await expect(page.locator('#figure-debts')).toHaveText(silver(told.debts));
        await expect(page.locator('#figure-worth')).toHaveText(silver(told.worth));
        await expect(page.locator('#figure-debts')).toHaveCSS('color', await tokenColor(page, 'loss'));
      }
      await expect(page.locator('#home')).toHaveText(
        told.home === null ? 'You have no home of your own.' : `Your home: ${told.home.name}, held from ${told.home.shownAs}.`);
      await expect(page.locator('.houses tbody tr')).toHaveCount(world.patrons.patrons.length);
      for (const house of told.patrons) {
        const line = page.locator(`#house-${house.id}`);
        await expect(line).toContainText(house.band.name);
        if (house.title !== null) await expect(line).toContainText(house.title);
      }
      await expect(page.locator('.life-figures .tile')).toHaveCount(told.debts === 0 ? 6 : 8);
      await fits(page);
      await page.keyboard.press('F1');
      await expect(page.getByRole('dialog', { name: 'Property, age and retirement' })).toBeVisible();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(heading(page, 'Monsoon')).toBeVisible();
    });
  }

  test('the question of retiring fits with the fullest life', async ({ open }) => {
    const page = await at(open, beforeRetiringFullest());
    await button(page, 'Retire').click();
    await expect(page.locator('#consequences p')).toHaveCount(4);
    await expect(page.locator('.houses tbody tr')).toHaveCount(world.patrons.patrons.length);
    await fits(page);
  });
});

test('a retired career is marked in the load list, and Continue and Load open its summary', async ({ open }) => {
  const page = await sized(await open(QUERY));
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, middling()));
  await page.reload();
  const resume = button(page, 'Continue: the life of a retired captain');
  await resume.click();
  await expect(heading(page, 'The life of a captain')).toBeVisible();
  await noWayBack(page);
  await button(page, 'Back to the title screen').click();
  await button(page, 'Load').click();
  await expect(page.locator('#slot-row-slot-1 .summary')).toHaveText('Retired 1497, Mombasa, 9,400 silver');
  await button(page, 'Load Slot 1').click();
  await expect(heading(page, 'The life of a captain')).toBeVisible();
  // Looking at it has saved nothing over the other slots, only to a slot of its own.
  await button(page, 'Back to the title screen').click();
  const slots = await page.evaluate(() => window.monsoon!.saves.list());
  expect(slots.filter((slot) => !slot.startsWith('retired-'))).toEqual(['slot-1']);
  expect(slots).toHaveLength(2);
});

test.describe('a retired career held only in an ordinary slot', () => {
  /** A career in Slot 1 and nowhere else, as one retired before careers had slots of their own. */
  async function inSlot1(open: (query: string) => Promise<Game>): Promise<Page> {
    const page = await sized(await open(QUERY));
    await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, middling()));
    await page.reload();
    return page;
  }

  for (const [name, how] of [
    ['Continue', async (page: Page) => button(page, 'Continue: the life of a retired captain').click()],
    ['Load', async (page: Page) => {
      await button(page, 'Load').click();
      await button(page, 'Load Slot 1').click();
    }],
  ] as const) {
    test(`is given one when opened by ${name}`, async ({ open }) => {
      const page = await inSlot1(open);
      await how(page);
      await expect(heading(page, 'The life of a captain')).toBeVisible();
      await expect.poll(() => careersIn(page)).toHaveLength(1);
      await expect(page.locator('#save-problem')).toBeHidden();
      await button(page, 'Back to the title screen').click();
      await button(page, 'Load').click();
      await expect(careerRows(page).locator('.summary')).toHaveText('Retired 1497, Mombasa, 9,400 silver');
    });
  }

  test('is said not to have been saved where that fails', async ({ open }) => {
    const page = await inSlot1(open);
    await page.evaluate(() => window.monsoonGame!.failSaves('the disk is full'));
    await button(page, 'Continue: the life of a retired captain').click();
    await expect(page.locator('#save-problem')).toHaveText('⚠ The game could not be saved: the disk is full');
    expect(await careersIn(page)).toEqual([]);
  });
});

// --- Where a retired career is kept ---

const careersIn = (page: Page) =>
  page.evaluate(async () => (await window.monsoon!.saves.list()).filter((slot) => slot.startsWith('retired-')));
const careerRows = (page: Page) => page.locator('[id^="slot-row-retired-"]');

test.describe('a retired career’s own save', () => {
  /** From the title, a new game with a day slept, put down again so that it is autosaved. */
  async function anotherGame(page: Page): Promise<void> {
    await button(page, 'New game').click();
    await button(page, 'Begin').click();
    await button(page, 'Sleep one day').click();
    await button(page, 'Title').click();
  }

  for (const how of ['mouse', 'keys'] as const) {
    test(`outlasts a later game’s autosave, and opens on the summary, retired by ${how}`, async ({ open }) => {
      const page = await at(open, captain());
      if (how === 'mouse') {
        await button(page, 'Retire').click();
        await button(page, 'Retire for good').click();
      } else {
        await page.keyboard.press('r');
        await button(page, 'Retire for good').focus();
        await page.keyboard.press('Enter');
      }
      await expect(heading(page, 'The life of a captain')).toBeVisible();
      await button(page, 'Back to the title screen').click();

      // While the Autosave holds the same career, it is listed once.
      await button(page, 'Load').click();
      await expect(careerRows(page).locator('.summary')).toHaveText('Retired 1480, Calicut, 5,000 silver');
      await expect(page.locator('#slot-row-autosave .summary')).toHaveText('Holds the retired career listed below.');
      await expect(button(page, 'Load Autosave')).toHaveCount(0);
      await button(page, 'Back').click();

      await anotherGame(page);
      await button(page, 'Load').click();
      await expect(page.locator('#slot-row-autosave .summary')).toHaveText(/^Calicut, 2 November 1480, /);
      await expect(careerRows(page).locator('.summary')).toHaveText('Retired 1480, Calicut, 5,000 silver');
      // Nor is the career said a second time among the Autosave’s earlier versions.
      await expect(page.locator('#slot-row-autosave .earlier li', { hasText: 'Retired' })).toHaveCount(0);
      await button(page, /^Load the career: Retired 1480/).click();
      await expect(heading(page, 'The life of a captain')).toBeVisible();
      await noWayBack(page);
    });
  }

  test('is never offered to be saved over', async ({ open }) => {
    const page = await at(open, captain());
    await page.keyboard.press('r');
    await button(page, 'Retire for good').click();
    await button(page, 'Back to the title screen').click();
    await button(page, 'New game').click();
    await button(page, 'Begin').click();
    await button(page, 'Save').click();
    await expect(page.getByRole('button', { name: /^Save in / })).toHaveCount(world.config.saveSlots);
    await expect(careerRows(page)).toHaveCount(0);
    for (let slot = 1; slot <= world.config.saveSlots; slot += 1) {
      await expect(page.locator(`#slot-row-slot-${slot}`)).not.toContainText('Retired');
    }
  });

  test('is one row among many, all on the stage and each to be reached', async ({ open }) => {
    const page = await sized(await open(QUERY));
    const texts = Array.from({ length: 8 }, (_, i) => {
      const state = middling();
      state.silver = 1_000 + i;
      return toSave(world, state);
    });
    for (const [i, text] of texts.entries()) {
      await page.evaluate(([slot, save]) => window.monsoon!.saves.write(slot!, save!), [`retired-${i}`, text]);
    }
    await button(page, 'Load').click();
    await expect(careerRows(page)).toHaveCount(8);
    const stage = (await page.locator('#stage').boundingBox())!;
    for (const part of [page.locator('.slots'), button(page, 'Back'), heading(page, 'Load')]) {
      const box = (await part.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(stage.y - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height + 1);
    }
    // The last written is listed first, so the first written is at the foot.
    const last = careerRows(page).last();
    await expect(last.locator('.summary')).toHaveText('Retired 1497, Mombasa, 1,000 silver');
    await expect(last).not.toBeInViewport();
    await last.getByRole('button').focus();
    await expect(last).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(heading(page, 'The life of a captain')).toBeVisible();
  });

  test('that cannot be written is said to be so, and the retirement stands', async ({ open }) => {
    const page = await at(open, captain());
    await page.evaluate(() => window.monsoonGame!.failSaves('the disk is full'));
    await page.keyboard.press('r');
    await button(page, 'Retire for good').click();
    await expect(page.locator('#save-problem')).toHaveText('⚠ The game could not be saved: the disk is full');
    expect((await stateOf(page)).retired).not.toBeNull();
  });
});

test('the chart and the favours list give one course the same days', async ({ open }) => {
  const state = holding(captain('colombo'), 'calicut', JOBS.envoy);
  state.favours[0] = { ...state.favours[0]!, kind: 'deliver', good: 'cotton-cloth', units: 2, payment: 1 } as GameState['favours'][number];
  delete (state.favours[0] as { party?: string }).party;
  delete (state.favours[0] as { port?: string }).port;
  const sailing = dispatch(state, { type: 'setCourse', destination: { kind: 'port', port: 'calicut' } }, world);
  expect(sailing.ok).toBe(true);
  expect(dispatch(state, { type: 'advanceTime', steps: 1 }, world).ok).toBe(true);
  const page = await sized(await open(QUERY));
  await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, state));
  await button(page, 'Load').click();
  await button(page, 'Load Slot 1').click();
  await chartFromSea(page);
  const days = /about (\d+ days?)/i;
  await expect(page.getByText(/At sea, bound for Calicut: about/)).toBeVisible();
  const charted = days.exec((await page.getByText(/At sea, bound for Calicut/).textContent())!)![1];
  await button(page, 'Favors').click();
  await expect(page.locator('.favours-view .voyage')).toContainText(`bout ${charted} from here`);
});

// --- The end of the career ---

test.describe('the end of the career', () => {
  test('the last year is said to be the last', async ({ open }) => {
    const page = await at(open, onDay(captain(), dayOn(1520, 3, 1)));
    await expect(page.locator('#last-year')).toHaveText('This is your last year at sea.');
    await expect(page.locator('#career-over')).toHaveCount(0);
    await expect(button(page, 'Market')).toBeVisible();
  });

  test('after it, the port has nothing left but to retire, and no key leads elsewhere', async ({ open }) => {
    const state = onDay(burdened(), dayOn(1521, 1, 2));
    state.favours.forEach((favour) => (favour.lastDay = dayOn(1521, 6, 1)));
    const page = await at(open, state);
    await expect(page.locator('#career-over')).toContainText(
      'The year 1520 is past. Your sailing days are over: it is time to retire.');
    await expect(menu(page)).toHaveText(['FavorsF', 'RetireR']);
    await expect(button(page, 'Retire')).toBeFocused();
    await fits(page);
    for (const key of ['a', ' ', '1', 'Escape']) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press(key);
      await expect(page.locator('.port-menu')).toBeVisible();
    }
    await page.keyboard.press('f');
    await expect(page.locator('.favours-view .voyage')).toHaveText(
      Array(3).fill('Your sailing days are over: nothing more can be done for this.'));
    await expect(page.locator('.favours-view .held-card')).toHaveCount(3);
    await expect(page.locator('.favours-view .tile')).toHaveCount(0);
    await fits(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('r');
    await button(page, 'Retire for good').click();
    await expect(page.locator('#closing-line')).toBeVisible();
  });

  test('a year that turns while the captain sleeps changes the menu', async ({ open }) => {
    const page = await at(open, onDay(captain(), dayOn(1520, 12, 31)));
    await button(page, 'Sleep one day').click();
    await expect(page.locator('#career-over')).toBeVisible();
    await expect(menu(page)).toHaveText(['RetireR']);
  });

  test('a ship at sea is told to make for a port, and sails on', async ({ open }) => {
    const state = onDay(captain(), dayOn(1521, 2, 1));
    state.place = { kind: 'sea', position: { longitude: 70, latitude: 6 } };
    state.departed = { port: 'calicut', day: 0 };
    const page = await sized(await open(QUERY));
    await page.evaluate((text) => window.monsoon!.saves.write('slot-1', text), toSave(world, state));
    await button(page, 'Load').click();
    await button(page, 'Load Slot 1').click();
    // Said once on the sailing view as it opens, and standing on the planning chart.
    await expect(page.locator('#notice')).toContainText('The year 1520 is past: make for a port.');
    await chartFromSea(page);
    await expect(page.locator('#career-over')).toHaveText('⚠ The year 1520 is past: make for a port.');
    await expect(page.locator('#message')).toHaveText('');
  });
});

// --- The port's menu ---

test('no name on the cards of the fullest port menu wraps or spills over its edge', async ({ open }) => {
  const page = await at(open, holding(captain(), 'aden', JOBS.stayAway));
  await expect(menu(page)).toHaveCount(9);
  /** Each card’s name, or the whole of a button with none. */
  const badly = () => menu(page).evaluateAll((all) => all.filter((each) => {
    // Without the key's cap, which stands apart in the corner.
    const name = each.querySelector('.place-name') ?? each.firstChild!;
    const words = document.createRange();
    words.selectNodeContents(name);
    const [box, card] = [words.getBoundingClientRect(), each.getBoundingClientRect()];
    return words.getClientRects().length > 1 || box.left < card.left || box.right > card.right || each.scrollWidth > each.clientWidth;
  }).map((each) => (each.querySelector('.place-name') ?? each.firstChild!).textContent));
  expect(await badly()).toEqual([]);
  await fits(page);
  // And the look does find a name too long.
  const long = 'Wait for the wind to come round to the quarter that carries a ship home';
  await menu(page).nth(6).locator('.place-name').evaluate((each, text) => (each.textContent = text), long);
  expect(await badly()).toEqual([long]);
});

test('owning property shows it as held', async ({ open }) => {
  const state = owning(stand(captain(), 'calicut', 85), 'calicut', ['house', 'compound', 'land']);
  const page = await at(open, state);
  await toProperty(page);
  await expect(page.locator('.held-since')).toHaveText(Array(3).fill('✓ Yours since 1480'));
  await fits(page);
});
