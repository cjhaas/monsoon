// The shipyard: repairs, and the ships sold in this port.

import {
  buyShipRefusal, careerOver, dailyCost, dayNumber, repairQuote, repairRefusal, shipQuote, shipType, type Command, type Ship,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, counter, element } from '../dom.ts';
import { windwardWords } from '../port-words.ts';
import { dayWords } from '../sailing-words.ts';
import { dateWords, portName, silverWords } from '../words.ts';
import { inPort } from './in-port.ts';

export const shipyardScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  if (state.place.kind !== 'port') throw new Error('The shipyard needs a ship in port.');
  const port = state.place.port;

  const date = element('p', { id: 'date' });
  const silver = element('p', { id: 'silver' });
  const hull = element('p', { id: 'hull' });
  const quote = element('p', { id: 'quote' });
  const why = element('span', { className: 'why', id: 'why-repair' });
  const message = element('p', { id: 'message', className: 'warning' });
  message.setAttribute('role', 'status');
  const ships = element('div', { className: 'ships' });

  const missing = () => shipType(world, state.ship).sturdiness - state.ship.hull;
  const points = counter('Points of hull to repair', () => refresh());
  const all = button('All', () => points.set(missing()), 'quiet small');
  const repair = button('Repair', () => send({ type: 'repair', points: points.value() }), 'small');
  repair.setAttribute('aria-describedby', why.id);

  function send(command: Command): void {
    const result = app.act(command);
    message.textContent = result.ok ? '' : result.reason;
    // Repairs take days: if the last year has gone by meanwhile, the yard is shut.
    if (careerOver(world, state)) show('port');
    else refresh();
  }

  function card(type: Ship, mine: boolean): HTMLElement {
    const facts = element('dl', { className: 'facts' });
    const fact = (term: string, value: string) => facts.append(element('dt', { text: term }), element('dd', { text: value }));
    fact('Hold', `${type.holdSpace} units`);
    fact('With a fair wind', `${type.baseSpeed} km a day`);
    fact('Crew', `needs ${type.crewNeeded}, holds ${type.crewMaximum}`);
    fact('Sturdiness', `${type.sturdiness} points`);
    const made = element('section', { className: 'card ship', id: `${mine ? 'own' : 'sale'}-${type.id}` },
      element('h3', { text: mine ? `Your ${type.name}` : type.name }), facts,
      element('p', { text: windwardWords(type.windwardAbility) }));
    if (mine) return made;
    const { price, tradeIn, net } = shipQuote(world, state!, type.id);
    fact('Price', silverWords(price));
    fact('Yours fetches', silverWords(tradeIn));
    fact(net > 0 ? 'You receive' : 'To pay', silverWords(Math.abs(net)));
    const reason = buyShipRefusal(world, state!, type.id);
    const buy = button(`Buy the ${type.name}`, () => send({ type: 'buyShip', ship: type.id }), 'small');
    buy.disabled = reason !== null;
    made.append(buy, element('p', { className: 'why', text: reason ?? '' }));
    return made;
  }

  function refresh(): void {
    const { sturdiness } = shipType(world, state!.ship);
    const asked = points.value();
    const { silver: cost, days } = repairQuote(world, state!, asked);
    date.textContent = dateWords(world, dayNumber(state!, world));
    silver.textContent = silverWords(state!.silver);
    hull.textContent = `Hull: ${state!.ship.hull} of ${sturdiness} points`;
    const reason = repairRefusal(world, state!, asked);
    // No price is named for work that is not wanted.
    quote.textContent = asked > missing() ? '' : `${asked} ${asked === 1 ? 'point' : 'points'}: ${silverWords(cost)}, ${dayWords(days)}. Those days also cost ${silverWords(days * dailyCost(world, state!))} in wages and port charges.`;
    repair.disabled = reason !== null;
    why.textContent = reason ?? '';
    const sold = world.ships.filter((type) => type.soldAt.includes(port));
    const forSale = sold.filter((type) => type.id !== state!.ship.type);
    const none = sold.length === 0
      ? `No ships are sold at ${portName(world, port)}.`
      : 'No ships are sold here that you do not already own.';
    ships.replaceChildren(
      card(shipType(world, state!.ship), true),
      ...(forSale.length > 0
        ? forSale.map((type) => card(type, false))
        : [element('section', { className: 'card ship' },
          element('h3', { text: 'Ships for sale' }), element('p', { id: 'none-sold', text: none }))]),
    );
  }

  const screen = inPort(
    root,
    show,
    element('h2', { text: `The shipyard at ${portName(world, port)}` }),
    element('div', { className: 'market-top' }, date, silver, hull),
    element('div', { className: 'repair' }, points.group, all, repair, why),
    quote,
    message,
    ships,
  );
  refresh();
  (repair.disabled ? screen.back : repair).focus();
  return screen.clear;
};
