// The prices last seen in every port visited.

import { dayNumber, sellsGood } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { element } from '../dom.ts';
import { ledgerMarks } from '../ledger-marks.ts';
import { MARKET_WORDS } from '../market-words.ts';
import { agoWords } from '../port-words.ts';
import { dateWords, portName } from '../words.ts';
import { inPort } from './in-port.ts';

export const ledgerScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const today = dayNumber(state, world);
  const here = state.place.kind === 'port' ? state.place.port : null;
  const marks = new Map(world.goods.map((good) => [good.id, ledgerMarks(state.ledger, good.id, (port) => sellsGood(world, port, good.id))]));
  const visited = Object.entries(state.ledger)
    .flatMap(([port, entry]) => (entry ? [{ port, entry }] : []))
    .sort((a, b) => b.entry.day - a.entry.day || Number(b.port === here) - Number(a.port === here));

  const head = element('tr', {}, element('th', { text: 'Port' }), element('th', { text: 'Last seen' }),
    ...world.goods.map((good) => element('th', { text: good.name, className: 'number' })));
  const rows = visited.map(({ port, entry }) =>
    element(
      'tr',
      { id: `ledger-${port}` },
      element('th', { text: port === here ? `${portName(world, port)} (here)` : portName(world, port) }),
      element('td', {}, element('div', { text: agoWords(today, entry.day) }), element('div', { text: dateWords(world, entry.day) })),
      ...world.goods.map((good) => {
        const price = entry.prices[good.id];
        const { cheapest, best } = marks.get(good.id)!;
        const figure = (word: string, value: number | undefined) =>
          element('div', { text: value === undefined ? '—' : `${word} ${value.toLocaleString('en-GB')}` });
        // No number where the good is not sold: a dash, named for those who do not see it.
        const notSold = (word: string) => {
          const dash = element('span', { className: 'not-sold', text: '—' });
          dash.setAttribute('role', 'img');
          dash.setAttribute('aria-label', MARKET_WORDS.notSoldThere);
          return element('div', {}, document.createTextNode(`${word} `), dash);
        };
        const line = (said: HTMLElement, mark: string | false) =>
          element('div', {}, said, element('div', { className: 'mark', text: mark || '' }));
        return element(
          'td',
          { className: `number good-${good.id}` },
          line(sellsGood(world, port, good.id) ? figure('Buy', price?.buy) : notSold('Buy'), cheapest.includes(port) && '▼ cheapest'),
          line(figure('Sell', price?.sell), best.includes(port) && '▲ best'),
        );
      }),
    ),
  );
  const scroll = element('div', { className: 'ledger-scroll' },
    element('table', { className: 'goods ledger' }, element('thead', {}, head), element('tbody', {}, ...rows)));
  scroll.tabIndex = 0;

  const screen = inPort(
    root,
    show,
    element('h2', { text: 'Ledger' }),
    element('p', { text: 'Prices as they were when each port was last seen, not as they are today.' }),
    scroll,
  );
  screen.back.focus();
  return screen.clear;
};
