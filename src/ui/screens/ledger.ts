// The ledger as reached from the port. The view itself is in ledger-view.ts.

import type { Screen } from '../app.ts';
import { mount } from '../dom.ts';
import { ledgerView } from '../ledger-view.ts';
import { backWords } from './in-port.ts';

export const ledgerScreen: Screen = (root, app, show) => {
  const view = ledgerView(app, backWords(app), () => show('port'));
  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!view.stepBack()) show('port');
  }, { signal: listening.signal });
  const clear = mount(root, view.element);
  view.arrived();
  return () => {
    listening.abort();
    clear();
  };
};
