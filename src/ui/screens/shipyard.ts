// The shipyard: your ship and her repairs, and the ships sold in this port.

import {
  buyShipRefusal, careerOver, dailyCost, dayNumber, repairQuote, repairRefusal, shipQuote, shipType, standsAt,
  type Command, type Ship,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, counter, element } from '../dom.ts';
import { emblem, lineIcon } from '../emblems.ts';
import { bar, reasonLine, resultLine, sidePanel } from '../parts.ts';
import {
  boughtWords, buyWords, favouredNoteWords, hullUnitWords, noneSoldWords, purchaseSum, repairButtonWords,
  repairedWords, repairTimeWords, shipRows, soundWords, type Sum,
} from '../shipyard-words.ts';
import { dateWords, portName } from '../words.ts';
import { keyed } from '../button-keys.ts';
import { inPort } from './in-port.ts';

export const shipyardScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  if (state.place.kind !== 'port') throw new Error('The shipyard needs a ship in port.');
  const port = state.place.port;
  const today = () => dateWords(world, dayNumber(state, world));

  const panel = sidePanel({
    emblem: emblem('shipyard', 220),
    port: portName(world, port),
    screen: 'The shipyard',
    date: today(),
    silver: state.silver.toLocaleString('en-GB'),
  });

  const message = resultLine('');
  message.id = 'message';

  /** The tag, the name and the facts of one ship. */
  const head = (tag: string, type: Ship, own?: Ship) => {
    const facts = element('dl', { className: 'ship-facts' });
    for (const { id, label, figure, comparison } of shipRows(type, own)) {
      const value = element('dd', {}, element('span', { className: 'ship-figure', text: figure }));
      if (comparison) {
        const said = element('span', { className: 'ship-compared', text: comparison.text });
        if (comparison.way) said.dataset['way'] = comparison.way;
        value.append(said);
      }
      const row = element('div', { className: 'ship-row' }, element('dt', { className: 'caps-label', text: label }), value);
      row.dataset['fact'] = id;
      facts.append(row);
    }
    return [
      element('p', { className: `ship-tag${own ? ' for-sale' : ''}`, text: tag }),
      element('h3', { text: type.name }),
      facts,
    ];
  };

  // --- Your ship, and her repairs. Built once, so that the count and the focus stay put. ---

  const hullFigure = element('span', { className: 'hull-figure' });
  const hullUnit = element('span', { className: 'hull-unit' });
  const hull = element('p', { id: 'hull' },
    element('span', { className: 'caps-label', text: 'Hull' }), new Text(' '), hullFigure, new Text(' '), hullUnit);
  const hullBar = element('div');
  const sound = element('p', { id: 'sound' }, lineIcon('check'), element('span', { text: soundWords }));
  const quote = element('p', { id: 'quote' });
  const why = reasonLine('');
  why.id = 'why-repair';

  const missing = () => shipType(world, state.ship).sturdiness - state.ship.hull;
  // What the last command did is no longer said once a count is chosen that is refused.
  const points = counter('Points of hull to repair', () => {
    refresh();
    if (repair.disabled) message.textContent = '';
  });
  points.group.classList.add('large-count');
  const all = button('All', () => points.set(missing()), 'look-ordinary');
  const repair = button('Repair', () => {
    const asked = points.value();
    send({ type: 'repair', points: asked }, repairedWords(asked, repairQuote(world, state, asked).days));
  }, 'look-main');
  repair.setAttribute('aria-describedby', why.id);
  const work = element('div', { className: 'yard-work' },
    element('div', { className: 'yard-repair count-row' }, points.group, all, repair), quote, why);

  const ownHead = element('div', { className: 'ship-head' });
  const own = element('section', { className: 'ship-card' }, ownHead,
    element('div', { className: 'ship-foot' }, hull, hullBar, sound, work));
  const sales = element('div', { className: 'yard-sales' });

  /** A command, and what to say once it is done. */
  function send(command: Command, done: string): void {
    const pressed = document.activeElement;
    const result = app.act(command);
    message.textContent = result.ok ? done : result.reason;
    // Repairs take days: if the last year has gone by meanwhile, the yard is shut.
    if (careerOver(world, state!)) {
      show('port');
      return;
    }
    refresh();
    // A button pressed by keys may now be gone, hidden or refused: the focus goes to Back to port.
    if (pressed instanceof HTMLButtonElement
      && (!pressed.isConnected || pressed.disabled || pressed.closest('[hidden]'))) screen.back.focus();
  }

  function saleCard(type: Ship): HTMLElement {
    const price = shipQuote(world, state!, type.id);
    const sum = purchaseSum(price);
    const part = ({ label, figure }: Sum, id: string) => element('div', { className: 'sum-part', id: `${id}-${type.id}` },
      element('p', { className: 'caps-label', text: label }),
      ...(figure === '' ? [] : [element('p', { className: 'sum-figure', text: figure })]));
    const sign = (text: string) => {
      const made = element('span', { className: 'sum-sign', text });
      made.setAttribute('aria-hidden', 'true');
      return made;
    };
    const result = part(sum.result, 'result');
    result.classList.add('sum-result');
    if (sum.receive) result.classList.add('receive');
    const reason = buyShipRefusal(world, state!, type.id);
    const buy = button(buyWords(price.net),
      () => send({ type: 'buyShip', ship: type.id }, boughtWords(type.name, price.net)), 'look-main');
    buy.disabled = reason !== null;
    const refused = reasonLine(reason ?? '');
    refused.id = `why-buy-${type.id}`;
    refused.hidden = reason === null;
    if (reason !== null) buy.setAttribute('aria-describedby', refused.id);
    return element('section', { className: 'ship-card', id: `sale-${type.id}` },
      element('div', { className: 'ship-head' }, ...head('For sale', type, shipType(world, state!.ship))),
      element('div', { className: 'ship-foot' },
        element('div', { className: 'sum' }, part(sum.first, 'first'), sign('−'), part(sum.second, 'second'), sign('='), result),
        buy, refused));
  }

  function refresh(): void {
    const type = shipType(world, state!.ship);
    const asked = points.value();
    const short = missing();
    const { silver: cost, days } = repairQuote(world, state!, asked);
    panel.querySelector('#date')!.textContent = today();
    panel.querySelector('#silver')!.textContent = state!.silver.toLocaleString('en-GB');

    own.id = `own-${type.id}`;
    ownHead.replaceChildren(...head('Your ship', type));
    hullFigure.textContent = `${state!.ship.hull} of ${type.sturdiness}`;
    hullUnit.textContent = hullUnitWords(short);
    hullBar.replaceChildren(bar({
      name: 'Hull', whole: type.sturdiness, parts: [{ name: 'sound', value: state!.ship.hull, fill: 'lapis' }],
    }));
    // A sound hull has one line in place of the count and the buttons.
    sound.hidden = short !== 0;
    work.hidden = short === 0;
    const reason = repairRefusal(world, state!, asked);
    repair.textContent = repairButtonWords(asked, short, cost);
    repair.disabled = reason !== null;
    quote.textContent = repairTimeWords(asked, short, days, dailyCost(world, state!));
    why.textContent = reason ?? '';
    why.hidden = reason === null;

    const sold = world.ships.filter((ship) => ship.soldAt.includes(port));
    const forSale = sold.filter((ship) => ship.id !== state!.ship.type);
    // Two cards share the column's height, each in a closer form.
    sales.classList.toggle('compact', forSale.length > 1);
    sales.replaceChildren(...(forSale.length > 0
      ? forSale.map(saleCard)
      : [element('section', { className: 'ship-card none' },
        element('h3', { text: 'Ships for sale' }),
        element('p', { id: 'none-sold', text: noneSoldWords(sold.length, portName(world, port)) }))]));
  }

  const favoured = element('p', { id: 'favored', text: favouredNoteWords(world.patrons.favouredDiscount) });
  favoured.hidden = !standsAt(world, state, port, world.patrons.favouredFromBand);
  const foot = element('div', { className: 'yard-foot' });
  const content = element('div', { className: 'side-content yard' },
    element('div', { className: 'yard-ships' }, own, sales), foot);
  const screen = inPort(root, app, show, panel, content);
  screen.back.className = 'look-quiet';
  keyed(screen.back, 'back');
  foot.append(screen.back, element('div', { className: 'yard-said' }, favoured, message));
  refresh();
  (work.hidden || repair.disabled ? screen.back : repair).focus();
  return screen.clear;
};
