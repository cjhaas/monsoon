// The market: the table of goods, one counter for the good chosen in it, and supplies, of a
// city or a settlement. A settlement's lists only the goods it trades. Every figure and every
// refusal is the game's own, and the game is changed only through app.act.

import {
  buyCost, buyPrice, buyRefusal, careerOver, courseDaysLeft, envoyParties, favoursBrokenByTradeHere, holdParts, holdUsed,
  mostBuyable, sellIncome, sellRefusal, sellsGood, settlementHere, shipType, stockOf, voyageAtWorst, wantsNoMoreWords,
  type Command,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { breakQuestionWords, breakWarningWords } from '../audience-words.ts';
import { button, counter, covered, element } from '../dom.ts';
import { emblem } from '../emblems.ts';
import { GAME_KEYS } from '../help.ts';
import {
  afterWords, anywayWords, buyCountWords, holdBarParts, holdFigureWords, MARKET_WORDS as WORDS, marketTitle,
  mostWords, oneLessWords, oneMoreWords, quantityOfWords, sellCountWords,
} from '../market-words.ts';
import { bar, noticeLine, tile } from '../parts.ts';
import { fetchesWords, sinceWords, type SinceVisit } from '../port-words.ts';
import { dayWords, eventWords, marketVoyageWords } from '../sailing-words.ts';
import { SETTLEMENT_WORDS as SMALL } from '../settlement-words.ts';
import { boundName, namesOf, portName } from '../words.ts';
import { suppliesBox } from '../supplies-box.ts';
import { keyed } from '../button-keys.ts';
import { inPort } from './in-port.ts';

export const marketScreen: Screen = (root, app, show) => {
  const { world, state } = app;
  if (state === null || state.place.kind === 'sea') throw new Error('The market needs a ship in port.');
  const settlement = settlementHere(world, state);
  const port = state.place.kind === 'port' ? state.place.port : null;
  const bought = (good: string) => settlement?.buys.find((row) => row.good === good);
  const sold = (good: string) => (settlement ? settlement.sells.good === good : sellsGood(world, port!, good));
  const takes = (good: string) => settlement === undefined || bought(good) !== undefined;
  const held = () => state.settlements[settlement!.id]!;
  /** How many of a good could be sold here if all else allows: at a settlement, no more than it wants. */
  const sellable = (good: string) => {
    const aboard = state.cargo[good] ?? 0;
    return settlement ? Math.min(aboard, held().wants[good] ?? 0) : aboard;
  };
  const listed = world.goods.filter((good) => settlement === undefined || sold(good.id) || takes(good.id));
  // The first good aboard is chosen, or else the first in the table.
  let chosen = listed.find((good) => (state.cargo[good.id] ?? 0) > 0) ?? listed[0]!;
  // After the last year a ship at a settlement may take on food and water, and no more.
  const over = careerOver(world, state);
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
    element('h2', { text: marketTitle(settlement?.name ?? portName(world, port!)) }),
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
      column(WORDS.good), column(WORDS.buyAt, true), column(WORDS.sellsAt, true),
      ...(settlement ? [column(SMALL.toBeHad, true), column(SMALL.willTake, true)] : [column(WORDS.since)]),
      column(WORDS.aboard, true), column(WORDS.roomEach, true), column(''),
    )),
    body,
  );
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-label', WORDS.goods);
  const paidFor = (good: string) => (settlement ? bought(good)!.price : sellIncome(world, state, port!, good, 1));
  const priceOf = (good: string) => (settlement ? settlement.sells.price : buyPrice(world, state, port!, good));
  // Where a good is not sold there is no buying price to follow: what it sells for is.
  const sinceOf = (good: string) => {
    const before = state.ledger[port!]?.before?.prices[good];
    return sold(good)
      ? sinceWords(priceOf(good), before?.buy)
      : fetchesWords(paidFor(good), before?.sell);
  };
  /** Writes the mark, and where it is not words already, names it in words. */
  const writeMark = (at: HTMLElement, { text, said }: SinceVisit) => {
    at.textContent = text;
    if (said === null) {
      at.removeAttribute('role');
      at.removeAttribute('aria-label');
    } else {
      at.setAttribute('role', 'img');
      at.setAttribute('aria-label', said);
    }
  };

  const rows = listed.map((good) => {
    const cell = (className: string) => element('td', { className });
    const [price, paid, since, aboard] = [cell('number price'), cell('number paid'), cell('since'), cell('number aboard')];
    const [stock, wants] = [cell('number stock'), cell('number wants')];
    const change = element('span');
    since.append(change);
    const mark = element('td', { className: 'chosen-mark' });
    mark.setAttribute('aria-hidden', 'true');
    const name = element('th', { text: good.name });
    name.scope = 'row';
    const row = element('tr', { id: `good-${good.id}` },
      name, price, paid, ...(settlement ? [stock, wants] : [since]), aboard,
      element('td', { className: 'number room', text: String(good.holdSpace) }), mark);
    row.addEventListener('click', () => choose(good));
    body.append(row);
    return {
      good,
      row,
      refresh() {
        if (settlement) {
          price.textContent = sold(good.id) ? number(priceOf(good.id)) : SMALL.none;
          paid.textContent = takes(good.id) ? number(paidFor(good.id)) : SMALL.none;
          stock.textContent = sold(good.id) ? number(held().stock) : SMALL.none;
          wants.textContent = takes(good.id) ? number(held().wants[good.id]!) : SMALL.none;
        } else {
          price.textContent = sold(good.id) ? number(priceOf(good.id)) : WORDS.notSold;
          price.classList.toggle('not-sold', !sold(good.id));
          paid.textContent = number(paidFor(good.id));
          const words = sinceOf(good.id);
          writeMark(change, words);
          since.dataset['way'] = words.way ?? '';
        }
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
  const [stockFact, wantsFact] = [fact(SMALL.toBeHad), fact(SMALL.willTake)];

  // One count serves both ways: typed, it goes as far as the larger of what can be bought and what
  // is aboard; + stops at what can be bought, or where nothing can be, at what can be sold.
  const count = counter(WORDS.quantity, () => {
    counts.set(chosen.id, count.value());
    warn();
    refreshCounter();
  }, {
    typed: () => Math.max(mostBuyable(world, state, chosen.id), sellable(chosen.id)),
    plus: () => mostBuyable(world, state, chosen.id) || sellable(chosen.id),
  });
  count.group.classList.add('large-count');
  const box = count.group.querySelector('input')!;
  const [less, more] = [...count.group.querySelectorAll('button')];
  const most = button('', () => count.set(mostBuyable(world, state, chosen.id)), 'look-ordinary');
  most.id = 'most';
  const all = button('', () => count.set(sellable(chosen.id)), 'look-ordinary');
  all.id = 'all-aboard';
  const noneAboard = element('p', { className: 'why-line', id: 'none-aboard', text: WORDS.noneAboard });

  const offer = (way: 'buy' | 'sell') => {
    const made = button('', () => trade(way), 'look-main');
    made.id = way;
    const why = element('p', { className: 'why-line', id: `why-${way}` });
    made.setAttribute('aria-describedby', why.id);
    return {
      made,
      why,
      /** `empty`: there is no number to trade, so the button is dead whatever the reason. */
      set(label: string, reason: string | null, empty = false) {
        made.textContent = label;
        made.disabled = empty || reason !== null;
        why.textContent = reason ?? '';
      },
    };
  };
  const buy = offer('buy');
  const sell = offer('sell');
  tradeBlock.append(buy.made, buy.why, sell.made, sell.why, noneAboard);
  // While the pointer or the focus is on Sell, the hold shows what selling would free.
  for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur']) sell.made.addEventListener(type, () => drawHold());

  function drawHold(): void {
    const { id, holdSpace } = chosen;
    const space = shipType(world, state!.ship).holdSpace;
    const free = space - holdUsed(world, state!);
    // Nothing is shown for an empty box, or for a count that cannot be traded.
    const quantity = over ? 0 : count.value();
    const selling = (sell.made.matches(':hover') || document.activeElement === sell.made)
      && sellRefusal(world, state!, id, quantity) === null;
    const way = selling ? 'sell' as const : 'buy' as const;
    const shown = quantity > 0 && (selling || quantity <= mostBuyable(world, state!, id));
    const units = quantity * holdSpace;
    holdBar.replaceChildren(bar({
      name: WORDS.hold, whole: space, parts: holdBarParts(holdParts(world, state!), envoyParties(state!)),
      legend: { rest: WORDS.free },
      // The cargo is the first part of the bar.
      ...(shown ? { preview: { way, units, part: 0, after: afterWords(way, way === 'sell' ? free + units : free - units) } } : {}),
    }));
  }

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

  const many = element('div', { className: 'counter-many' },
    element('p', { className: 'caps-label', text: WORDS.howMany }),
    count.group,
    element('div', { className: 'counter-fill' }, most, all));
  const deal = element('div', { className: 'counter-deal' }, tradeBlock, question);
  const counterBox = element('section', { id: 'counter', className: 'market-box market-counter' },
    element('p', { className: 'caps-label', text: WORDS.trading }),
    goodName,
    element('div', { className: 'counter-prices' }, buyAt, sellsAt),
    element('div', { className: 'counter-facts' }, aboardFact.line, roomFact.line,
      ...(settlement ? [stockFact.line, wantsFact.line] : [sinceFact.line])),
    many,
    deal);
  deal.hidden = over;
  counterBox.setAttribute('aria-label', WORDS.counter);

  function refreshCounter(): void {
    const { id, name } = chosen;
    count.limit();
    const quantity = count.value();
    goodName.textContent = name;
    box.setAttribute('aria-label', quantityOfWords(name));
    less!.setAttribute('aria-label', oneLessWords(name));
    more!.setAttribute('aria-label', oneMoreWords(name));
    // No buying price is shown for what is not sold: the reason beside Buy says why.
    const forSale = sold(id);
    buyAt.hidden = !forSale;
    if (forSale) buyAt.querySelector('.tile-figure')!.textContent = number(priceOf(id));
    sellsAt.hidden = !takes(id);
    if (takes(id)) sellsAt.querySelector('.tile-figure')!.textContent = number(paidFor(id));
    const aboard = state!.cargo[id] ?? 0;
    aboardFact.value.textContent = String(aboard);
    roomFact.value.textContent = String(chosen.holdSpace);
    if (!settlement) {
      const since = sinceOf(id);
      // With no visit before, "First visit" says it alone.
      sinceFact.name.hidden = state!.ledger[port!]?.before?.prices[id] === undefined;
      writeMark(sinceFact.value, since);
      sinceFact.value.dataset['way'] = since.way ?? '';
    }
    const [canBuy, canSell] = [mostBuyable(world, state!, id), sellable(id)];
    // With nothing to be bought, the reason under Buy says it; with none aboard, one line does.
    most.textContent = mostWords(canBuy);
    most.hidden = canBuy === 0;
    all.textContent = canSell === aboard ? WORDS.allAboard : SMALL.allTheyTake;
    all.hidden = canSell === 0;
    aboardFact.line.hidden = aboard === 0;
    // Of a good neither sold here nor aboard there is nothing to count.
    many.hidden = over || (!forSale && aboard === 0);
    // With no number in the box, the reasons are those that would stop even one.
    const empty = quantity === 0;
    const asked = empty ? 1 : quantity;
    // Past what the market holds there is no price to give.
    const enough = forSale && !empty && (settlement ? quantity <= held().stock : quantity < stockOf(state!, port!, id));
    const cost = !enough ? null : settlement ? quantity * priceOf(id) : buyCost(world, state!, port!, id, quantity);
    // Where a good is not sold there is nothing to refuse: the table says so.
    buy.set(buyCountWords(quantity, cost), forSale ? buyRefusal(world, state!, id, asked) : null, empty || !forSale);
    buy.made.hidden = buy.why.hidden = !forSale;
    const refused = sellRefusal(world, state!, id, asked);
    const income = refused !== null || empty ? null
      : settlement ? quantity * paidFor(id) : sellIncome(world, state!, port!, id, quantity);
    sell.set(sellCountWords(quantity, income), refused, empty);
    sell.made.hidden = sell.why.hidden = aboard === 0;
    noneAboard.hidden = aboard !== 0 || !takes(id);
    if (settlement) {
      // With none to be had, or no more wanted, the reason under the button may say so: then only it does.
      stockFact.line.hidden = !forSale || (held().stock === 0 && !over);
      stockFact.value.textContent = number(forSale ? held().stock : 0);
      wantsFact.line.hidden = !takes(id) || (aboard > 0 && !over && refused === wantsNoMoreWords(settlement.name));
      wantsFact.value.textContent = number(takes(id) ? held().wants[id]! : 0);
    }
    drawHold();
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

  // With a course set, how long the voyage may be, to buy for. Nothing done here changes it.
  const { course } = state;
  const voyage = course === null ? [] : [element('p', {
    id: 'voyage-days',
    text: marketVoyageWords(
      world,
      boundName(world, course) ?? WORDS.atSea,
      courseDaysLeft(world, state)!,
      voyageAtWorst(world, state, course, course.sailedKm),
    ),
  })];
  const supplies = suppliesBox(app, send, () => rows.find((each) => each.good === chosen)!.row);
  supplies.element.append(...voyage);

  // --- A command, and all that follows from it ---

  const message = element('div', { id: 'message' });
  message.setAttribute('role', 'status');

  function refresh(): void {
    const space = shipType(world, state!.ship).holdSpace;
    silver.textContent = number(state!.silver);
    hold.textContent = holdFigureWords(holdUsed(world, state!), space);
    rows.forEach((each) => each.refresh());
    refreshCounter();
    supplies.refresh();
    warn();
  }

  function send(command: Command, from: HTMLButtonElement, instead?: () => HTMLElement): void {
    const result = app.act(command);
    // What a trade broke is said with what was lost by it.
    const said = result.ok
      ? result.events.filter((event) => event.type !== 'audience').map((event) => eventWords(event, 1, namesOf(world)).text)
      : [result.reason];
    message.replaceChildren(...said.map((text) => element('p', { text })));
    refresh();
    // The same button if it can still be pressed, or else what is named for it, or the way out:
    // never nowhere.
    // At a settlement, where the last is soon bought or sold, a dead button's keys stay in the market.
    const rest = () => (settlement ? rows.find((each) => each.good === chosen)!.row : screen.back);
    (from.disabled ? instead?.() ?? rest() : from).focus();
  }

  const foot = element('div', { className: 'market-foot' });
  // The counter comes before the supplies, so that Tab goes from the table to the counter.
  const screen = inPort(root, app, show, head, holdBox, warning,
    ...(over ? [noticeLine(SMALL.over)] : []),
    element('div', { className: 'market-main' }, table, counterBox, supplies.element), foot);
  screen.back.className = 'look-quiet';
  keyed(screen.back, 'back');
  foot.append(screen.back, message);
  count.set(1);
  refresh();
  screen.back.focus();
  return () => {
    listening.abort();
    screen.clear();
  };
};
