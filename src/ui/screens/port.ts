// The port: its picture, what can be done here, and what a captain would want to know.

import {
  anchorageOf, captainAge, careerOver, closedZonesAt, dailyCost, dayNumber, foodDays, lastCareerYear, patronAt, shipType,
  waterDays, windForecast,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { ageWords, lastYearWords, overInPortWords } from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import { GAME_KEYS, openHelp } from '../help.ts';
import { outlookWords } from '../port-words.ts';
import { dayWords, eventWords } from '../sailing-words.ts';
import { dateWords, owedWords, portName, silverWords, namesOf } from '../words.ts';

const PICTURES = import.meta.glob<string>('../assets/ports/*.webp', { eager: true, query: '?url', import: 'default' });

export const portScreen: Screen = (root, app, show) => {
  const { world, state } = app;
  if (state === null || state.place.kind !== 'port') throw new Error('The port screen needs a ship in port.');
  const port = state.place.port;
  const name = portName(world, port);

  const date = element('p', { id: 'date' });
  const age = element('p', { id: 'age' });
  const days = element('p', { id: 'days-in-port' });
  const silver = element('p', { id: 'silver' });
  const owed = element('p', { id: 'owed', className: 'loss' });
  const top = element(
    'header',
    { className: 'port-top' },
    element('h2', { text: name }),
    // The age lies under the date: beside it, the line would not hold them all.
    element('div', { className: 'port-when' }, date, age),
    days,
    element('div', { className: 'port-money' }, silver, owed),
    element('div', { className: 'row' },
      button('Save', () => show('save'), 'quiet small'),
      button('Load', () => show('load'), 'quiet small'),
      button('Wind calendar', () => show('calendar'), 'quiet small'),
      button('Ledger', () => show('ledger'), 'quiet small'),
      button('Title', () => show('title'), 'quiet small'),
      button('Help (F1)', () => openHelp(root, app), 'quiet small')),
  );

  const picture = element('img', { className: 'port-picture' });
  picture.src = PICTURES[`../assets/ports/${world.ports.find((entry) => entry.id === port)!.picture}`] ?? '';
  picture.alt = `A view of ${name}`;

  const message = element('p', { id: 'message', className: 'warning' });
  message.setAttribute('role', 'status');
  const sleep = () => {
    const result = app.act({ type: 'sleep' });
    message.textContent = result.ok ? '' : result.reason;
    // Once the last year has gone by, the menu is another.
    if (careerOver(world, state)) show('port');
    else refresh();
  };
  // After the last year only what would not be refused is shown.
  const over = careerOver(world, state);
  const open = (made: () => HTMLButtonElement) => (over ? [] : [made()]);
  const market = button('Market', () => show('market'));
  const audience = over || patronAt(world, port) === undefined ? null : button('Audience (A)', () => show('audience'));
  const retire = button('Retire (R)', () => show('retire'));
  retire.classList.add('retire');
  // Shown when there is something to list.
  const listed = state.favours.length > 0 || Object.values(state.patrons).some((entry) => entry.debt > 0);
  const favours = listed ? button('Favours (F)', () => show('favours')) : null;
  const menu = element(
    'nav',
    { className: 'port-menu' },
    ...open(() => market),
    ...(audience === null ? [] : [audience]),
    ...(favours === null ? [] : [favours]),
    ...open(() => button('Tavern', () => show('tavern'))),
    ...open(() => button('Shipyard', () => show('shipyard'))),
    ...open(() => button('Sleep one day', sleep)),
    ...open(() => button('Wait for the wind', () => show('wait'))),
    ...open(() => button('Set sail', () => show('chart'))),
    retire,
  );

  if (menu.childElementCount > 6) menu.classList.add('crowded');
  if (menu.childElementCount > 8) menu.classList.add('full');

  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const is = (keys: readonly string[]) => keys.includes(event.key);
    if (audience !== null && is(GAME_KEYS.audience)) show('audience');
    else if (favours !== null && is(GAME_KEYS.favours)) show('favours');
    else if (is(GAME_KEYS.retire)) show('retire');
    else return;
    event.preventDefault();
  }, { signal: listening.signal });

  const below = element('div', { className: 'port-below' });
  const lately = element('div', { className: 'port-lately' });

  function refresh(): void {
    const day = dayNumber(state!, world);
    date.textContent = dateWords(world, day);
    age.textContent = ageWords(captainAge(world, state!));
    days.textContent = `Day ${day - (state!.ledger[port]?.arrived ?? day) + 1} in port`;
    silver.textContent = silverWords(state!.silver);
    owed.textContent = owedWords(state!.owed);
    owed.hidden = state!.owed === 0;

    const summary = element('dl', { className: 'port-summary' });
    const fact = (term: string, id: string, value: string, warn = false) => {
      const text = element('dd', { id, text: warn ? `⚠ ${value}` : value, className: warn ? 'warning' : '' });
      summary.append(element('div', {}, element('dt', { text: term }), text));
    };
    const [next] = windForecast(world, state!);
    if (next) fact('Wind outlook', 'outlook', outlookWords(next, day));
    const type = shipType(world, state!.ship);
    fact('A day here costs', 'day-cost', silverWords(dailyCost(world, state!)));
    fact('Food', 'food', dayWords(foodDays(world, state!)));
    fact('Water', 'water', dayWords(waterDays(world, state!)));
    fact('Crew', 'crew', `${state!.ship.crew} of ${type.crewNeeded} needed`, state!.ship.crew < type.crewNeeded);
    fact('Hull', 'hull', `${Math.round((100 * state!.ship.hull) / type.sturdiness)}%`);

    const parts: HTMLElement[] = [];
    if (careerOver(world, state!)) {
      parts.push(element('p', { id: 'career-over', className: 'warning', text: overInPortWords(world.career.careerLastYear) }));
    } else if (lastCareerYear(world, state!)) {
      parts.push(element('p', { id: 'last-year', text: lastYearWords }));
    }
    parts.push(summary);
    if (closedZonesAt(world, state!.seed, anchorageOf(world, port), day).length > 0) {
      parts.push(element('p', { id: 'closed-notice', className: 'warning', text: '⚠ The coast is closed by the monsoon. No ship may leave.' }));
    }
    lately.replaceChildren();
    if (app.saveProblem !== null) {
      lately.append(element('p', { id: 'save-problem', className: 'warning', text: `⚠ ${app.saveProblem}` }));
    }
    if (app.log.length > 0) {
      lately.append(element(
        'section',
        { id: 'lately' },
        element('h3', { text: 'Lately' }),
        element('ul', { className: 'events' }, ...app.log.toReversed().map((entry) => {
          const words = eventWords(entry.event, entry.days, namesOf(world));
          return element('li', { className: words.loss ? 'loss' : '', text: `${dateWords(world, entry.day)}: ${words.text}` });
        })),
      ));
    }
    below.replaceChildren(...parts);
  }

  const clear = mount(
    root,
    top,
    element(
      'div',
      { className: 'port-body' },
      element('div', { className: 'port-left' }, element('figure', { className: 'port-frame' }, picture), message, below),
      element('div', { className: 'port-right' }, menu, lately),
    ),
  );
  refresh();
  const stopListening = app.onSaveProblem(refresh);
  (over ? retire : market).focus();
  return () => {
    listening.abort();
    stopListening();
    clear();
  };
};
