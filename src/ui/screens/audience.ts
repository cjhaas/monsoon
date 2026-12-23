// The audience: how the captain stands with the ruler of this port, what is asked, what is
// held, and a gift. Every figure and every refusal is the game's own, and the game is
// changed only through app.act.

import {
  acceptRefusal, completeRefusal, dayNumber, giftRefusal, patronAt, payDebtRefusal, standingBand, standingOffer, standsAt,
  type Command, type Favour, type Patron, type SimEvent,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import {
  byWords, debtWords, giftTakenWords, giftWords, greatWords, HAND_IN, heldStateWords, lapseWords, NEXT_BAND_WORDS, nothingWords, offerWords, standingHereWords, standingRisenWords, taskWords,
  titleGivenWords,
} from '../audience-words.ts';
import { button, element } from '../dom.ts';
import { openHelp } from '../help.ts';
import { eventWords } from '../sailing-words.ts';
import { dateWords, namesOf, portName, silverWords } from '../words.ts';
import { inPort } from './in-port.ts';

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

interface Told {
  text: string;
  loss: boolean;
}

export const audienceScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const port = state.place.kind === 'port' ? state.place.port : null;
  const patron: Patron | undefined = port === null ? undefined : patronAt(world, port);
  if (port === null || patron === undefined) throw new Error('An audience needs a ship in a port with a ruler.');
  const entry = () => state.patrons[patron.id]!;

  const money = element('div', { className: 'market-top' });
  const standing = element('section', { className: 'card', id: 'standing' });
  const titleLine = element('p', { id: 'title-given', className: 'title-given' });
  const result = element('div', { id: 'result', className: 'result' });
  result.setAttribute('role', 'status');
  const message = element('p', { id: 'message', className: 'warning' });
  message.setAttribute('role', 'status');
  const body = element('div', { className: 'audience' });
  const property = button('Property and title', () => show('property'), 'quiet small');

  /** A button and, beside it, why it cannot be used. */
  function action(id: string, label: string, reason: string | null, press: () => void, className = 'small'): HTMLElement {
    const made = button(label, press, className);
    made.id = id;
    made.disabled = reason !== null;
    const why = element('span', { className: 'why', id: `why-${id}`, text: reason ?? '' });
    made.setAttribute('aria-describedby', why.id);
    return element('div', { className: 'offer' }, made, why);
  }

  const lines = (words: readonly string[]) => words.map((text) => element('p', { text }));

  /** Keeps a title given, to be said at the head of the screen. */
  function heardTitle(events: readonly SimEvent[]): void {
    for (const event of events) {
      if (event.type === 'titleGiven') titleLine.textContent = titleGivenWords(event.shownAs, event.title);
    }
  }

  function ask(): void {
    const asked = app.act({ type: 'askAudience' });
    if (asked.ok) heardTitle(asked.events);
    else message.textContent = asked.reason;
  }

  /** `from` is the id of the button pressed. */
  function send(command: Command, from: string): void {
    const before = entry().standing;
    const done = app.act(command);
    message.textContent = done.ok ? '' : done.reason;
    result.replaceChildren();
    if (done.ok) {
      const told: Told[] = [];
      for (const event of done.events) {
        told.push(eventWords(event, 1, namesOf(world)));
        if ((event.type === 'favourDone' || event.type === 'replyDelivered') && event.standing > 0) {
          told.push({ text: standingRisenWords(event.shownAs, entry().standing - before), loss: false });
        }
      }
      if (command.type === 'giveGift') {
        told.unshift({ text: giftTakenWords(world, patron!.shownAs, entry().standing - before), loss: false });
      }
      result.replaceChildren(...told.map(({ text, loss }) => element('p', { text, className: loss ? 'loss' : '' })));
      // The audience goes on: what would be offered or given on coming in again is given now.
      if (command.type === 'completeFavour' || command.type === 'payDebt') ask();
    }
    refresh();
    // The same button if it can still be pressed, or else the way out: never nowhere.
    (body.querySelector<HTMLButtonElement>(`#${from}:not(:disabled)`) ?? screen.back).focus();
  }

  // --- Standing ---

  function refreshStanding(): void {
    const value = entry().standing;
    const band = standingBand(world, value);
    const { bands, tradePrivilegeFromBand, favouredFromBand } = world.patrons;
    const segments = bands.map((each, index) => {
      const to = bands[index + 1]?.from ?? 100;
      const made = element('span', { className: each.id === band.id ? 'band now' : 'band', text: each.name });
      made.style.flexGrow = String(to - each.from);
      return made;
    });
    const bar = element('div', { className: 'standing-bar' }, ...segments);
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', `Your standing: ${band.name}`);
    const mark = element('span', { className: 'standing-mark', text: '\u25b2 You' });
    mark.style.left = `${Math.min(97, Math.max(3, value))}%`;
    mark.dataset['at'] = String(value);
    standing.replaceChildren(
      element('h3', { id: 'band', text: `Your standing: ${band.name}` }),
      bar,
      element('div', { className: 'standing-marks' }, mark),
      element('p', {
        id: 'band-here',
        text: standingHereWords(
          standsAt(world, state, port!, tradePrivilegeFromBand),
          standsAt(world, state, port!, favouredFromBand),
          entry().title ? patron!.title.name : null,
        ),
      }),
      element('p', { id: 'band-next', text: NEXT_BAND_WORDS[band.id] ?? '' }),
    );
  }

  // --- The debt, the offer, the favour held and the gift ---

  function debtCard(debt: number): HTMLElement {
    return element('section', { className: 'card', id: 'debt' },
      element('h3', { text: 'A debt stands' }),
      element('p', { text: debtWords(patron!.shownAs, debt) }),
      action('pay-debt', `Pay ${silverWords(debt)}`, payDebtRefusal(world, state, patron!.id),
        () => send({ type: 'payDebt', patron: patron!.id }, 'pay-debt')));
  }

  function offerCard(): HTMLElement | null {
    const today = dayNumber(state, world);
    const offer = standingOffer(world, state, patron!.id);
    const holding = state.favours.some((favour) => favour.patron === patron!.id);
    if (offer === null) {
      return element('p', { id: 'nothing', text: nothingWords(world, holding, entry().offerUntil, today) });
    }
    const accept = action('accept', 'Accept', acceptRefusal(world, state), () => send({ type: 'acceptFavour' }, 'accept'));
    const decline = button('Decline', () => send({ type: 'declineFavour' }, 'decline'), 'quiet small');
    decline.id = 'decline';
    accept.firstElementChild!.after(decline);
    return element('section', { className: 'card', id: 'offer' },
      element('h3', { text: `${capital(patron!.shownAs)} asks a favour` }),
      ...(offer.great ? [element('p', { id: 'great', className: 'great', text: greatWords(world) })] : []),
      ...lines(offerWords(world, state, offer)),
      element('p', { id: 'deadline', text: byWords(world, state, offer) }),
      element('p', { id: 'lapse', className: 'reason', text: lapseWords(world, state, offer) }),
      accept);
  }

  function heldCard(favour: Favour): HTMLElement {
    const label = HAND_IN[favour.kind];
    return element('section', { className: 'card held', id: `favour-${favour.id}` },
      element('h3', { text: `${favour.great ? 'A great favour held' : 'A favour held'}: ${taskWords(world, favour)}` }),
      element('p', { className: 'held-by', text: byWords(world, state, favour) }),
      element('p', { className: 'held-state', text: heldStateWords(world, state, favour, port!) }),
      ...(label === null ? [] : [action(`hand-in-${favour.id}`, label, completeRefusal(world, state, favour.id),
        () => send({ type: 'completeFavour', favour: favour.id }, `hand-in-${favour.id}`))]));
  }

  function giftCard(): HTMLElement {
    const gift = action('gift', `Give a gift of ${silverWords(world.patrons.giftSilver)}`, giftRefusal(world, state, patron!.id),
      () => send({ type: 'giveGift', patron: patron!.id }, 'gift'), 'quiet small');
    return element('section', { className: 'card', id: 'gift-card' }, element('p', { text: giftWords(world) }), gift);
  }

  function refresh(): void {
    money.replaceChildren(
      element('p', { text: portName(world, port!) }),
      element('p', { id: 'date', text: dateWords(world, dayNumber(state, world)) }),
      element('p', { id: 'silver', text: `${silverWords(state.silver)} in hand` }),
    );
    refreshStanding();
    const { debt } = entry();
    if (debt > 0) body.replaceChildren(debtCard(debt));
    else {
      const offer = offerCard();
      body.replaceChildren(
        ...(offer === null ? [] : [offer]),
        ...state.favours.filter((favour) => favour.patron === patron!.id).map(heldCard),
        giftCard(),
      );
    }
    // In debt there is nothing but payment.
    property.hidden = debt > 0;
    titleLine.hidden = titleLine.textContent === '' || debt > 0;
    result.hidden = result.childElementCount === 0;
    message.hidden = message.textContent === '';
  }

  const screen = inPort(
    root,
    show,
    element('header', { className: 'audience-top' }, element('h2', { text: capital(patron.shownAs) }), money),
    standing,
    titleLine,
    result,
    message,
    body,
  );
  const help = button('Help (F1)', () => openHelp(root, app), 'quiet small');
  const foot = element('div', { className: 'row foot' });
  screen.back.before(foot);
  foot.append(screen.back, property, help);
  ask();
  refresh();
  // Not on a button that does something: a key struck twice must not accept or pay.
  screen.back.focus();
  return screen.clear;
};
