// Waiting in port for the wind to change.

import { dailyCost, dayNumber, windForecast, type ForecastEntry } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, element } from '../dom.ts';
import { isFarOff, outlookWords, rangeWords, waitCost, waitQuestion } from '../port-words.ts';
import { addEvent, dayWords, eventWords, type LogEntry } from '../sailing-words.ts';
import { dateWords, portName, silverWords, namesOf } from '../words.ts';
import { inPort } from './in-port.ts';

export const waitScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  if (state.place.kind !== 'port') throw new Error('Waiting needs a ship in port.');

  const body = element('div', { className: 'wait' });
  const screen = inPort(root, show, element('h2', { text: `Waiting at ${portName(world, state.place.port)}` }), body);

  const costWords = (entry: ForecastEntry) => {
    const { least, most } = waitCost(dailyCost(world, state!), dayNumber(state!, world), entry);
    return `Waiting would cost about ${rangeWords(least, most)} silver`;
  };
  const farOff = (entry: ForecastEntry) => isFarOff(entry, dayNumber(state!, world), world.config.longWaitWeeks);

  function list(): void {
    const today = dayNumber(state!, world);
    const row = (entry: ForecastEntry) => {
      const { most } = waitCost(dailyCost(world, state!), today, entry);
      const choose = button(entry.name, () => ask(entry), 'small');
      return element('div', { className: 'card', id: `wait-${entry.id.replace(':', '-')}` },
        choose,
        element('p', { text: `Expected ${outlookWords({ ...entry, name: '' }, today).trim()}: ${dateWords(world, entry.earliest)} to ${dateWords(world, entry.latest)}` }),
        element('p', { className: 'cost', text: costWords(entry) }),
        ...(most > state!.silver ? [element('p', { className: 'warning', text: '⚠ That may be more than you have' })] : []));
    };
    const forecast = windForecast(world, state!);
    const far = forecast.filter(farOff);
    body.replaceChildren(
      element('p', { text: `${silverWords(state!.silver)} in hand. What would you wait for?` }),
      ...forecast.filter((entry) => !farOff(entry)).map(row),
      ...(far.length > 0 ? [element('section', { id: 'far-off' }, element('h3', { text: 'Far off' }), ...far.map(row))] : []),
    );
    body.querySelector('button')?.focus();
  }

  function ask(entry: ForecastEntry): void {
    const yes = button('Wait', () => wait(entry));
    body.replaceChildren(
      element('p', { id: 'question', text: waitQuestion(entry, dayNumber(state!, world)) }),
      ...(farOff(entry) ? [element('p', { id: 'question-cost', text: `${costWords(entry)}.` })] : []),
      element('div', { className: 'row' }, yes, button('Not now', list, 'quiet')),
    );
    yes.focus();
  }

  function wait(entry: ForecastEntry): void {
    const [before, silver] = [dayNumber(state!, world), state!.silver];
    const result = app.act({ type: 'waitForWind', change: entry.id });
    if (!result.ok) {
      const parts: Node[] = [element('p', { id: 'message', className: 'warning', text: result.reason })];
      if (state!.course !== null) {
        parts.push(button('Drop the course', () => {
          app.act({ type: 'clearCourse' });
          ask(entry);
        }));
      }
      body.replaceChildren(...parts, button('Not now', list, 'quiet'));
      return;
    }
    const day = dayNumber(state!, world);
    // A merchant's advance comes in while waiting, and is not to be counted against the cost.
    const advanced = result.events.reduce((sum, event) => sum + (event.type === 'stakeGiven' ? event.silver : 0), 0);
    const lines = [
      element('p', { id: 'happened', text: `${entry.name}: ${dateWords(world, day)}` }),
      element('p', { id: 'waited', text: `You waited ${dayWords(day - before)}.` }),
      element('p', { id: 'spent', text: `Spent: ${silverWords(silver + advanced - state!.silver)}. In hand: ${silverWords(state!.silver)}.` }),
    ];
    if (state!.owed > 0) lines.push(element('p', { id: 'owed', className: 'warning', text: `⚠ ${silverWords(state!.owed)} is owed.` }));
    // What went on day after day is one line.
    const runs: LogEntry[] = [];
    for (const event of result.events) addEvent(runs, day, event, before);
    const happened = runs.map((run) => {
      const words = eventWords(run.event, run.days, namesOf(world));
      return element('li', { className: words.loss ? 'loss' : '', text: words.text });
    });
    const done = button('Done', () => show('port'));
    body.replaceChildren(...lines, element('ul', { className: 'events' }, ...happened), done);
    done.focus();
  }

  list();
  return screen.clear;
};
