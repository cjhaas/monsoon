// What the screens reached from the port have in common: Back to port, and Escape for it.

import type { Show } from '../app.ts';
import { button, mount } from '../dom.ts';

export function inPort(root: HTMLElement, show: Show, ...content: Node[]) {
  const back = button('Back to port', () => show('port'), 'quiet small');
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
