// The market: the nine goods, and supplies. Every figure and every refusal is the game's
// own, and the game is changed only through app.act.

import {
  buyCost, buyPrice, buyRefusal, courseDaysLeft, envoyParties, favoursBrokenByTradeHere, foodDays, holdParts, holdUsed, mostBuyable, purchaseCost, sellIncome,
  seaRations, sellRefusal, shipType, stockOf, suppliesRefusal, voyageAtWorst, waterDays, type Command,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { breakQuestionWords, breakWarningWords } from '../audience-words.ts';
import { button, covered, element } from '../dom.ts';
import { inPort } from './in-port.ts';
import { holdWords, sinceWords } from '../port-words.ts';
import { dayWords, eventWords, marketVoyageWords } from '../sailing-words.ts';
import { namesOf, portName, silverWords } from '../words.ts';

interface Offer {
  reason(): string | null;
  quiet(shared: boolean): void;
}

export const marketScreen: Screen = (root, app, show) => {
  const { world, state } = app;
  if (state === null || state.place.kind !== 'port') throw new Error('The market needs a ship in port.');
  const port = state.place.port;
  const refreshers: (() => void)[] = [];
  const rows: Record<'buy' | 'sell', Offer[]> = { buy: [], sell: [] };
  const shared = {
    buy: element('p', { id: 'why-all-buy', className: 'why' }),
    sell: element('p', { id: 'why-all-sell', className: 'why' }),
  };
  /** A reason that stops every button of a column is said once, above the table. */
  const shareReasons = () => {
    for (const side of ['buy', 'sell'] as const) {
      const [first, ...rest] = rows[side].map((each) => each.reason());
      const all = first && rest.every((reason) => reason === first) ? first : null;
      shared[side].textContent = all ?? '';
      shared[side].hidden = all === null;
      for (const each of rows[side]) each.quiet(all !== null);
    }
  };
  // A trade here may break a word given: said for as long as it can, and asked about once.
  const warning = element('div', { id: 'broken-warning', className: 'broken-warning' });
  const promisedTo = () => favoursBrokenByTradeHere(world, state)
    .map((favour) => world.patrons.patrons.find((patron) => patron.id === favour.patron)!.shownAs);
  // While a trade here is being asked about, Escape answers that and no more; but what lies
  // over the screen is answered first.
  let cancelQuestion: (() => void) | null = null;
  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || cancelQuestion === null || covered()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelQuestion();
  }, { signal: listening.signal, capture: true });
  const warn = () => {
    cancelQuestion = null;
    const names = promisedTo();
    warning.hidden = names.length === 0;
    warning.replaceChildren(...(names.length === 0 ? [] : [element('p', { className: 'warning', text: breakWarningWords(names) })]));
  };
  const refresh = () => {
    refreshers.forEach((each) => each());
    shareReasons();
    warn();
  };

  const message = element('p', { id: 'message', className: 'warning' });
  message.setAttribute('role', 'status');
  const send = (command: Command, from: HTMLButtonElement) => {
    const result = app.act(command);
    // What a trade broke is said with what was lost by it.
    const lost = result.ok
      ? result.events.filter((event) => event.type !== 'audience').map((event) => eventWords(event, 1, namesOf(world)).text)
      : [];
    message.textContent = result.ok ? lost.join('\n') : result.reason;
    refresh();
    // The same button if it can still be pressed, or else the way out: never nowhere.
    (from.disabled ? screen.back : from).focus();
  };

  // A button and, beside it, why it cannot be used.
  const offer = (name: string, press: () => void) => {
    const made = button(name, press, 'small');
    const why = element('span', { className: 'why', id: `why-${name.toLowerCase().replaceAll(' ', '-')}` });
    made.setAttribute('aria-describedby', why.id);
    let given: string | null = null;
    return {
      cell: element('div', { className: 'offer' }, made, why),
      made,
      reason: () => given,
      set(label: string, reason: string | null) {
        given = reason;
        made.textContent = label;
        made.disabled = reason !== null;
        why.textContent = reason ?? '';
      },
      /** Leaves the reason to the line above the table. */
      quiet(shared: boolean) {
        why.textContent = shared ? '' : (given ?? '');
        made.setAttribute('aria-describedby', shared ? `why-all-${made.dataset['side']}` : why.id);
      },
    };
  };

  // --- Silver and hold ---

  const silver = element('p', { id: 'silver' });
  const hold = element('p', { id: 'hold' });
  const bar = element('div', { className: 'hold-bar' });
  bar.setAttribute('aria-hidden', 'true');
  const parts = (['cargo', 'food', 'water', 'envoys'] as const).map((part) => {
    const shown = element('span', { className: `hold-${part}` });
    bar.append(shown);
    return { part, shown };
  });
  refreshers.push(() => {
    const space = shipType(world, state.ship).holdSpace;
    const used = holdParts(world, state);
    silver.textContent = silverWords(state.silver);
    hold.textContent = holdWords(holdUsed(world, state), space, used, envoyParties(state));
    for (const { part, shown } of parts) shown.style.width = `${(100 * used[part]) / space}%`;
  });

  // --- Goods ---

  const heading = (text: string, number = false) => element('th', { text, className: number ? 'number' : '' });
  const body = element('tbody');
  const table = element(
    'table',
    { className: 'goods' },
    element('thead', {}, element(
      'tr',
      {},
      heading('Good'), heading('Buy at', true), heading('Sells at', true), heading('Aboard', true),
      heading('Since your last visit'), heading('Quantity'), heading('Buy'), heading('Sell'),
    )),
    body,
  );

  for (const good of world.goods) {
    let quantity = 1;
    const box = element('input', { className: 'quantity' });
    box.inputMode = 'numeric';
    box.setAttribute('aria-label', `Quantity of ${good.name}`);
    const choose = (to: number) => {
      quantity = Math.max(1, to);
      box.value = String(quantity);
      offers();
      shareReasons();
    };
    box.addEventListener('input', () => {
      const typed = Number.parseInt(box.value, 10);
      quantity = Number.isSafeInteger(typed) && typed > 0 ? typed : 1;
      offers();
      shareReasons();
    });
    box.addEventListener('change', () => choose(quantity));
    const small = (text: string, label: string, press: () => void) => {
      const made = button(text, press, 'quiet small');
      made.setAttribute('aria-label', `${label} ${good.name}`);
      return made;
    };
    // Once a trade is made, the next starts from one again.
    const trade = (type: 'buy' | 'sell') => {
      const go = () => {
        const asked = quantity;
        quantity = 1;
        box.value = '1';
        send({ type, good: good.id, quantity: asked }, (type === 'buy' ? buy : sell).made);
      };
      const names = promisedTo();
      if (names.length === 0) return go();
      const yes = button(type === 'buy' ? 'Buy anyway' : 'Sell anyway', go, 'small');
      const cancel = () => {
        warn();
        (type === 'buy' ? buy : sell).made.focus();
      };
      const no = button('Cancel', cancel, 'quiet small');
      warning.replaceChildren(
        element('p', { id: 'break-question', className: 'warning', text: breakQuestionWords(world, type, quantity, good.id, names) }),
        yes, no);
      cancelQuestion = cancel;
      no.focus();
    };
    const buy = offer(`Buy ${good.name}`, () => trade('buy'));
    const sell = offer(`Sell ${good.name}`, () => trade('sell'));
    buy.made.dataset['side'] = 'buy';
    sell.made.dataset['side'] = 'sell';
    rows.buy.push(buy);
    rows.sell.push(sell);
    function offers(): void {
      // Past what the market holds there is no price to give.
      const priced = quantity < stockOf(state!, port, good.id);
      const cost = priced ? `: ${buyCost(world, state!, port, good.id, quantity).toLocaleString('en-GB')}` : '';
      buy.set(`Buy${cost}`, buyRefusal(world, state!, good.id, quantity));
      const refused = sellRefusal(world, state!, good.id, quantity);
      const income = refused === null ? `: ${sellIncome(world, state!, port, good.id, quantity).toLocaleString('en-GB')}` : '';
      sell.set(`Sell${income}`, refused);
    }
    const cell = (className = '') => element('td', { className });
    const [price, paid, aboard, since] = [cell('number'), cell('number'), cell('number'), cell()];
    const row = element(
      'tr',
      { id: `good-${good.id}` },
      element('th', { text: good.name }),
      price,
      paid,
      aboard,
      since,
      element('td', {}, element(
        'div',
        { className: 'amount' },
        small('−', 'One less', () => choose(quantity - 1)),
        box,
        small('+', 'One more', () => choose(quantity + 1)),
        small('Most', 'The most to buy of', () => choose(mostBuyable(world, state, good.id))),
        small('All', 'All aboard of', () => choose(state.cargo[good.id] ?? 0)),
      )),
      element('td', {}, buy.cell),
      element('td', {}, sell.cell),
    );
    [price.className, paid.className, aboard.className] = ['number price', 'number paid', 'number aboard'];
    since.className = 'since';
    body.append(row);
    box.value = '1';
    refreshers.push(() => {
      const asked = buyPrice(world, state, port, good.id);
      price.textContent = asked.toLocaleString('en-GB');
      paid.textContent = sellIncome(world, state, port, good.id, 1).toLocaleString('en-GB');
      aboard.textContent = String(state.cargo[good.id] ?? 0);
      const words = sinceWords(asked, state.ledger[port]?.before?.prices[good.id]?.buy);
      since.textContent = words.text;
      since.dataset['way'] = words.way ?? '';
      offers();
    });
  }

  // --- Supplies ---

  const food = element('p', { id: 'food' });
  const water = element('p', { id: 'water' });
  refreshers.push(() => {
    food.textContent = `Food: ${state.food.toLocaleString('en-GB')} rations, ${dayWords(foodDays(world, state))}`;
    water.textContent = `Water: ${state.water.toLocaleString('en-GB')} rations, ${dayWords(waterDays(world, state))}`;
  });
  const supplies = world.upkeep.supplyDaysOffered.map((days) => {
    // For every mouth aboard, an envoy's party too.
    const need = () => {
      const aDay = seaRations(world, state);
      return { food: days * aDay.food, water: days * aDay.water };
    };
    const made: ReturnType<typeof offer> = offer(`${dayWords(days)} of supplies`,
      () => send({ type: 'buySupplies', ...need() }, made.made));
    refreshers.push(() => {
      const asked = need();
      made.set(
        `${dayWords(days)} more: ${silverWords(purchaseCost(world, asked.food, asked.water))}`,
        suppliesRefusal(world, state, asked.food, asked.water),
      );
    });
    return made.cell;
  });

  // With a course set, how long the voyage may be, to buy for. Nothing done here changes it.
  const { course } = state;
  const voyage = course === null ? [] : [element('p', {
    id: 'voyage-days',
    text: marketVoyageWords(
      world,
      course.destinationPort === null ? 'a point at sea' : portName(world, course.destinationPort),
      courseDaysLeft(world, state)!,
      voyageAtWorst(world, state, course, course.sailedKm),
    ),
  })];

  const screen = inPort(
    root,
    show,
    element('h2', { text: `The market at ${portName(world, port)}` }),
    element('div', { className: 'market-top' }, silver, hold, bar),
    shared.buy,
    shared.sell,
    warning,
    table,
    ...voyage,
    element('div', { className: 'supplies' }, element('div', {}, food, water), ...supplies),
    message,
  );
  refresh();
  screen.back.focus();
  return () => {
    listening.abort();
    screen.clear();
  };
};
