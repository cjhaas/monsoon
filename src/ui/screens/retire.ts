// The question of retiring, with the life as it would be told today.

import { retirementForecast } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { lifeView } from '../career-view.ts';
import { HELP_BUTTON } from '../audience-words.ts';
import { IF_TODAY, NOT_YET, RETIRE_FOR_GOOD, RETIRE_HEADING, retireWords } from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import { keyed } from '../button-keys.ts';
import { openHelp } from '../help.ts';

export const retireScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const forecast = retirementForecast(world, state);
  const message = element('p', { id: 'message', className: 'notice-line' });
  message.setAttribute('role', 'status');

  const retire = button(RETIRE_FOR_GOOD, () => {
    const result = app.act({ type: 'retire' });
    if (result.ok) show('summary');
    else message.textContent = result.reason;
  }, 'look-main');
  const notYet = button(NOT_YET, () => show('port'), 'look-quiet');

  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    show('port');
  }, { signal: listening.signal });
  const clear = mount(
    root,
    element('h2', { text: RETIRE_HEADING }),
    element('div', { id: 'consequences', className: 'card' }, ...retireWords(forecast).map((text) => element('p', { text }))),
    lifeView(world, forecast.summary, element('h3', { text: IF_TODAY })),
    message,
    element('div', { className: 'row foot' }, retire, notYet, keyed(button(HELP_BUTTON, () => openHelp(root, app), 'look-quiet'), 'help')),
  );
  notYet.focus();
  return () => {
    listening.abort();
    clear();
  };
};
