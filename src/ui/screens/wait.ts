// Waiting in port for the wind to change.

import { dailyCost, dayNumber, windForecast, type ForecastEntry } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, element } from '../dom.ts';
import { emblem } from '../emblems.ts';
import { noticeLine, sidePanel, tile } from '../parts.ts';
import { isFarOff, outlookWords, rangeWords, stayWords, waitCost, waitQuestion } from '../port-words.ts';
import { addEvent, dayWords, eventWords, type LogEntry } from '../sailing-words.ts';
import { dateWords, portName, silverWords, namesOf } from '../words.ts';
import { inPort } from './in-port.ts';

export const waitScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  if (state.place.kind !== 'port') throw new Error('Waiting needs a ship in port.');

  const body = element('div', { className: 'wait' });
  const content = element('div', { className: 'side-content' }, body);
  const panel = sidePanel({
    emblem: emblem('wait', 220),
    port: portName(world, state.place.port),
    screen: 'Waiting',
    date: dateWords(world, dayNumber(state, world)),
    silver: state.silver.toLocaleString('en-GB'),
  });
  const screen = inPort(root, app, show, panel, content);
  screen.back.className = 'look-quiet wait-back';
  content.append(screen.back);

  const costOf = (entry: ForecastEntry) => waitCost(dailyCost(world, state!), dayNumber(state!, world), entry);
  const costFigure = (entry: ForecastEntry) => {
    const { least, most } = costOf(entry);
    return `${rangeWords(least, most)} silver`;
  };
  const farOff = (entry: ForecastEntry) => isFarOff(entry, dayNumber(state!, world), world.config.longWaitWeeks);

  function list(): void {
    const today = dayNumber(state!, world);
    const row = (entry: ForecastEntry) => {
      const cost = tile({ label: 'Waiting would cost about', figure: costFigure(entry) });
      cost.classList.add('cost');
      const when = tile({
        label: 'Expected',
        figure: outlookWords({ ...entry, name: '' }, today).trim(),
        note: `${dateWords(world, entry.earliest)} to ${dateWords(world, entry.latest)}`,
      });
      when.classList.add('when');
      // The warning lies above the name, so that a warned card is no taller than another.
      const choose = element('div', { className: 'wait-choose' },
        ...(costOf(entry).most > state!.silver ? [noticeLine('That may be more than you have')] : []),
        button(entry.name, () => ask(entry), 'look-ordinary'));
      return element('div', { className: 'card', id: `wait-${entry.id.replace(':', '-')}` },
        element('div', { className: 'wait-row' }, choose, when, cost));
    };
    const forecast = windForecast(world, state!);
    const far = forecast.filter(farOff);
    body.replaceChildren(
      element('p', { className: 'wait-ask', text: 'What would you wait for?' }),
      ...forecast.filter((entry) => !farOff(entry)).map(row),
      ...(far.length > 0 ? [element('section', { id: 'far-off' }, element('h3', { className: 'caps-label', text: 'Far off' }), ...far.map(row))] : []),
    );
    body.querySelector('button')?.focus();
  }

  /** A step after the list: one card, with what it is about as its heading and its buttons at its foot. */
  function step(heading: HTMLElement, buttons: readonly HTMLButtonElement[], ...between: Node[]): void {
    heading.classList.add('wait-question');
    body.replaceChildren(element('div', { className: 'card wait-step' },
      heading, ...between, element('div', { className: 'row' }, ...buttons)));
  }
  const tiles = (...each: HTMLElement[]) => element('div', { className: 'wait-tiles' }, ...each);

  function ask(entry: ForecastEntry): void {
    const today = dayNumber(state!, world);
    const yes = button('Wait', () => wait(entry), 'look-main');
    step(
      element('p', { id: 'question', text: waitQuestion(entry) }),
      [yes, button('Not now', list, 'look-quiet')],
      tiles(
        tile({ label: 'You will stay', figure: stayWords(entry, today) }),
        tile({ label: 'Waiting would cost about', figure: costFigure(entry) }),
      ),
    );
    yes.focus();
  }

  function wait(entry: ForecastEntry): void {
    const [before, silver] = [dayNumber(state!, world), state!.silver];
    const result = app.act({ type: 'waitForWind', change: entry.id });
    if (!result.ok) {
      const no = button('Not now', list, 'look-quiet');
      const drop = state!.course === null && state!.heading === null ? null : button('Drop the course', () => {
        app.act({ type: 'clearCourse' });
        ask(entry);
      }, 'look-main');
      step(element('p', { id: 'message', className: 'notice-line', text: result.reason }), drop === null ? [no] : [drop, no]);
      (drop ?? no).focus();
      return;
    }
    const day = dayNumber(state!, world);
    panel.querySelector('#date')!.textContent = dateWords(world, day);
    panel.querySelector('#silver')!.textContent = state!.silver.toLocaleString('en-GB');
    // A merchant's advance comes in while waiting, and is not to be counted against the cost.
    const advanced = result.events.reduce((sum, event) => sum + (event.type === 'stakeGiven' ? event.silver : 0), 0);
    const figures = [
      tile({ label: 'You waited', id: 'waited', figure: dayWords(day - before) }),
      tile({ label: 'Spent', id: 'spent', figure: silverWords(silver + advanced - state!.silver) }),
      tile({ label: 'In hand', id: 'in-hand', figure: silverWords(state!.silver) }),
      ...(state!.owed > 0 ? [tile({ label: 'Owed', id: 'owed', figure: silverWords(state!.owed), warning: true })] : []),
    ];
    // What went on day after day is one line.
    const runs: LogEntry[] = [];
    for (const event of result.events) addEvent(runs, day, event, before);
    const happened = runs.map((run) => {
      const words = eventWords(run.event, run.days, namesOf(world));
      return element('li', { className: words.loss ? 'loss' : '', text: words.text });
    });
    const done = button('Done', () => show('port'), 'look-main');
    step(
      element('p', { id: 'happened', text: `${entry.name}: ${dateWords(world, day)}` }),
      [done],
      tiles(...figures),
      element('ul', { className: 'events' }, ...happened),
    );
    done.focus();
  }

  list();
  return screen.clear;
};
