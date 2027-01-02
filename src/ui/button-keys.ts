// The keys of buttons: each such button carries its key as a cap in its corner, and a key
// presses whichever button of that kind stands on the screen. A button that is dead, hidden
// or under a cover is not pressed.

import { covered, element } from './dom.ts';
import { GAME_KEYS, named } from './help.ts';

export type ButtonKey = 'market' | 'audience' | 'tavern' | 'shipyard' | 'favours' | 'sleep' | 'wait'
  | 'setSail' | 'calendar' | 'ledger' | 'follow' | 'retire' | 'save' | 'load' | 'help' | 'payPirates' | 'giveCargo' | 'goOn' | 'back';

/** Puts the cap on the button. The cap is not read out: the key is told as the button's shortcut. */
export function keyed(made: HTMLButtonElement, action: ButtonKey): HTMLButtonElement {
  const cap = named(GAME_KEYS[action]);
  made.dataset['key'] = action;
  made.setAttribute('aria-keyshortcuts', cap);
  const shown = element('span', { className: 'key-cap', text: cap });
  shown.setAttribute('aria-hidden', 'true');
  made.append(shown);
  return made;
}

/** A box that letters are typed into. */
const TYPED_IN = 'input, textarea, select';

export function listenForButtonKeys(root: HTMLElement): void {
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || covered()) return;
    // A function key types nothing, so it is heard from a box too.
    if (event.key.length === 1 && event.target instanceof Element && event.target.matches(TYPED_IN)) return;
    const found = [...root.querySelectorAll<HTMLButtonElement>('button[data-key]')].find((each) => {
      const action = each.dataset['key'] as ButtonKey;
      // Help is heard ahead of every screen and cover, in index.ts; Escape by each screen itself.
      return action !== 'help' && action !== 'back' && (GAME_KEYS[action] as readonly string[]).includes(event.key)
        && !each.disabled && each.checkVisibility({ visibilityProperty: true }) && each.closest('[inert]') === null;
    });
    if (found === undefined) return;
    event.preventDefault();
    found.click();
  });
}
