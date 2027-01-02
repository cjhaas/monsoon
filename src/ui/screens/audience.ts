// The audience: how the captain stands with the ruler of this port, what is asked, what is
// held, and a gift. Every figure and every refusal is the game's own, and the game is
// changed only through app.act.

import {
  acceptRefusal, coastInTheWay, completeRefusal, dayNumber, favourDeadline, giftRefusal, offerLapse, patronAt, payDebtRefusal, standingBand,
  standingOffer, standsAt,
  type Command, type Favour, type Offer, type Patron, type SimEvent,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import {
  ACCEPT, asksWords, BAR_MARK, byWords, closesWords, coastWords, DEBT_HEADING, debtWords, DECLINE, DONE_RAISES, doneHeading,
  dueLabelWords, FAIL_LOWERS, giftButtonWords, giftTakenWords, giftWords, GOODS_ABOARD, greatWords, HAND_IN, heldKicker, heldStateWords,
  HELP_BUTTON, howFarWords, inHandWords, lapseWords, MOST_STANDING, nextLevel, nothingWords, offerTerms, offerTiles,
  paidTile, payWords, PROPERTY_BUTTON, riskShown, shortMonth, spokenWords, standingHereWords, standingListWords, standingTile,
  taskWords, titleGivenWords, TODAY, unbrokenDates, type TileWords,
} from '../audience-words.ts';
import { button, element } from '../dom.ts';
import { keyed } from '../button-keys.ts';
import { openHelp } from '../help.ts';
import { bar, quotation, sidePanel, tile } from '../parts.ts';
import { eventWords } from '../sailing-words.ts';
import { patronSeal } from '../seals.ts';
import { stripGeometry } from '../strip-geometry.ts';
import { dateWords, namesOf, portName } from '../words.ts';
import { inPort } from './in-port.ts';

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const percent = (fraction: number) => `${fraction * 100}%`;
/** The news of accepting a favor whose facts the held card gives. */
const ON_HELD_CARD: readonly SimEvent['type'][] = ['favourAccepted', 'envoyAboard'];

export const audienceScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const port = state.place.kind === 'port' ? state.place.port : null;
  const patron: Patron | undefined = port === null ? undefined : patronAt(world, port);
  if (port === null || patron === undefined) throw new Error('An audience needs a ship in a port with a ruler.');
  const entry = () => state.patrons[patron.id]!;

  const standing = element('section', { id: 'standing' });
  const panel = sidePanel({
    emblem: patronSeal(patron.id, 150),
    port: portName(world, port),
    screen: capital(patron.shownAs),
    below: [standing],
  });
  panel.classList.add('wide');

  const date = element('p', { id: 'date' });
  const silver = element('p', { id: 'silver' });
  const titleLine = element('p', { id: 'title-given', className: 'title-given' });
  const result = element('div', { id: 'result', className: 'result' });
  result.setAttribute('role', 'status');
  const message = element('p', { id: 'message', className: 'notice-line' });
  message.setAttribute('role', 'status');
  const body = element('div', { className: 'audience' });
  const property = button(PROPERTY_BUTTON, () => show('property'), 'look-ordinary');

  /** A button and, under it, why it cannot be used. */
  function action(id: string, label: string, reason: string | null, press: () => void, look: string): HTMLElement {
    const made = button(label, press, look);
    made.id = id;
    made.disabled = reason !== null;
    const why = element('span', { className: 'why why-line', id: `why-${id}`, text: reason ?? '' });
    made.setAttribute('aria-describedby', why.id);
    return element('div', { className: 'act' }, made, why);
  }

  const lines = (words: readonly string[]) => words.map((text) => element('p', { text }));
  const caps = (text: string) => element('p', { className: 'caps-label', text });
  const tileOf = (words: TileWords, className?: string) => {
    const made = tile(words);
    if (className !== undefined) made.classList.add(className);
    return made;
  };

  /** Keeps a title given, to be said at the head of the screen. */
  function heardTitle(events: readonly SimEvent[]): void {
    for (const event of events) {
      if (event.type === 'titleGiven') titleLine.textContent = titleGivenWords(event.shownAs, event.title);
    }
  }

  function ask(): void {
    const asked = app.act({ type: 'askAudience' });
    if (asked.ok) heardTitle(asked.events);
    else message.textContent = `⚠ ${asked.reason}`;
  }

  /** What a command did: a card for a favour finished, or else one line for each thing. */
  function told(command: Command, events: readonly SimEvent[], before: number): HTMLElement[] {
    const after = entry().standing;
    const said = (event: SimEvent) => {
      const { text, loss } = eventWords(event, 1, namesOf(world));
      return element('p', { text, className: loss ? 'loss' : '' });
    };
    const finished = events.find((event) => event.type === 'favourDone' || event.type === 'replyDelivered');
    if (finished === undefined) {
      const gift = command.type === 'giveGift'
        ? [element('p', { text: giftTakenWords(patron!.shownAs, after - before) })] : [];
      // What was accepted stands on the held card that has just appeared.
      const unsaid = command.type === 'acceptFavour'
        ? events.filter((event) => !ON_HELD_CARD.includes(event.type)) : events;
      return [...gift, ...unsaid.map((event) => (command.type === 'acceptFavour' && event.type === 'goodsAboard'
        ? element('p', { text: GOODS_ABOARD }) : said(event)))];
    }
    const reply = finished.type === 'replyDelivered';
    const paid = paidTile(finished.payment, finished.type === 'favourDone' ? finished.paid : undefined, reply);
    return [element('section', { className: 'aud-card done' },
      element('h3', { text: doneHeading(patron!.shownAs, reply) }),
      element('div', { className: 'done-tiles' },
        tileOf(paid, paid.figure.startsWith('+') ? 'gain' : undefined),
        ...(finished.standing > 0 ? [tileOf(standingTile(world, before, after), 'gain')] : [])),
      ...(events.length > 1 ? [element('div', { className: 'done-lines' }, ...events.filter((event) => event !== finished).map(said))] : []))];
  }

  /** `from` is the id of the button pressed. */
  function send(command: Command, from: string): void {
    const before = entry().standing;
    const done = app.act(command);
    message.textContent = done.ok ? '' : `⚠ ${done.reason}`;
    result.replaceChildren();
    if (done.ok) {
      result.replaceChildren(...told(command, done.events, before));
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
    const at = bands.findIndex((each) => each.id === band.id);
    // The highest first.
    const levels = bands.map((each, index) => {
      const now = index === at;
      const pip = element('span', { className: 'pip' });
      pip.setAttribute('aria-hidden', 'true');
      const name = element('span', { className: 'band-name', text: each.name });
      const made = element('li', { className: `band${now ? ' now' : index < at ? ' passed' : ''}` }, pip,
        element('span', {}, name));
      if (now) {
        made.id = 'band';
        made.setAttribute('aria-current', 'true');
        const has = standingHereWords(
          standsAt(world, state, port!, tradePrivilegeFromBand),
          standsAt(world, state, port!, favouredFromBand),
          entry().title ? patron!.title.name : null,
        );
        if (has.length > 0) {
          made.lastElementChild!.append(element('span', { className: 'band-here-mark', id: 'band-here' },
            ...has.map((text) => element('span', { text }))));
        }
        const to = bands[index + 1]?.from ?? MOST_STANDING;
        const through = bar({
          name: howFarWords(each.name),
          whole: to - each.from,
          parts: [{ name: 'won', value: value - each.from, fill: 'gold' }],
          mark: { value: value - each.from, label: BAR_MARK, unseen: true },
        });
        through.dataset['at'] = String(value);
        made.append(through);
      }
      return made;
    }).reverse();
    const list = element('ul', { className: 'levels' }, ...levels);
    list.setAttribute('aria-label', standingListWords(band.name));
    const next = nextLevel(world, band.id);
    standing.replaceChildren(
      list,
      element('div', { id: 'band-next' },
        caps(next.label),
        ...(next.gets.length === 0 ? [] : [element('ul', {}, ...next.gets.map((text) => element('li', { text })))]),
        ...(next.how === null ? [] : [element('p', { className: 'how', text: next.how })])),
    );
  }

  // --- The deadline strip ---

  function strip(offer: Offer): HTMLElement {
    const today = dayNumber(state, world);
    const { last } = favourDeadline(world, state, offer);
    const { lapse, due, months } = stripGeometry(today, offerLapse(state, offer), last, world.config.startDate);
    /** A label for this place on the strip, set there by `placeLabels` once it has a width. */
    const label = (className: string, text: string, at: number, id?: string) => {
      const made = element('span', { className, text, ...(id === undefined ? {} : { id }) });
      made.dataset['at'] = String(at);
      return made;
    };
    const mark = (className: string, at: number, width?: number) => {
      const made = element('div', { className: `strip-mark ${className}` });
      made.style.left = percent(at);
      if (width !== undefined) {
        made.style.width = percent(width);
        // A known day has no width of its own: the least width is centered on it.
        if (width === 0) made.style.transform = 'translateX(-50%)';
      }
      return made;
    };
    const row = (className: string, ...children: Node[]) => element('div', { className: `strip-row ${className}` }, ...children);
    const points = row('strip-points', label('strip-today-label', TODAY, 0));
    const track = element('div', { className: 'strip-track' }, element('div', { className: 'strip-mark strip-line' }),
      mark('strip-window', due.from, due.to - due.from), element('div', { className: 'strip-mark strip-today' }));
    if (lapse !== null) {
      points.append(label('strip-closes', closesWords(world, lapse.day), lapse.at));
      track.append(mark('strip-lapse', lapse.at));
    }
    return element('div', { className: 'strip' },
      row('strip-due', label('strip-due-label', dueLabelWords(world, last), (due.from + due.to) / 2, 'deadline')),
      points,
      track,
      row('strip-months', ...months.map(({ month, at }) => {
        const made = element('span', { text: shortMonth(month) });
        made.style.left = percent(at);
        return made;
      })));
  }

  /** Each label centered on its place, held inside the strip and clear of the one before it in its row. */
  function placeLabels(): void {
    for (const row of body.querySelectorAll<HTMLElement>('.strip-due, .strip-points')) {
      let clear = 0;
      for (const label of row.querySelectorAll<HTMLElement>(':scope > span')) {
        const wide = label.offsetWidth;
        const centered = Number(label.dataset['at']) * row.clientWidth - wide / 2;
        const left = Math.max(clear, Math.min(centered, row.clientWidth - wide));
        label.style.left = `${left}px`;
        clear = left + wide + 16;
      }
    }
  }

  // --- The debt, the offer, the favour held and the gift ---

  function debtCard(debt: number): HTMLElement {
    return element('section', { className: 'aud-card', id: 'debt' },
      element('h3', { text: DEBT_HEADING }),
      element('p', { text: debtWords(patron!.shownAs) }),
      action('pay-debt', payWords(debt), payDebtRefusal(world, state, patron!.id),
        () => send({ type: 'payDebt', patron: patron!.id }, 'pay-debt'), 'look-main'));
  }

  /** The coasts already spoken of on the screen as it is now drawn: each is said once. */
  const saidCoasts = new Set<string>();

  /** The line for a closed coast in the way of an errand, or nothing if there is none or it is said. */
  function coastLine(errand: Offer | Favour): HTMLElement[] {
    const inTheWay = coastInTheWay(world, state, errand);
    if (inTheWay === null || saidCoasts.has(inTheWay.coast)) return [];
    saidCoasts.add(inTheWay.coast);
    return [element('p', { className: 'notice-line coast-in-the-way', text: `\u26a0 ${coastWords(world, inTheWay)}` })];
  }

  function offerCard(): HTMLElement | null {
    const today = dayNumber(state, world);
    const offer = standingOffer(world, state, patron!.id);
    const holding = state.favours.some((favour) => favour.patron === patron!.id);
    if (offer === null) {
      // With a favor held this is an aside under its card, not a card of its own.
      const className = holding ? 'nothing-held' : 'aud-card';
      return element('p', { className, id: 'nothing', text: nothingWords(world, holding, entry().offerUntil, today) });
    }
    const accept = action('accept', ACCEPT, acceptRefusal(world, state), () => send({ type: 'acceptFavour' }, 'accept'), 'look-main');
    const decline = button(DECLINE, () => send({ type: 'declineFavour' }, 'decline'), 'look-ordinary');
    decline.id = 'decline';
    const terms = element('div', { className: 'offer-terms' }, ...lines(offerTerms(world, state, offer)));
    if (riskShown(offer)) {
      terms.append(element('p', { className: 'offer-risk' },
        element('span', { className: 'gain', text: `▲ ${DONE_RAISES}` }), new Text(' '),
        element('span', { className: 'fail', text: `▼ ${FAIL_LOWERS}` })));
    }
    const withdrawn = lapseWords(state, offer);
    const coast = coastLine(offer);
    if (coast[0] !== undefined) coast[0].id = 'coast-in-the-way';
    const [made, why] = accept.children;
    return element('section', { id: 'offer' },
      element('h3', { className: 'caps-label', text: asksWords(patron!.shownAs) }),
      ...(offer.great ? [element('p', { id: 'great', className: 'great', text: `★ ${greatWords(world)}` })] : []),
      quotation(spokenWords(world, offer)),
      element('div', { className: 'offer-tiles' }, ...offerTiles(world, state, offer).map((words) => tileOf(words))),
      ...coast,
      strip(offer),
      terms,
      ...(withdrawn === null ? [] : [element('p', { id: 'lapse', text: withdrawn })]),
      element('div', { className: 'offer-actions' }, made!, decline, why!));
  }

  function heldCard(favour: Favour): HTMLElement {
    const label = HAND_IN[favour.kind];
    const stands = heldStateWords(world, state, favour, port!);
    return element('section', { className: 'aud-card held', id: `favour-${favour.id}` },
      element('h3', {},
        element('span', { className: 'caps-label', text: heldKicker(favour.great) }),
        element('span', { className: 'task-line', text: taskWords(world, favour) })),
      element('p', { className: 'held-by', text: byWords(world, state, favour) }),
      ...coastLine(favour),
      ...(stands === null ? [] : [element('p', { className: 'held-state', text: stands })]),
      ...(label === null ? [] : [action(`hand-in-${favour.id}`, label, completeRefusal(world, state, favour.id),
        () => send({ type: 'completeFavour', favour: favour.id }, `hand-in-${favour.id}`), 'look-main')]));
  }

  function giftCard(): HTMLElement {
    const gift = action('gift', giftButtonWords(world.patrons.giftSilver), giftRefusal(world, state, patron!.id),
      () => send({ type: 'giveGift', patron: patron!.id }, 'gift'), 'look-ordinary');
    return element('section', { className: 'aud-card', id: 'gift-card' }, element('p', { text: giftWords(world) }), gift);
  }

  function refresh(): void {
    date.textContent = dateWords(world, dayNumber(state, world));
    silver.textContent = inHandWords(state.silver);
    refreshStanding();
    const { debt } = entry();
    if (debt > 0) body.replaceChildren(debtCard(debt));
    else {
      saidCoasts.clear();
      // The offer's card is made first, so that where both meet a coast it is said there.
      const offer = offerCard();
      const held = state.favours.filter((favour) => favour.patron === patron!.id).map(heldCard);
      // What can be acted on first: a house whose favor is held makes no offer.
      body.replaceChildren(...held, ...(offer === null ? [] : [offer]), giftCard());
    }
    // In debt there is nothing but payment.
    property.hidden = debt > 0;
    titleLine.hidden = titleLine.textContent === '' || debt > 0;
    result.hidden = result.childElementCount === 0;
    message.hidden = message.textContent === '';
    keepDatesWhole();
    // Set closer only when it would not all fit, as after a favour done with a new offer.
    content.classList.remove('crowded');
    content.classList.toggle('crowded', content.scrollHeight > content.clientHeight);
    placeLabels();
  }

  function keepDatesWhole(): void {
    const words = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = words.nextNode(); node !== null; node = words.nextNode()) node.textContent = unbrokenDates(node.textContent!);
  }

  const foot = element('div', { className: 'audience-foot' });
  const content = element('div', { className: 'side-content audience-side' },
    element('header', { className: 'audience-top' }, element('div', { className: 'audience-money' }, date, silver)),
    element('div', { className: 'audience-business' }, titleLine, result, message, body),
    foot);
  const screen = inPort(root, app, show, panel, content);
  screen.back.className = 'look-quiet';
  foot.append(screen.back, property, keyed(button(HELP_BUTTON, () => openHelp(root, app), 'look-quiet'), 'help'));
  ask();
  refresh();
  // Not on a button that does something: a key struck twice must not accept or pay.
  screen.back.focus();
  // The labels’ widths are their type’s.
  void document.fonts.ready.then(placeLabels);
  return screen.clear;
};
