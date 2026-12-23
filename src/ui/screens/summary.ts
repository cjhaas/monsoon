// The life of a retired captain. Nothing here changes the game, and the only way on is out.

import { lifeSummary } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { lifeView } from '../career-view.ts';
import { RETIRED_WORDS } from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import { openHelp } from '../help.ts';

export const summaryScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const view = lifeView(world, lifeSummary(world, state), element('h2', { text: 'The life of a captain' }));
  view.querySelector('h2')!.after(element('p', { id: 'retired', text: RETIRED_WORDS }));

  const title = button('Back to the title screen', () => show('title'), 'small');
  const foot = element('div', { className: 'row foot' }, title,
    button('Help (F1)', () => openHelp(root, app), 'quiet small'));
  const problem = element('p', { id: 'save-problem', className: 'warning' });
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
