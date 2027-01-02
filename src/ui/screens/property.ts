// What the ruler of this port has to sell the captain, and the title held from this house.
// What can be bought and why not is the game's own, and it is changed only through app.act.

import {
  calendarYear, dayNumber, patronAt, propertyChoices, type PropertyChoice,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { HELP_BUTTON, unbrokenNames } from '../audience-words.ts';
import {
  BACK_TO_AUDIENCE, BUY_IT, buyButtonWords, buyLabelWords, buyQuestionWords, CANCEL, heldWords, placeWords, PRICE_LABEL,
  PROPERTY_SCREEN, rowHeading, titleHeldWords, YIELD_LABEL, YIELD_NOTE,
} from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import { keyed } from '../button-keys.ts';
import { openHelp } from '../help.ts';
import { sidePanel, tile } from '../parts.ts';
import { eventWords } from '../sailing-words.ts';
import { patronSeal } from '../seals.ts';
import { dateWords, namesOf, portName, silverWords } from '../words.ts';

export const propertyScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const port = state.place.kind === 'port' ? state.place.port : null;
  const patron = port === null ? undefined : patronAt(world, port);
  if (port === null || patron === undefined) throw new Error('Property is bought in a port with a ruler.');

  const panel = sidePanel({
    emblem: patronSeal(patron.id, 150),
    port: portName(world, port),
    screen: PROPERTY_SCREEN,
    date: dateWords(world, dayNumber(state, world)),
    silver: state.silver.toLocaleString('en-GB'),
    below: state.patrons[patron.id]!.title
      ? [element('p', { id: 'title-held', text: titleHeldWords(patron.title.name) })] : [],
  });
  const rows = element('div', { id: 'property' });
  const result = element('p', { id: 'result', className: 'result-line' });
  result.setAttribute('role', 'status');
  const message = element('p', { id: 'message', className: 'notice-line' });
  message.setAttribute('role', 'status');
  const back = button(BACK_TO_AUDIENCE, () => show('audience'), 'look-quiet');

  // While a purchase is being asked about, Escape answers that and no more.
  let cancelQuestion: (() => void) | null = null;

  function row(choice: PropertyChoice): HTMLElement {
    const { tier, row: offered, held, reasons } = choice;
    const action = element('div', { className: 'property-action' });
    if (held !== null) {
      action.append(element('p', { className: 'held-since', text: heldWords(calendarYear(world, held.day)) }));
    } else {
      const buy = button(buyButtonWords(offered), () => ask(), 'look-main');
      buy.id = `buy-${tier}`;
      buy.setAttribute('aria-label', buyLabelWords(offered));
      const why = reasons.map((text, i) => element('p', { className: 'why why-line', id: `why-${tier}-${i}`, text: unbrokenNames(world, text) }));
      buy.disabled = reasons.length > 0;
      if (why.length > 0) buy.setAttribute('aria-describedby', why.map((each) => each.id).join(' '));
      const offer = () => action.replaceChildren(buy, ...why);
      const cancel = () => {
        cancelQuestion = null;
        offer();
        buy.focus();
      };
      const ask = () => {
        cancelQuestion?.();
        const yes = button(BUY_IT, () => send(choice), 'look-main');
        const no = button(CANCEL, cancel, 'look-quiet');
        action.replaceChildren(
          element('p', { className: 'question warning', text: unbrokenNames(world, buyQuestionWords(offered)) }),
          element('div', { className: 'row' }, yes, no));
        cancelQuestion = cancel;
        no.focus();
      };
      offer();
    }
    return element('section', { className: 'card property-row', id: `property-${tier}` },
      element('div', { className: 'property-what' },
        element('h3', { text: rowHeading(offered) }),
        element('div', { className: 'property-tiles' },
          tile({ label: PRICE_LABEL, figure: silverWords(offered.price) }),
          tile({ label: YIELD_LABEL, figure: silverWords(offered.yield), note: YIELD_NOTE })),
        element('p', { className: 'property-place', text: placeWords(offered) })),
      action);
  }

  function send({ tier }: PropertyChoice): void {
    cancelQuestion = null;
    const done = app.act({ type: 'buyProperty', patron: patron!.id, tier });
    message.textContent = done.ok ? '' : unbrokenNames(world, `\u26a0 ${done.reason}`);
    result.textContent = done.ok
      ? unbrokenNames(world, done.events.map((event) => eventWords(event, 1, namesOf(world)).text).join(' ')) : '';
    refresh();
    back.focus();
  }

  function refresh(): void {
    panel.querySelector('#date')!.textContent = dateWords(world, dayNumber(state, world));
    panel.querySelector('#silver')!.textContent = state.silver.toLocaleString('en-GB');
    rows.replaceChildren(...propertyChoices(world, state, patron!.id).map(row));
    result.hidden = result.textContent === '';
    message.hidden = message.textContent === '';
  }

  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (cancelQuestion !== null) cancelQuestion();
    else show('audience');
  }, { signal: listening.signal });
  const clear = mount(
    root,
    panel,
    element('div', { className: 'side-content property-side' },
      rows,
      result,
      message,
      element('div', { className: 'row foot' }, back, keyed(button(HELP_BUTTON, () => openHelp(root, app), 'look-quiet'), 'help'))),
  );
  refresh();
  // Not on a button that does something: a key struck twice must not buy.
  back.focus();
  return () => {
    listening.abort();
    clear();
  };
};
