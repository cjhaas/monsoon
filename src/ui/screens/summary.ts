// The life of a retired captain. Nothing here changes the game, and the only way on is out.

import { lifeSummary } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { lifeView } from '../career-view.ts';
import { HELP_BUTTON } from '../audience-words.ts';
import { BACK_TO_TITLE, LIFE_HEADING, RETIRED_WORDS } from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import { keyed } from '../button-keys.ts';
import { openHelp } from '../help.ts';

export const summaryScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const view = lifeView(world, lifeSummary(world, state), element('h2', { text: LIFE_HEADING }));
  view.querySelector('h2')!.after(element('p', { id: 'retired', text: RETIRED_WORDS }));

  const title = button(BACK_TO_TITLE, () => show('title'), 'look-main');
  const foot = element('div', { className: 'row foot' }, title,
    keyed(button(HELP_BUTTON, () => openHelp(root, app), 'look-quiet'), 'help'));
  const problem = element('p', { id: 'save-problem', className: 'notice-line' });
  const refresh = () => {
    problem.textContent = app.saveProblem === null ? '' : `\u26a0 ${app.saveProblem}`;
    problem.hidden = app.saveProblem === null;
  };

  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    show('title');
  }, { signal: listening.signal });
  const clear = mount(root, view, problem, foot);
  refresh();
  const stopListening = app.onSaveProblem(refresh);
  title.focus();
  return () => {
    listening.abort();
    stopListening();
    clear();
  };
};
