import type { Screen } from '../app.ts';
import { button, element, mount } from '../dom.ts';
import { loadView } from '../save-views.ts';
import { backWords } from './in-port.ts';

export const loadScreen: Screen = (root, app, show) => {
  // Reached from the title, or from the port of the game in hand.
  const leave = () => show(app.state === null ? 'title' : 'port');
  const view = loadView(app, root, show);
  const back = button(app.state === null ? 'Back' : backWords(app), leave, 'quiet small');
  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    leave();
  }, { signal: listening.signal });
  const clear = mount(root, element('h2', { text: 'Load' }), view.element, back);
  back.focus();
  void view.ready.then((first) => {
    if (document.activeElement === back) first?.focus();
  });
  return () => {
    listening.abort();
    clear();
  };
};
