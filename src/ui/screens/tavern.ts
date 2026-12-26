// The tavern: hands to be hired or let go, talk of the wind, and one rumor of a price.

import {
  crewCost, dailyCost, dayNumber, dismissRefusal, hireRefusal, isClosed, lastTurn, shipType, tavernRumour, windForecast, type Command,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, counter, element } from '../dom.ts';
import { emblem, lineIcon } from '../emblems.ts';
import { bar, quotation, reasonLine, resultLine, sidePanel, tile } from '../parts.ts';
import {
  aboardWords, crewBoundsWords, dismissedWords, hiredWords, noRumourWords, rumourWords, tavernOwedWords,
  tavernWindFacts,
} from '../port-words.ts';
import { portName, silverWords } from '../words.ts';
import { inPort } from './in-port.ts';

export const tavernScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  if (state.place.kind !== 'port') throw new Error('The tavern needs a ship in port.');
  const today = dayNumber(state, world);

  const panel = sidePanel({
    emblem: emblem('tavern', 220),
    port: portName(world, state.place.port),
    screen: 'The tavern',
    silver: state.silver.toLocaleString('en-GB'),
  });

  const aboard = element('span', { className: 'tavern-count' });
  const bounds = element('span', { className: 'tavern-need' });
  const crew = element('div', { className: 'tavern-aboard', id: 'crew' }, aboard, bounds);
  const crewBar = element('div');
  const owed = element('p', { id: 'owed', className: 'notice-line' });
  const message = resultLine('');
  message.id = 'message';
  const costs = element('div', { className: 'tavern-tiles', id: 'costs' });

  /** A command, and what to say once it is done. */
  const send = (command: Command, done: string) => {
    const result = app.act(command);
    message.textContent = result.ok ? done : result.reason;
    refresh();
  };
  const hire = button('Hire', () => {
    const hands = count.value();
    send({ type: 'hireCrew', count: hands }, hiredWords(hands, hands * world.upkeep.hireCostPerCrew));
  }, 'look-main');
  const dismiss = button('Dismiss', () => {
    send({ type: 'dismissCrew', count: count.value() }, dismissedWords(count.value()));
  }, 'look-quiet');
  const whyHire = reasonLine('');
  const whyDismiss = reasonLine('');
  whyHire.id = 'why-hire';
  whyDismiss.id = 'why-dismiss';
  hire.setAttribute('aria-describedby', whyHire.id);
  dismiss.setAttribute('aria-describedby', whyDismiss.id);
  // What the last command did is no longer said once a count is chosen that a button refuses.
  const count = counter('Number of hands', () => {
    refresh();
    if (hire.disabled || dismiss.disabled) message.textContent = '';
  });
  count.group.classList.add('large-count');

  function refresh(): void {
    const type = shipType(world, state.ship);
    const { crew: hands } = state.ship;
    const asked = count.value();
    const short = hands < type.crewNeeded;
    panel.querySelector('#silver')!.textContent = state.silver.toLocaleString('en-GB');
    aboard.textContent = `${short ? '⚠ ' : ''}${aboardWords(hands)}`;
    aboard.classList.toggle('warns', short);
    bounds.textContent = crewBoundsWords(type.crewNeeded, type.crewMaximum);
    crewBar.replaceChildren(bar({
      name: 'Crew',
      whole: type.crewMaximum,
      parts: [{ name: 'aboard', value: hands, fill: 'lapis' }],
      mark: { value: type.crewNeeded, label: `needs ${type.crewNeeded}` },
      ends: { start: '0', end: `holds ${type.crewMaximum}` },
    }));
    const wages = (label: string, where: 'sea' | 'port') =>
      tile({ label, figure: `${silverWords(crewCost(world, hands, where))} a day`, note: 'for the whole crew' });
    costs.replaceChildren(
      tile({ label: 'To hire', figure: silverWords(world.upkeep.hireCostPerCrew), note: 'for each hand' }),
      wages('Wages at sea', 'sea'),
      wages('Wages in port', 'port'),
    );
    owed.textContent = state.owed > 0 ? `⚠ ${tavernOwedWords(state.owed, state.silver, state.ship.crew > world.upkeep.minimumCrew, dailyCost(world, state))}` : '';
    owed.hidden = state.owed === 0;

    const noHire = hireRefusal(world, state, asked);
    const noDismiss = dismissRefusal(world, state, asked);
    hire.textContent = `Hire ${asked}: ${silverWords(asked * world.upkeep.hireCostPerCrew)}`;
    dismiss.textContent = `Dismiss ${asked}, no charge`;
    hire.disabled = noHire !== null;
    dismiss.disabled = noDismiss !== null;
    whyHire.textContent = noHire ?? '';
    whyDismiss.textContent = noDismiss ?? '';
    whyHire.hidden = noHire === null;
    whyDismiss.hidden = noDismiss === null;
  }

  const rumour = tavernRumour(world, state);
  const said = rumour
    ? quotation(rumourWords(world.goods.find((good) => good.id === rumour.good)!.name, portName(world, rumour.port), rumour.sell))
    : element('p', { className: 'result-line', text: noRumourWords });
  said.id = 'rumour';

  const closed = world.wind.closedZones.map((zone) => zone.id).filter((id) => isClosed(world, state.seed, id, today));
  const winds = tavernWindFacts(windForecast(world, state), lastTurn(world, state), closed, today, world.config.longWaitWeeks)
    .map(({ id, kind, label, figure, note }) => {
      const made = tile(note === '' ? { label, figure } : { label, figure, note });
      made.classList.add('wind-tile');
      made.id = `wind-${id}`;
      made.prepend(lineIcon(kind));
      return made;
    });

  const part = (heading: string, ...children: Node[]) =>
    element('section', { className: 'tavern-part' }, element('h3', { className: 'caps-label', text: heading }), ...children);
  const talk = part('Talk of the wind', element('div', { className: 'tavern-tiles' }, ...winds));
  talk.id = 'wind-talk';

  const content = element(
    'div',
    { className: 'side-content tavern' },
    part(
      'Your crew',
      crew,
      crewBar,
      element('div', { className: 'tavern-hands' },
        element('div', { className: 'tavern-number' }, count.group, element('span', { className: 'tavern-need', text: 'hands' })),
        hire, dismiss, whyHire, whyDismiss),
      owed,
      message,
      costs,
    ),
    talk,
    part('A rumor', said),
  );
  const screen = inPort(root, show, panel, content);
  screen.back.className = 'look-quiet tavern-back';
  content.append(screen.back);
  refresh();
  (hire.disabled ? screen.back : hire).focus();
  return screen.clear;
};
