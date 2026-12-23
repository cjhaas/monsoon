// What the ruler of this port has to sell the captain, and the title held from this house.
// What can be bought and why not is the game's own, and it is changed only through app.act.

import {
  calendarYear, dayNumber, patronAt, propertyChoices, type PropertyChoice,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import {
  buyQuestionWords, heldWords, placeWords, priceWords, rowHeading, titleHeldWords,
} from '../career-words.ts';
import { button, element, mount } from '../dom.ts';
import { openHelp } from '../help.ts';
import { eventWords } from '../sailing-words.ts';
import { dateWords, namesOf, portName, silverWords } from '../words.ts';

export const propertyScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const port = state.place.kind === 'port' ? state.place.port : null;
  const patron = port === null ? undefined : patronAt(world, port);
  if (port === null || patron === undefined) throw new Error('Property is bought in a port with a ruler.');

  const money = element('div', { className: 'market-top' });
  const rows = element('div', { id: 'property' });
  const result = element('p', { id: 'result' });
  result.setAttribute('role', 'status');
  const message = element('p', { id: 'message', className: 'warning' });
  message.setAttribute('role', 'status');
  const back = button('Back to the audience', () => show('audience'), 'quiet small');

  // While a purchase is being asked about, Escape answers that and no more.
  let cancelQuestion: (() => void) | null = null;

  function row(choice: PropertyChoice): HTMLElement {
    const { tier, row: offered, held, reasons } = choice;
    const action = element('div', { className: 'property-action' });
    if (held !== null) {
      action.append(element('p', { className: 'held-since', text: heldWords(calendarYear(world, held.day)) }));
    } else if (reasons.length > 0) {
      action.append(...reasons.map((text) => element('p', { className: 'why', text })));
    } else {
      const buy = button('Buy', () => ask(), 'small');
      buy.id = `buy-${tier}`;
      buy.setAttribute('aria-label', `Buy ${offered.name}`);
      const offer = () => action.replaceChildren(buy);
      const cancel = () => {
        cancelQuestion = null;
        offer();
        buy.focus();
      };
      const ask = () => {
        cancelQuestion?.();
        const yes = button('Buy it', () => send(choice), 'small');
        const no = button('Cancel', cancel, 'quiet small');
        action.replaceChildren(
          element('p', { className: 'question warning', text: buyQuestionWords(offered) }),
          element('div', { className: 'row' }, yes, no));
        cancelQuestion = cancel;
        no.focus();
      };
      offer();
    }
    return element('section', { className: 'card property-row', id: `property-${tier}` },
      element('div', { className: 'property-what' },
        element('h3', { text: rowHeading(offered) }),
        element('p', { text: priceWords(offered) }),
        element('p', { className: 'property-place', text: placeWords(offered) })),
      action);
  }

  function send({ tier }: PropertyChoice): void {
    cancelQuestion = null;
    const done = app.act({ type: 'buyProperty', patron: patron!.id, tier });
    message.textContent = done.ok ? '' : done.reason;
    result.textContent = done.ok ? done.events.map((event) => eventWords(event, 1, namesOf(world)).text).join(' ') : '';
    refresh();
    back.focus();
  }

  function refresh(): void {
    money.replaceChildren(
      element('p', { text: portName(world, port!) }),
      element('p', { id: 'date', text: dateWords(world, dayNumber(state, world)) }),
      element('p', { id: 'silver', text: `${silverWords(state.silver)} in hand` }),
    );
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
    element('h2', { text: `Property at ${portName(world, port)}` }),
    money,
    ...(state.patrons[patron.id]!.title ? [element('p', { id: 'title-held', className: 'title-given', text: titleHeldWords(patron.title.name) })] : []),
    result,
    message,
    rows,
    element('div', { className: 'row foot' }, back, button('Help (F1)', () => openHelp(root, app), 'quiet small')),
  );
  refresh();
  // Not on a button that does something: a key struck twice must not buy.
  back.focus();
  return () => {
    listening.abort();
    clear();
  };
};
