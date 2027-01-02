// What the screens reached from the port have in common: Back to port, and Escape for it.

import { settlementHere } from '../../sim/index.ts';
import type { App, Show } from '../app.ts';
import { button, mount } from '../dom.ts';
import { backToWords } from '../settlement-words.ts';

/** The way back is to the port, or by its name to the settlement. */
export function backWords(app: App): string {
  const here = app.state === null ? undefined : settlementHere(app.world, app.state);
  return here === undefined ? 'Back to port' : backToWords(here.name);
}

export function inPort(root: HTMLElement, app: App, show: Show, ...content: Node[]) {
  const back = button(backWords(app), () => show('port'), 'quiet small');
  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    show('port');
  }, { signal: listening.signal });
  const clear = mount(root, ...content, back);
  return {
    back,
    clear: () => {
      listening.abort();
      clear();
    },
  };
}
