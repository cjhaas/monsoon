// The port: its picture, what can be done here, and what a captain would want to know.

import {
  anchorageOf, captainAge, careerOver, closedZonesAt, dailyCost, dayNumber, foodDays, hullWorn, lastCareerYear, patronAt, shipType,
  sleepRefusal, waterDays, windForecast,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { lastYearWords, overInPortWords } from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import type { EmblemName } from '../emblems.ts';
import { GAME_KEYS, openHelp } from '../help.ts';
import { noticeLine, placeCard, reasonLine, tile } from '../parts.ts';
import {
  closedCoastWords, crewBoundsWords, dayCostWords, outlookWords, owedNoticeWords, shortCrewWords,
} from '../port-words.ts';
import { dayWords, eventWords, wornHullWords } from '../sailing-words.ts';
import { dateWords, portName, silverWords, namesOf } from '../words.ts';

const PICTURES = import.meta.glob<string>('../assets/ports/*.webp', { eager: true, query: '?url', import: 'default' });

export const portScreen: Screen = (root, app, show) => {
  const { world, state } = app;
  if (state === null || state.place.kind !== 'port') throw new Error('The port screen needs a ship in port.');
  const port = state.place.port;
  const name = portName(world, port);

  const picture = element('img', { className: 'port-picture' });
  picture.src = PICTURES[`../assets/ports/${world.ports.find((entry) => entry.id === port)!.picture}`] ?? '';
  picture.alt = `A view of ${name}`;

  const top = element(
    'header',
    { className: 'port-top' },
    button('Wind calendar', () => show('calendar'), 'look-top'),
    button('Ledger', () => show('ledger'), 'look-top'),
    element('span', { className: 'port-top-rule' }),
    button('Save', () => show('save'), 'look-top'),
    button('Load', () => show('load'), 'look-top'),
    button('Title', () => show('title'), 'look-top'),
    button('Help (F1)', () => openHelp(root, app), 'look-top'),
  );

  const date = element('span', { id: 'date' });
  const days = element('span', { id: 'days-in-port' });
  const nameplate = element(
    'div',
    { className: 'port-nameplate' },
    element(
      'div',
      { className: 'nameplate-frame' },
      element(
        'div',
        { className: 'nameplate-inner' },
        element('p', { className: 'nameplate-when' }, date, document.createTextNode(' \u00b7 '), days),
        element('h2', { text: name }),
      ),
    ),
  );
  const view = element('div', { className: 'port-view' }, picture, top, nameplate);
  const notices = element('div', { className: 'port-notices' });
  // What a day costs and what the wind does next are on the cards that spend days.
  const cost = element('span', { className: 'place-note', id: 'day-cost' });
  const outlook = element('span', { className: 'place-note', id: 'outlook' });

  // After the last year only what would not be refused is shown.
  const over = careerOver(world, state);
  const card = (label: string, emblem: EmblemName, onClick: () => void, more: { solid?: boolean; small?: boolean } = {}) =>
    placeCard({ name: label, emblem, ...more }, onClick);

  const market = over ? null : card('Market', 'market', () => show('market'));
  const audience = over || patronAt(world, port) === undefined ? null : card('Audience (A)', 'audience', () => show('audience'));
  const tavern = over ? null : card('Tavern', 'tavern', () => show('tavern'));
  const shipyard = over ? null : card('Shipyard', 'shipyard', () => show('shipyard'));
  // Shown when there is something to list.
  const listed = state.favours.length > 0 || Object.values(state.patrons).some((entry) => entry.debt > 0);
  const favours = listed ? card('Favors (F)', 'favours', () => show('favours')) : null;

  const why = reasonLine('');
  why.id = 'why-sleep';
  const sleep = over ? null : card('Sleep one day', 'sleep', () => {
    app.act({ type: 'sleep' });
    // Once the last year has gone by, the menu is another.
    if (careerOver(world, state)) show('port');
    else refresh();
  }, { small: true });
  const wait = over ? null : card('Wait for the wind', 'wait', () => show('wait'), { small: true });
  const sail = over ? null : card('Set sail', 'sail', () => show('chart'), { solid: true });
  // The card is named for what it does; its figures describe it.
  for (const [made, label, note] of [[sleep, 'Sleep one day', cost], [wait, 'Wait for the wind', outlook]] as const) {
    if (made === null) continue;
    made.setAttribute('aria-label', label);
    made.setAttribute('aria-describedby', note.id);
    made.append(note);
  }
  sleep?.append(why);

  const retire = button('Retire (R)', () => show('retire'), over ? 'look-main' : 'look-quiet');
  retire.classList.add('retire');

  const group = (label: string, cards: readonly (HTMLButtonElement | null)[]) => {
    const present = cards.filter((each) => each !== null);
    if (present.length === 0) return [];
    const made = element(
      'section',
      { className: 'port-group' },
      element('h3', { className: 'caps-label', text: label }),
      element('div', { className: 'port-cards' }, ...present),
    );
    made.dataset['cards'] = String(present.length);
    return [made];
  };
  const groups = element(
    'div',
    { className: 'port-groups' },
    ...group('In town', [market, audience, tavern, shipyard, favours]),
    ...group('Pass the time', [sleep, wait]),
    ...group('Leave', [sail]),
  );
  if (over) groups.classList.add('over');
  // Five in town leave each card less room.
  if (groups.querySelectorAll('button').length > 7) groups.classList.add('many');

  const tiles = element('div', { className: 'port-tiles' });
  const passing = element('p', { className: 'port-passing' });
  const menu = element(
    'nav',
    { className: 'port-menu' },
    groups,
    ...(over ? [passing] : []),
    element('div', { className: 'port-foot' }, tiles, retire),
  );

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

  function refresh(): void {
    const day = dayNumber(state!, world);
    date.textContent = dateWords(world, day);
    days.textContent = `Day ${day - (state!.ledger[port]?.arrived ?? day) + 1} in port`;

    const [next] = windForecast(world, state!);
    const dayCost = dailyCost(world, state!);
    cost.textContent = dayCostWords(dayCost);
    outlook.textContent = next ? outlookWords(next, day) : '';
    // With no cards to carry them, the two are said on a line of their own.
    passing.replaceChildren(
      ...(next ? [element('span', { id: 'outlook', text: outlookWords(next, day) })] : []),
      element('span', { id: 'day-cost', text: `A day here costs ${silverWords(dayCost)}` }),
    );
    if (sleep !== null) {
      const refusal = sleepRefusal(state!);
      sleep.disabled = refusal !== null;
      why.textContent = refusal ?? '';
      why.hidden = refusal === null;
      sleep.setAttribute('aria-describedby', refusal === null ? cost.id : `${cost.id} ${why.id}`);
    }

    const type = shipType(world, state!.ship);
    const short = state!.ship.crew < type.crewNeeded;
    const fact = (label: string, id: string, figure: string) => tile({ label, id, figure });
    const crewTile = tile({
      label: 'Crew', id: 'crew', figure: String(state!.ship.crew),
      note: crewBoundsWords(type.crewNeeded, type.crewMaximum), warning: short,
    });
    tiles.replaceChildren(
      fact('Silver in hand', 'silver', state!.silver.toLocaleString('en-GB')),
      fact('Your age', 'age', String(captainAge(world, state!))),
      fact('Food', 'food', dayWords(foodDays(world, state!))),
      fact('Water', 'water', dayWords(waterDays(world, state!))),
      crewTile,
      tile({
        label: 'Hull', id: 'hull', figure: `${Math.round((100 * state!.ship.hull) / type.sturdiness)}%`,
        warning: hullWorn(world, state!.ship),
      }),
    );

    const lines: HTMLElement[] = [];
    const notice = (id: string, made: HTMLElement) => {
      made.id = id;
      lines.push(made);
    };
    if (careerOver(world, state!)) {
      notice('career-over', element('p', { className: 'notice-line', text: overInPortWords(world.career.careerLastYear) }));
    } else if (lastCareerYear(world, state!)) {
      notice('last-year', element('p', { className: 'notice-line', text: lastYearWords }));
    }
    if (closedZonesAt(world, state!.seed, anchorageOf(world, port), day).length > 0) {
      notice('closed-notice', noticeLine(closedCoastWords));
    }
    if (state!.owed > 0) notice('owed', noticeLine(owedNoticeWords(state!.owed, state!.silver, !careerOver(world, state!), dailyCost(world, state!))));
    if (short) notice('short-crew', noticeLine(shortCrewWords(state!.ship.crew, type.crewNeeded)));
    if (!careerOver(world, state!) && hullWorn(world, state!.ship)) notice('worn-hull', noticeLine(wornHullWords));
    if (app.saveProblem !== null) {
      notice('save-problem', noticeLine(app.saveProblem));
      // A long reason is cut after two lines: the whole of it is in the title.
      lines.at(-1)!.title = app.saveProblem;
    }
    notices.replaceChildren(...lines);
    notices.hidden = lines.length === 0;

    view.querySelector('#lately')?.remove();
    if (app.log.length > 0) {
      view.append(element(
        'section',
        { id: 'lately' },
        element('h3', { text: 'Lately' }),
        element('ul', { className: 'events' }, ...app.log.toReversed().map((entry) => {
          const words = eventWords(entry.event, entry.days, namesOf(world));
          return element('li', { className: words.loss ? 'loss' : '', text: `${dateWords(world, entry.day)}: ${words.text}` });
        })),
      ));
    }
  }

  const clear = mount(root, view, notices, menu);
  refresh();
  const stopListening = app.onSaveProblem(refresh);
  (market ?? retire).focus();
  return () => {
    listening.abort();
    stopListening();
    clear();
  };
};
