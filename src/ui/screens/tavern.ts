// The tavern: hands to be hired or let go, talk of the wind, and one rumour of a price.

import {
  crewCost, dayNumber, dismissRefusal, hireRefusal, isClosed, lastTurn, shipType, tavernRumour, windForecast, type Command,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, counter, element } from '../dom.ts';
import { rumourWords, tavernWindTalk } from '../port-words.ts';
import { portName, silverWords } from '../words.ts';
import { inPort } from './in-port.ts';

export const tavernScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  if (state.place.kind !== 'port') throw new Error('The tavern needs a ship in port.');
  const today = dayNumber(state, world);

  const silver = element('p', { id: 'silver' });
  const crew = element('p', { id: 'crew' });
  const costs = element('p', { id: 'costs' });
  const owed = element('p', { id: 'owed', className: 'warning' });
  const message = element('p', { id: 'message', className: 'warning' });
  message.setAttribute('role', 'status');

  const send = (command: Command) => {
    const result = app.act(command);
    message.textContent = result.ok ? '' : result.reason;
    refresh();
  };
  const hire = button('Hire', () => send({ type: 'hireCrew', count: count.value() }), 'small');
  const dismiss = button('Dismiss', () => send({ type: 'dismissCrew', count: count.value() }), 'small');
  const whyHire = element('span', { className: 'why', id: 'why-hire' });
  const whyDismiss = element('span', { className: 'why', id: 'why-dismiss' });
  hire.setAttribute('aria-describedby', whyHire.id);
  dismiss.setAttribute('aria-describedby', whyDismiss.id);
  const count = counter('Number of hands', () => refresh());

  function refresh(): void {
    const type = shipType(world, state.ship);
    const hands = count.value();
    silver.textContent = silverWords(state.silver);
    crew.textContent = `${state.ship.crew} aboard; the ship needs ${type.crewNeeded} and holds ${type.crewMaximum} at most`;
    costs.textContent = `A hand costs ${silverWords(world.upkeep.hireCostPerCrew)} to hire. The crew costs ${silverWords(crewCost(world, state.ship.crew, 'sea'))} a day at sea and ${silverWords(crewCost(world, state.ship.crew, 'port'))} in port.`;
    owed.textContent = state.owed > 0 ? `⚠ Wages of ${silverWords(state.owed)} are owed. Hands will leave while this stands.` : '';
    const noHire = hireRefusal(world, state, hands);
    const noDismiss = dismissRefusal(world, state, hands);
    hire.textContent = `Hire ${hands}: ${silverWords(hands * world.upkeep.hireCostPerCrew)}`;
    dismiss.textContent = `Dismiss ${hands}, no charge`;
    hire.disabled = noHire !== null;
    dismiss.disabled = noDismiss !== null;
    whyHire.textContent = noHire ?? '';
    whyDismiss.textContent = noDismiss ?? '';
  }

  const rumour = tavernRumour(world, state);
  const said = rumour
    ? rumourWords(world.goods.find((good) => good.id === rumour.good)!.name, portName(world, rumour.port), rumour.sell)
    : 'There is nothing worth repeating today.';

  const closed = world.wind.closedZones.map((zone) => zone.id).filter((id) => isClosed(world, state.seed, id, today));

  const screen = inPort(
    root,
    show,
    element('h2', { text: `The tavern at ${portName(world, state.place.port)}` }),
    element('section', { className: 'card' },
      element('h3', { text: 'Crew' }), silver, crew, costs, owed,
      count.group,
      element('div', { className: 'offer' }, hire, whyHire),
      element('div', { className: 'offer' }, dismiss, whyDismiss),
      message),
    element('section', { className: 'card', id: 'wind-talk' },
      element('h3', { text: 'Talk of the wind' }),
      ...tavernWindTalk(windForecast(world, state), lastTurn(world, state), closed, today, world.config.longWaitWeeks)
        .map((text) => element('p', { text }))),
    element('section', { className: 'card' }, element('h3', { text: 'A rumour' }), element('p', { id: 'rumour', text: said })),
  );
  refresh();
  (hire.disabled ? screen.back : hire).focus();
  return screen.clear;
};
