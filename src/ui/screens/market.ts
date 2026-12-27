// The market: the table of goods, one counter for the good chosen in it, and supplies. Every
// figure and every refusal is the game's own, and the game is changed only through app.act.

import {
  buyCost, buyPrice, buyRefusal, courseDaysLeft, envoyParties, favoursBrokenByTradeHere, foodDays, holdParts, holdUsed,
  mostBuyable, purchaseCost, sellIncome, seaRations, sellRefusal, sellsGood, shipType, stockOf, suppliesRefusal, voyageAtWorst,
  waterDays, type Command,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { breakQuestionWords, breakWarningWords } from '../audience-words.ts';
import { button, counter, covered, element } from '../dom.ts';
import { emblem } from '../emblems.ts';
import { GAME_KEYS } from '../help.ts';
import {
  allAboardWords, anywayWords, buyCountWords, holdBarParts, holdFigureWords, MARKET_WORDS as WORDS, marketTitle,
  mostWords, oneLessWords, oneMoreWords, quantityOfWords, rationsWords, sellCountWords, suppliesButtonWords,
} from '../market-words.ts';
import { bar, tile } from '../parts.ts';
import { fetchesWords, sinceWords } from '../port-words.ts';
import { eventWords, marketVoyageWords } from '../sailing-words.ts';
import { namesOf, portName } from '../words.ts';
import { inPort } from './in-port.ts';

export const marketScreen: Screen = (root, app, show) => {
  const { world, state } = app;
  if (state === null || state.place.kind !== 'port') throw new Error('The market needs a ship in port.');
  const port = state.place.port;
  // The first good aboard is chosen, or else the first in the table.
  let chosen = world.goods.find((good) => (state.cargo[good.id] ?? 0) > 0) ?? world.goods[0]!;
  /** The count asked for of each good. A good not yet counted, or just traded, starts at 1. */
  const counts = new Map<string, number>();
  const listening = new AbortController();
  const number = (value: number) => value.toLocaleString('en-GB');

  // A trade here may break a word given: said above the table for as long as it can, and asked
  // about in the counter.
  const warning = element('div', { id: 'broken-warning', className: 'broken-warning' });
  const question = element('div', { className: 'counter-question' });
  const tradeBlock = element('div', { className: 'counter-trade' });
  const promisedTo = () => favoursBrokenByTradeHere(world, state)
    .map((favour) => world.patrons.patrons.find((patron) => patron.id === favour.patron)!.shownAs);
  // While a trade here is being asked about, Escape answers that and no more; but what lies
  // over the screen is answered first.
  let cancelQuestion: (() => void) | null = null;
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || cancelQuestion === null || covered()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelQuestion();
  }, { signal: listening.signal, capture: true });
  /** Says the warning as it now stands, and puts away any question being asked. */
  const warn = () => {
    cancelQuestion = null;
    question.hidden = true;
    question.replaceChildren();
    tradeBlock.classList.remove('asked');
    const names = promisedTo();
    warning.hidden = names.length === 0;
    warning.replaceChildren(...(names.length === 0 ? [] : [element('p', { className: 'notice-line', text: breakWarningWords(names) })]));
  };

  // --- Heading, silver and hold ---

  const silver = element('p', { id: 'silver' });
  const head = element('header', { className: 'market-head' },
    emblem('market', 72),
    element('h2', { text: marketTitle(portName(world, port)) }),
    element('div', { className: 'market-silver' }, element('p', { className: 'caps-label', text: WORDS.silver }), silver));
  const hold = element('p', { id: 'hold' });
  const holdBar = element('div', { className: 'market-hold-bar' });
  const holdBox = element('section', { className: 'market-box market-hold' },
    element('p', { className: 'caps-label', text: WORDS.hold }), hold, holdBar);

  // --- The table: one row for every good ---

  const column = (text: string, numeric = false) => element('th', { text, className: numeric ? 'number' : '' });
  const body = element('tbody');
  const table = element(
    'table',
    { className: 'goods' },
    element('thead', {}, element(
      'tr',
      {},
      column(WORDS.good), column(WORDS.buyAt, true), column(WORDS.sellsAt, true), column(WORDS.since),
      column(WORDS.aboard, true), column(WORDS.roomEach, true), column(''),
    )),
    body,
  );
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-label', WORDS.goods);
  const paidFor = (good: string) => sellIncome(world, state, port, good, 1);
  // Where a good is not sold there is no buying price to follow: what it sells for is.
  const sinceOf = (good: string) => {
    const before = state.ledger[port]?.before?.prices[good];
    return sellsGood(world, port, good)
      ? sinceWords(buyPrice(world, state, port, good), before?.buy)
      : fetchesWords(paidFor(good), before?.sell);
  };

  const rows = world.goods.map((good) => {
    const cell = (className: string) => element('td', { className });
    const [price, paid, since, aboard] = [cell('number price'), cell('number paid'), cell('since'), cell('number aboard')];
    const mark = element('td', { className: 'chosen-mark' });
    mark.setAttribute('aria-hidden', 'true');
    const name = element('th', { text: good.name });
    name.scope = 'row';
    const row = element('tr', { id: `good-${good.id}` },
      name, price, paid, since, aboard, element('td', { className: 'number room', text: String(good.holdSpace) }), mark);
    row.addEventListener('click', () => choose(good));
    body.append(row);
    return {
      good,
      row,
      refresh() {
        const sold = sellsGood(world, port, good.id);
        price.textContent = sold ? number(buyPrice(world, state, port, good.id)) : WORDS.notSold;
        price.classList.toggle('not-sold', !sold);
        paid.textContent = number(paidFor(good.id));
        const words = sinceOf(good.id);
        since.textContent = words.text;
        since.dataset['way'] = words.way ?? '';
        aboard.textContent = String(state.cargo[good.id] ?? 0);
        const is = good === chosen;
        row.setAttribute('aria-selected', String(is));
        // One stop for Tab in the whole table: the row chosen.
        row.tabIndex = is ? 0 : -1;
        mark.textContent = is ? '\u203a' : '';
      },
    };
  });

  // --- The counter: the chosen good, how many, and Buy and Sell ---

  const goodName = element('h3', { id: 'chosen' });
  const buyAt = tile({ label: WORDS.buyAt, figure: '' });
  const sellsAt = tile({ label: WORDS.sellsAt, figure: '' });
  const fact = (label: string) => {
    const value = element('span', { className: 'fact-figure' });
    const name = element('span', { text: `${label} ` });
    return { line: element('p', {}, name, value), name, value };
  };
  const [aboardFact, roomFact, sinceFact] = [fact(WORDS.aboard), fact(WORDS.roomEach), fact(WORDS.since)];
  sinceFact.value.classList.add('since');

  const count = counter(WORDS.quantity, () => {
    counts.set(chosen.id, count.value());
    warn();
    refreshCounter();
  });
  count.group.classList.add('large-count');
  const box = count.group.querySelector('input')!;
  const [less, more] = [...count.group.querySelectorAll('button')];
  const most = button('', () => count.set(mostBuyable(world, state, chosen.id)), 'look-ordinary');
  most.id = 'most';
  const all = button('', () => count.set(state.cargo[chosen.id] ?? 0), 'look-ordinary');
  all.id = 'all-aboard';

  const offer = (way: 'buy' | 'sell') => {
    const made = button('', () => trade(way), 'look-main');
    made.id = way;
    const why = element('p', { className: 'why-line', id: `why-${way}` });
    made.setAttribute('aria-describedby', why.id);
    return {
      made,
      why,
      set(label: string, reason: string | null) {
        made.textContent = label;
        made.disabled = reason !== null;
        why.textContent = reason ?? '';
      },
    };
  };
  const buy = offer('buy');
  const sell = offer('sell');
  tradeBlock.append(buy.made, buy.why, sell.made, sell.why);

  function trade(way: 'buy' | 'sell'): void {
    const pressed = way === 'buy' ? buy.made : sell.made;
    const good = chosen.id;
    const go = () => {
      const asked = count.value();
      // Once a trade is made, the next starts from one again.
      count.set(1);
      send({ type: way, good, quantity: asked }, pressed);
    };
    const names = promisedTo();
    if (names.length === 0) return go();
    const yes = button(anywayWords(way), go, 'look-ordinary');
    const cancel = () => {
      warn();
      pressed.focus();
    };
    const no = button(WORDS.cancel, cancel, 'look-main');
    tradeBlock.classList.add('asked');
    question.hidden = false;
    question.replaceChildren(
      element('p', { id: 'break-question', className: 'notice-line', text: breakQuestionWords(world, way, count.value(), good, names) }),
      element('div', { className: 'counter-answers' }, yes, no));
    cancelQuestion = cancel;
    no.focus();
  }

  const counterBox = element('section', { id: 'counter', className: 'market-box market-counter' },
    element('p', { className: 'caps-label', text: WORDS.trading }),
    goodName,
    element('div', { className: 'counter-prices' }, buyAt, sellsAt),
    element('div', { className: 'counter-facts' }, aboardFact.line, roomFact.line, sinceFact.line),
    element('div', { className: 'counter-many' },
      element('p', { className: 'caps-label', text: WORDS.howMany }),
      count.group,
      element('div', { className: 'counter-fill' }, most, all)),
    element('div', { className: 'counter-deal' }, tradeBlock, question));
  counterBox.setAttribute('aria-label', WORDS.counter);

  function refreshCounter(): void {
    const { id, name } = chosen;
    const quantity = count.value();
    goodName.textContent = name;
    box.setAttribute('aria-label', quantityOfWords(name));
    less!.setAttribute('aria-label', oneLessWords(name));
    more!.setAttribute('aria-label', oneMoreWords(name));
    // No buying price is shown for what is not sold: the reason beside Buy says why.
    const sold = sellsGood(world, port, id);
    buyAt.hidden = !sold;
    if (sold) buyAt.querySelector('.tile-figure')!.textContent = number(buyPrice(world, state!, port, id));
    sellsAt.querySelector('.tile-figure')!.textContent = number(paidFor(id));
    aboardFact.value.textContent = String(state!.cargo[id] ?? 0);
    roomFact.value.textContent = String(chosen.holdSpace);
    const since = sinceOf(id);
    // With no visit before, "First visit" says it alone.
    sinceFact.name.hidden = state!.ledger[port]?.before?.prices[id] === undefined;
    sinceFact.value.textContent = since.text;
    sinceFact.value.dataset['way'] = since.way ?? '';
    const [canBuy, held] = [mostBuyable(world, state!, id), state!.cargo[id] ?? 0];
    most.textContent = mostWords(canBuy);
    most.disabled = canBuy === 0;
    all.textContent = allAboardWords(held);
    all.disabled = held === 0;
    // Past what the market holds there is no price to give.
    const cost = sold && quantity < stockOf(state!, port, id) ? buyCost(world, state!, port, id, quantity) : null;
    buy.set(buyCountWords(quantity, cost), buyRefusal(world, state!, id, quantity));
    const refused = sellRefusal(world, state!, id, quantity);
    sell.set(sellCountWords(quantity, refused === null ? sellIncome(world, state!, port, id, quantity) : null), refused);
  }

  function choose(good: (typeof world.goods)[number]): void {
    if (good === chosen) return;
    chosen = good;
    count.set(counts.get(good.id) ?? 1);
    rows.forEach((each) => each.refresh());
  }

  // Up and down choose the row above or below, wherever on the screen the focus is, save in the
  // count box, which keeps them.
  window.addEventListener('keydown', (event) => {
    const [up, down] = GAME_KEYS.choose;
    const step = event.key === up ? -1 : event.key === down ? 1 : 0;
    if (step === 0 || event.target === box || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || covered()) return;
    event.preventDefault();
    const held = document.activeElement;
    const at = rows.findIndex((each) => each.good === chosen);
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + step))]!;
    choose(next.good);
    // The focus moves with the choice from a row, and to it from a control that can no longer
    // be pressed.
    const lost = held instanceof HTMLButtonElement
      && (!held.isConnected || held.disabled || held.closest('[hidden]') !== null);
    if (lost || rows.some((each) => each.row === held)) next.row.focus();
  }, { signal: listening.signal });

  // --- Supplies ---

  const food = element('p', { id: 'food' });
  const water = element('p', { id: 'water' });
  const supplies = world.upkeep.supplyDaysOffered.map((days) => {
    // For every mouth aboard, an envoy's party too.
    const need = () => {
      const aDay = seaRations(world, state);
      return { food: days * aDay.food, water: days * aDay.water };
    };
    const why = element('p', { className: 'why-line', id: `why-supplies-${days}` });
    const made = button('', () => send({ type: 'buySupplies', ...need() }, made), 'look-ordinary');
    made.setAttribute('aria-describedby', why.id);
    return {
      cell: element('div', { className: 'offer' }, made, why),
      refresh() {
        const asked = need();
        const reason = suppliesRefusal(world, state, asked.food, asked.water);
        made.textContent = suppliesButtonWords(days, purchaseCost(world, asked.food, asked.water));
        made.disabled = reason !== null;
        why.textContent = reason ?? '';
      },
    };
  });

  // With a course set, how long the voyage may be, to buy for. Nothing done here changes it.
  const { course } = state;
  const voyage = course === null ? [] : [element('p', {
    id: 'voyage-days',
    text: marketVoyageWords(
      world,
      course.destinationPort === null ? WORDS.atSea : portName(world, course.destinationPort),
      courseDaysLeft(world, state)!,
      voyageAtWorst(world, state, course, course.sailedKm),
    ),
  })];
  const suppliesBox = element('section', { className: 'market-box supplies' },
    element('div', { className: 'supplies-aboard' }, element('p', { className: 'caps-label', text: WORDS.foodAndWater }), food, water),
    ...supplies.map((each) => each.cell),
    ...voyage);

  // --- A command, and all that follows from it ---

  const message = element('div', { id: 'message' });
  message.setAttribute('role', 'status');

  function refresh(): void {
    const space = shipType(world, state!.ship).holdSpace;
    silver.textContent = number(state!.silver);
    hold.textContent = holdFigureWords(holdUsed(world, state!), space);
    holdBar.replaceChildren(bar({
      name: WORDS.hold, whole: space, parts: holdBarParts(holdParts(world, state!), envoyParties(state!)),
      legend: { rest: WORDS.free },
    }));
    rows.forEach((each) => each.refresh());
    refreshCounter();
    food.textContent = rationsWords(WORDS.food, state!.food, foodDays(world, state!));
    water.textContent = rationsWords(WORDS.water, state!.water, waterDays(world, state!));
    supplies.forEach((each) => each.refresh());
    warn();
  }

  function send(command: Command, from: HTMLButtonElement): void {
    const result = app.act(command);
    // What a trade broke is said with what was lost by it.
    const said = result.ok
      ? result.events.filter((event) => event.type !== 'audience').map((event) => eventWords(event, 1, namesOf(world)).text)
      : [result.reason];
    message.replaceChildren(...said.map((text) => element('p', { text })));
    refresh();
    // The same button if it can still be pressed, or else the way out: never nowhere.
    (from.disabled ? screen.back : from).focus();
  }

  const foot = element('div', { className: 'market-foot' });
  // The counter comes before the supplies, so that Tab goes from the table to the counter.
  const screen = inPort(root, show, head, holdBox, warning,
    element('div', { className: 'market-main' }, table, counterBox, suppliesBox), foot);
  screen.back.className = 'look-quiet';
  foot.append(screen.back, message);
  count.set(1);
  refresh();
  screen.back.focus();
  return () => {
    listening.abort();
    screen.clear();
  };
};
