// The ledger: a grid of every port seen against every good, one price in each cell, and a page
// about one good alone. The same view is the screen reached from the port and the cover laid
// over the sailing view and the planning chart. It only reads the game.

import { keyed } from './button-keys.ts';
import { dayNumber, sellsGood } from '../sim/index.ts';
import type { App } from './app.ts';
import { button, element } from './dom.ts';
import { bestRun, bestSale, isOld, priceRanks, seenPorts, type Ranked, type Way } from './ledger-marks.ts';
import {
  gainWords, hintWords, LEDGER_WORDS as WORDS, markedPriceWords, runWords, sellsBestWords,
} from './ledger-words.ts';
import { MARKET_WORDS } from './market-words.ts';
import { agoWords } from './port-words.ts';
import { portName } from './words.ts';

export interface LedgerView {
  element: HTMLElement;
  /** Once the view is on the stage: puts the focus on the way out. */
  arrived(): void;
  /** From a good's page goes back to the grid and says so; on the grid does nothing. */
  stepBack(): boolean;
}

export function ledgerView(app: App, backWords: string, leave: () => void): LedgerView {
  const { world } = app;
  const state = app.state!;
  const today = dayNumber(state, world);
  const here = state.place.kind === 'port' ? state.place.port : null;
  const ports = seenPorts(state.ledger, here);
  const sells = (good: string) => (port: string) => sellsGood(world, port, good);
  const aboard = Object.values(state.cargo).some((units) => units > 0);
  const way = (): Way => app.ledgerWay ?? (aboard ? 'sell' : 'buy');
  /** The good whose page is open, or null for the grid. */
  let page: string | null = null;

  const back = keyed(button(backWords, leave, 'look-quiet'), 'back');
  const head = element('div', { className: 'ledger-head' },
    element('h2', { text: WORDS.title }), element('p', { text: WORDS.asSeen }), back);
  const body = element('div', { className: 'ledger-body' });
  const view = element('div', { className: 'ledger-view' }, head, body);

  const tag = (text: string, kind: string) => element('span', { className: `ledger-tag ${kind}`, text });
  const portCell = (port: string) => [
    element('span', { text: portName(world, port) }),
    ...(port === here ? [tag(WORDS.here, 'here')] : []),
  ];
  const seenCell = (day: number) => [
    element('span', { text: agoWords(today, day) }),
    ...(isOld(today, day, world.config.ledgerOldDays) ? [tag(WORDS.old, 'old')] : []),
  ];

  /** A box that scrolls is reached by Tab, so that the keys can scroll it; no other is. */
  function fitScrolls(): void {
    for (const box of body.querySelectorAll<HTMLElement>('.ledger-scroll, .ledger-list ol')) {
      if (box.scrollHeight > box.clientHeight + 1) box.tabIndex = 0;
    }
  }

  function grid(): Node[] {
    const chosen = way();
    const ways = (['sell', 'buy'] as const).map((each) => {
      const made = button(each === 'sell' ? WORDS.selling : WORDS.buying, () => {
        app.ledgerWay = each;
        draw();
        body.querySelector<HTMLElement>(`#ledger-way-${each}`)!.focus();
      }, 'ledger-way');
      made.id = `ledger-way-${each}`;
      made.setAttribute('aria-pressed', String(chosen === each));
      return made;
    });
    const group = element('div', { className: 'ledger-switch' }, ...ways);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', WORDS.which);

    const ranks = new Map(world.goods.map((good) => [good.id, new Map(
      priceRanks(state.ledger, good.id, chosen, here, sells(good.id)).map((each) => [each.port, each]),
    )]));
    const cell = (good: string, found: Ranked | undefined) => {
      const made = element('td', { className: `number good-${good}` });
      if (found === undefined) {
        // Only when buying: the good is not sold there, and the empty cell is named so.
        const empty = element('span', { className: 'not-sold' });
        empty.setAttribute('role', 'img');
        empty.setAttribute('aria-label', MARKET_WORDS.notSoldThere);
        made.append(empty);
        return made;
      }
      made.textContent = markedPriceWords(chosen, found.price, found.best);
      if (found.tint > 0) made.classList.add(`tint-${chosen}-${found.tint}`);
      if (found.best) made.classList.add('best');
      return made;
    };
    const headings = world.goods.map((good) => {
      const open = button(good.name, () => openGood(good.id), 'ledger-good-head');
      open.id = `ledger-head-${good.id}`;
      const made = element('th', { className: 'number' }, open);
      made.scope = 'col';
      return made;
    });
    const columns = [WORDS.port, WORDS.lastSeen].map((text) => {
      const made = element('th', { text });
      made.scope = 'col';
      return made;
    });
    const rows = ports.map(({ port, day }) => {
      const name = element('th', {}, ...portCell(port));
      name.scope = 'row';
      return element('tr', { id: `ledger-${port}` }, name, element('td', { className: 'seen' }, ...seenCell(day)),
        ...world.goods.map((good) => cell(good.id, ranks.get(good.id)!.get(port))));
    });
    return [
      element('div', { className: 'ledger-choose' }, group, element('p', { id: 'ledger-hint', text: hintWords(chosen) })),
      element('div', { className: 'ledger-scroll' }, element('table', { className: 'ledger' },
        element('thead', {}, element('tr', {}, ...columns, ...headings)), element('tbody', {}, ...rows))),
    ];
  }

  function list(id: string, title: string, kind: Way, ranked: Ranked[]): HTMLElement {
    const most = Math.max(...ranked.map((each) => each.price));
    const rows = ranked.map((each) => {
      const bar = element('span', { className: `ledger-bar ${kind}` }, element('span'));
      (bar.firstElementChild as HTMLElement).style.width = `${Math.round((100 * each.price) / most)}%`;
      bar.setAttribute('aria-hidden', 'true');
      const made = element('li', { className: each.best ? 'best' : '' },
        element('span', { className: 'ledger-port' }, ...portCell(each.port)),
        bar,
        element('span', { className: 'ledger-price', text: markedPriceWords(kind, each.price, each.best) }),
        element('span', { className: 'ledger-seen' }, ...seenCell(each.day)));
      made.dataset['port'] = each.port;
      return made;
    });
    return element('section', { id, className: 'ledger-list' },
      element('h4', { className: 'caps-label', text: title }), element('ol', {}, ...rows));
  }

  function goodPage(id: string): Node[] {
    const good = world.goods.find((each) => each.id === id)!;
    const choices = world.goods.map((each) => {
      const sale = bestSale(state.ledger, each.id, here);
      const made = button('', () => openGood(each.id), 'ledger-choice');
      made.id = `ledger-choice-${each.id}`;
      made.append(element('span', { className: 'ledger-choice-name', text: each.name }),
        ...(sale === null ? [] : [element('span', {
          className: 'ledger-note', text: sellsBestWords(portName(world, sale.port), sale.price),
        })]));
      made.setAttribute('aria-pressed', String(each.id === id));
      return made;
    });
    const nav = element('nav', { className: 'ledger-goods' },
      button(WORDS.allPrices, () => stepBack(), 'look-ordinary'), ...choices);
    nav.setAttribute('aria-label', WORDS.goods);

    const buys = priceRanks(state.ledger, id, 'buy', here, sells(id));
    const run = bestRun(state.ledger, id, here, sells(id));
    const said = element('p', { id: 'ledger-run' });
    if (run === null) said.textContent = buys.length === 0 ? WORDS.noSeller : WORDS.noGain;
    else {
      said.append(`${runWords(portName(world, run.from), run.buy, portName(world, run.to), run.sell)} `,
        element('strong', { text: gainWords(run.gain) }));
    }
    return [element('div', { className: 'ledger-page' }, nav, element('section', { className: 'ledger-good' },
      element('div', { className: 'ledger-title' }, element('h3', { text: good.name }), said),
      element('div', { className: 'ledger-lists' },
        list('ledger-sells', WORDS.sellList, 'sell', priceRanks(state.ledger, id, 'sell', here, sells(id))),
        // With nobody selling, the sentence above has said so.
        ...(buys.length === 0 ? [] : [list('ledger-buys', WORDS.buyList, 'buy', buys)]))))];
  }

  function draw(): void {
    body.replaceChildren(...(page === null ? grid() : goodPage(page)));
    fitScrolls();
  }

  function openGood(id: string): void {
    page = id;
    draw();
    body.querySelector<HTMLElement>(`#ledger-choice-${id}`)!.focus();
  }

  function stepBack(): boolean {
    if (page === null) return false;
    const was = page;
    page = null;
    draw();
    body.querySelector<HTMLElement>(`#ledger-head-${was}`)!.focus();
    return true;
  }

  draw();
  return {
    element: view,
    arrived() {
      fitScrolls();
      back.focus();
    },
    stepBack,
  };
}

