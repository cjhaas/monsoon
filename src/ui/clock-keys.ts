// Who Space belongs to on the sailing view and the planning chart, where it starts and stops the
// clock, and how a mouse click is kept from taking it over.

import { covered } from './dom.ts';

/** What Space presses or types into when it has the focus. */
const CONTROLS = 'button, a, input, select, textarea, summary';

/**
 * Whether the screen's own handling of Space must stand aside for the browser's: a cover lies
 * over the screen, or a control has the focus.
 */
export function spaceIsTheControls(event: KeyboardEvent): boolean {
  return covered() || (event.target instanceof Element && event.target.closest(CONTROLS) !== null);
}

/**
 * A button clicked with the mouse does not keep the focus, so that Space goes on starting and
 * stopping the clock. A button reached by the keys keeps it, and Space presses it.
 */
export function leaveFocusOnClick(screen: HTMLElement): void {
  screen.addEventListener('mousedown', (event) => {
    if (!(event.target instanceof Element) || event.target.closest('button') === null) return;
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

/**
 * Where the focus goes as a course card opens: to its main button if the keys opened it, so that
 * Space presses it; after a mouse click to nothing, so that a Space meant for the clock sails
 * nowhere. Enter sails either way.
 */
export function focusCard(answer: HTMLButtonElement, byKeys: boolean): void {
  if (byKeys) answer.focus();
  else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
