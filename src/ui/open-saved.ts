// Going into a saved game, with a word first when it is not the latest the slot was given.

import { dayNumber } from '../sim/index.ts';
import { screenFor, type App, type Show } from './app.ts';
import { button, element, overlay } from './dom.ts';
import type { Loaded, PassedOver } from './saved.ts';
import { dateWords, slotTitle } from './words.ts';

export function openSaved(
  root: HTMLElement,
  app: App,
  show: Show,
  loaded: Loaded,
  passedOver: PassedOver | null = null,
): void {
  const { state, events, skipped, version } = loaded;
  const enter = () => {
    // An earlier version is not what Continue would find, until it has been saved again.
    // A retired career is only read: nothing of it is to be saved over another game.
    app.begin(state, version !== 'latest' && state.retired === null, events);
    // A career that only an ordinary slot holds would be lost to a later game.
    app.keepCareer();
    // A game saved at sea goes on from the chart, where its clock runs.
    show(screenFor(state));
  };
  if (passedOver === null && skipped.length === 0) {
    enter();
    return;
  }
  const acknowledge = () => {
    close();
    enter();
  };
  const ok = button('OK', acknowledge);
  const from = dateWords(app.world, dayNumber(state, app.world));
  const message = passedOver === null
    ? `⚠ The latest save in this slot was damaged and could not be read. An earlier save, from ${from}, was loaded instead.`
    : `⚠ The most recent save, in ${slotTitle(passedOver.slot)}, could not be read. An older game, from ${from}, was loaded instead.`;
  const reasons = [
    ...(passedOver === null ? [] : [`${slotTitle(passedOver.slot)}: ${passedOver.reason}`]),
    ...skipped.map((each) => {
      const which = each.version === 'latest' ? 'latest save' : `earlier save ${each.version}`;
      // Beside another slot's reason, it must be said which slot these belong to.
      return `${passedOver === null ? 'The' : 'The older game’s'} ${which}: ${each.reason}`;
    }),
  ];
  const details = element('details', {}, element('summary', { text: 'Details' }),
    element('ul', {}, ...reasons.map((text) => element('li', { text }))));
  const box = element('section', { className: 'card dialog' },
    element('p', { id: 'damaged', className: 'warning', text: message }),
    details, ok);
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-labelledby', 'damaged');
  const close = overlay(root, acknowledge, box);
  ok.focus();
}
