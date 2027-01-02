// What the sailing view and the planning chart share: the one clock, proposing and setting a
// course, what is heard on the way, where the ship is drawn, and the screens laid over them.
// The game is changed only through app.act.

import {
  courseDaysLeft, dayNumber, estimateVoyage, foodDays, headingAlong, isSea, nextStepKm, pointAlong, see,
  shipPosition, tileAt, timeInDays, voyageAtWorst, voyagePerils, waterDays, onWatch, chasers, thingsInSight,
  type AtWorst, type Command, type Estimate, type GameState, type Peril, type Place, type Position, type Seen, type SimEvent,
} from '../sim/index.ts';
import type { App, Show } from './app.ts';
import type { Scene } from '../chart/scene.ts';
import { tickClock } from './clock.ts';
import { keyed } from './button-keys.ts';
import { button, element, overlay } from './dom.ts';
import { ledgerView } from './ledger-view.ts';
import {
  chartSupplyWarning, chartWorstWords, eventWords, perilWarnings, proposedDistanceWords, proposedToWords,
  reachedPointWords, seaWords,
} from './sailing-words.ts';
import { takenWords } from './meetings-words.ts';
import { chartBearing, pointOnHeading } from './steering.ts';
import { dateWords, namesOf, portName, settlementName } from './words.ts';

/** How long, in milliseconds, the drawn ship takes to come most of the way to a new track. */
const EASE_MS = 120;

export interface Voyage {
  underWay(): boolean;
  proposal(): { destination: Place; estimate: Estimate } | null;
  /** What was last refused or must be said, or nothing. */
  message(): string;
  propose(destination: Place): void;
  cancel(): void;
  accept(): void;
  send(command: Command): boolean;
  /** What a course proposed would take and risk, in the words of both views. */
  proposalLines(): HTMLElement[];
  /** The days left on the course set, and the warning about stores for it; null with no course. */
  onCourse(): { days: number; worst: AtWorst; short: string | null } | null;
  /** Passes the time of one frame. True once the ship has come into port and the screen has changed. */
  tick(elapsed: number, frozen: boolean): boolean;
  /** Where the ship is drawn and the chart bearing it points: part of the way to the next step. */
  drawnShip(): { position: Position; pointing: number; heading: number; underWay: boolean; sailed: number };
  /** Lays a screen over this one, which keeps everything as it was but stands still. */
  openCover(
    opener: HTMLButtonElement, content: HTMLElement, back: string, ready?: Promise<HTMLButtonElement | null>, look?: string,
  ): void;
  /** Lays the ledger over this screen as openCover does; Escape on a good's page goes back to its grid. */
  openLedger(opener: HTMLButtonElement, back: string): void;
  /** As the screen is taken down: the cover comes off, and a card left unanswered lets the clock go. */
  leave(): void;
  setPaused(to: boolean): void;
  setSpeed(to: number): void;
  /** Whether known pirates give chase: the days then pass slowly. */
  watching(): boolean;
  /** What is in sight, drawn part of the way to where it will next be. */
  things(): Seen[];
  /** What is in sight as either view paints it. */
  marks(seen: readonly Seen[]): NonNullable<Scene['things']>;
  /** The speed buttons and the word for the watch, as either view shows them. */
  showSpeeds(
    buttons: readonly HTMLButtonElement[], watch: HTMLElement,
    press: (button: HTMLButtonElement, on: boolean, setting: number) => void,
  ): void;
  /** Answers pirates alongside. */
  answer(type: 'payPirates' | 'giveCargo'): void;
  /** For tests: marks every part of the sea as seen. */
  seeAll(): void;
}

export interface VoyageOptions {
  root: HTMLElement;
  app: App;
  show: Show;
  view: 'sea' | 'chart';
  refresh(): void;
}

export function voyage({ root, app, show, view, refresh }: VoyageOptions): Voyage {
  const { world } = app;
  const state: GameState = app.state!;
  const { config } = world;
  const slowest = config.speedSettings[0]!;
  const watching = () => onWatch(state);
  /** Something to look at: the clock drops to 1\u00d7, and the captain may raise it again. */
  const slow = () => (app.clock.speed = slowest);
  const rates = () => ({
    secondsPerDay: watching() ? world.meetings.secondsPerDayOnWatch : config.secondsPerDayAt1x,
    stepsPerDay: config.stepsPerDay,
    mostSteps: config.maxStepsPerFrame,
  });
  const caught = () => state.meetings.caughtBy !== null;
  // How far each thing in sight moved in the latest step, to draw it on its way to the next.
  const drift = new Map<number, Position>();
  const underWay = () => state.place.kind === 'sea' || state.course !== null || state.heading !== null;

  let message = '';
  let proposal: { destination: Place; estimate: Estimate } | null = null;
  let nextKm: number | null = null;
  let closeCover: (() => void) | null = null;
  // What the ship was last drawn beside its true track, after a change of track.
  let lag = { longitude: 0, latitude: 0 };
  let pointing = 90;
  // The longer figure is reckoned once for each estimate, and kept with it: an estimate is made
  // from where the ship lies when a course is proposed, and afresh each day it stays proposed.
  const proposed = new WeakMap<Estimate, AtWorst>();
  // Reckoned once for each estimate, as the longer figure is.
  const expected = new WeakMap<Estimate, Peril[]>();
  let underSail: { course: GameState['course']; day: number; arrival: number; turn: AtWorst['turn'] } | null = null;

  /** The clock as it was before a course was proposed: it stands still while the card is open. */
  let held: { clock: App['clock']; paused: boolean } | null = null;

  function holdClock(): void {
    held ??= { clock: app.clock, paused: app.clock.paused };
    app.clock.paused = true;
  }

  /** Gives the clock back as it was, unless another game has been taken up in the meantime. */
  function releaseClock(): void {
    if (held !== null && held.clock === app.clock) app.clock.paused = held.paused;
    held = null;
  }

  const reckonStep = () => (nextKm = nextStepKm(world, state));
  reckonStep();

  /** Where the ship is on its true track, part of the way to the next step. */
  function onTrack(): { position: Position; heading: number; underWay: boolean; sailed: number; pointing: number } {
    const { course, heading } = state;
    const here = shipPosition(world, state);
    if (course !== null && nextKm !== null) {
      const sailed = Math.min(course.lengthKm, course.sailedKm + nextKm * app.clock.carry);
      const position = pointAlong(course, sailed);
      const bearing = headingAlong(course.points, sailed);
      return { position, heading: bearing, underWay: true, sailed, pointing: chartBearing(bearing, position.latitude) };
    }
    if (heading !== null && nextKm !== null) {
      const next = pointOnHeading(here, heading, nextKm * app.clock.carry);
      const { column, row } = tileAt(world.grid, next.longitude, next.latitude);
      // Never drawn over land that the ship will heave to before.
      const position = isSea(world.grid, column, row) ? next : here;
      return { position, heading: heading.degrees, underWay: true, sailed: 0, pointing: chartBearing(heading.degrees, heading.latitude) };
    }
    return { position: here, heading: 90, underWay: underWay(), sailed: 0, pointing };
  }

  function drawnShip() {
    const ship = onTrack();
    pointing = ship.pointing;
    return {
      ...ship,
      position: { longitude: ship.position.longitude + lag.longitude, latitude: ship.position.latitude + lag.latitude },
    };
  }

  /** Makes a change of track, keeping the drawn ship where it was, to be brought over gently. */
  function turning(change: () => boolean): boolean {
    const before = drawnShip().position;
    const done = change();
    if (done) {
      reckonStep();
      const after = onTrack().position;
      lag = { longitude: before.longitude - after.longitude, latitude: before.latitude - after.latitude };
    }
    return done;
  }

  function say(text: string, loss: boolean, atShip = false, settlement?: string): void {
    app.notice = { text, loss, step: state.step, atShip, ...(settlement === undefined ? {} : { settlement }) };
  }

  /** Of the things that happened at once, the one told first: those higher in the list. */
  const TOLD_FIRST: readonly SimEvent['type'][] = [
    'settlementSighted', 'taken', 'caught', 'bearAway', 'hoveTo', 'piratesKnown', 'piratesGaveUp', 'inSquall',
  ];

  function heard(happened: readonly SimEvent[]): void {
    for (const event of happened) {
      if (event.type === 'reachedPoint') {
        app.clock.paused = true;
        message = reachedPointWords;
        say(reachedPointWords, false, true);
      }
      // Why is told among the news.
      if (event.type === 'hoveTo' || event.type === 'caught' || event.type === 'taken') app.clock.paused = true;
      // A thing first seen, a sail told as pirates, a squall entered.
      if (event.type === 'sighted' || event.type === 'piratesKnown' || event.type === 'inSquall') slow();
    }
    // The latest thing that happened, in the words of the news list.
    const news = happened.filter((event) => !['arrived', 'calledAt', 'reachedPoint', 'audience'].includes(event.type));
    const first = TOLD_FIRST.flatMap((type) => news.findLast((event) => event.type === type) ?? []);
    // A settlement first sighted is told over whatever else happened with it: it is said only once.
    const last = first[0] ?? news.at(-1);
    if (last !== undefined) {
      const entry = app.log.findLast((each) => each.event.type === last.type);
      if (entry) {
        const words = eventWords(entry.event, entry.days, namesOf(world));
        const text = last.type === 'taken' ? takenWords(words.text, dateWords(world, dayNumber(state, world))) : words.text;
        const atShip = (last.type === 'hoveTo' && last.why !== 'reef') || (last.type === 'hullDamaged' && last.cause !== 'squall');
        say(text, words.loss, atShip, last.type === 'settlementSighted' ? last.settlement : undefined);
      }
    }
  }

  function send(command: Command): boolean {
    const change = () => {
      const result = app.act(command);
      message = result.ok ? '' : result.reason;
      if (result.ok) heard(result.events);
      else if (view === 'sea') say(result.reason, true);
      return result.ok;
    };
    const ok = turning(change);
    refresh();
    return ok;
  }

  /** Sends a command that sets the ship moving: from port, the voyage begins with it. */
  function setOut(command: Command): boolean {
    const leaving = state.place.kind !== 'sea';
    const before = app.notice;
    if (!send(command)) return false;
    if (leaving) {
      // What happened before this voyage has been told.
      app.log = [];
      if (app.notice === before) app.notice = null;
      app.clock.paused = false;
      app.clock.carry = 0;
    }
    return true;
  }

  function propose(destination: Place): void {
    const estimate = estimateVoyage(world, state, destination);
    // The game's own reason for refusing; the course already set is left alone.
    message = estimate.ok ? '' : estimate.reason;
    if (!estimate.ok && view === 'sea') say(estimate.reason, true);
    proposal = estimate.ok ? { destination, estimate } : null;
    if (proposal) holdClock();
    else releaseClock();
    refresh();
  }

  function cancel(): void {
    proposal = null;
    message = '';
    releaseClock();
    refresh();
  }

  function accept(): void {
    if (proposal === null) return;
    const { destination } = proposal;
    proposal = null;
    const leaving = state.place.kind !== 'sea';
    if (setOut({ type: 'setCourse', destination })) {
      // A course set from either view sets the clock going.
      app.clock.paused = false;
      if (!leaving) app.clock.carry = 0;
      held = null;
      if (view === 'chart') {
        show('sea');
        return;
      }
    } else releaseClock();
    refresh();
  }

  function worstFor(estimate: Extract<Estimate, { ok: true }>): AtWorst {
    let worst = proposed.get(estimate);
    if (worst === undefined) proposed.set(estimate, (worst = voyageAtWorst(world, state, estimate.route)));
    return worst;
  }

  function perilsFor(destination: Place, estimate: Extract<Estimate, { ok: true }>): Peril[] {
    let perils = expected.get(estimate);
    if (perils === undefined) {
      expected.set(estimate, (perils = voyagePerils(world, state, estimate.route, destination.kind === 'port')));
    }
    return perils;
  }

  function proposalLines(): HTMLElement[] {
    if (!proposal?.estimate.ok) return [];
    const { destination, estimate } = proposal;
    const name = destination.kind === 'port' ? portName(world, destination.port)
      : destination.kind === 'settlement' ? settlementName(world, destination.settlement) : seaWords.aPointAtSea;
    const after = chartWorstWords(world, estimate.days, worstFor(estimate));
    const lines = [
      element('p', { id: 'proposal-destination', text: proposedToWords(name) }),
      element('p', { text: proposedDistanceWords(estimate.route.lengthKm, estimate.days, after) }),
    ];
    const warning = chartSupplyWarning(world, estimate.days, worstFor(estimate), foodDays(world, state), waterDays(world, state));
    if (warning !== null) lines.push(element('p', { id: 'supply-warning', className: 'warning', text: warning }));
    for (const text of perilWarnings(world, perilsFor(destination, estimate), state.ship.hull)) {
      lines.push(element('p', { className: 'warning peril-warning', text }));
    }
    return lines;
  }

  /** The days left at the worst on the course set, never fewer than by the usual winds. */
  function onCourse() {
    const { course } = state;
    if (course === null) return null;
    const days = courseDaysLeft(world, state)!;
    const day = dayNumber(state, world);
    const now = timeInDays(world, state);
    if (underSail?.course !== course || underSail.day !== day) {
      const worst = voyageAtWorst(world, state, course, course.sailedKm);
      underSail = { course, day, arrival: now + worst.days, turn: worst.turn };
    }
    const worst: AtWorst = { days: Math.max(days, underSail.arrival - now), turn: underSail.turn };
    return { days, worst, short: chartSupplyWarning(world, days, worst, foodDays(world, state), waterDays(world, state)) };
  }

  function tick(elapsed: number, frozen: boolean): boolean {
    const ease = Math.exp(-elapsed / EASE_MS);
    lag = { longitude: lag.longitude * ease, latitude: lag.latitude * ease };
    // Time stands still while anything is laid over the screen, and while pirates wait for an answer.
    if (!underWay() || frozen || caught()) return false;
    const { clock } = app;
    const ticked = tickClock(rates(), elapsed, clock.speed, clock.carry, clock.paused);
    clock.carry = ticked.carry;
    if (ticked.steps === 0) return false;
    const day = dayNumber(state, world);
    const before = drawnShip().position;
    const were = new Map(state.meetings.things.map((thing) => [thing.id, thing.position]));
    const chasing = new Set(chasers(state));
    const result = app.act({ type: 'advanceTime', steps: ticked.steps });
    if (result.ok) {
      drift.clear();
      for (const thing of state.meetings.things) {
        const was = were.get(thing.id);
        if (was === undefined || result.steps === 0) continue;
        drift.set(thing.id, {
          longitude: (thing.position.longitude - was.longitude) / result.steps,
          latitude: (thing.position.latitude - was.latitude) / result.steps,
        });
      }
      reckonStep();
      heard(result.events);
      // A chase begun slows the clock as a sighting does.
      if (chasers(state).some((id) => !chasing.has(id))) slow();
      if (result.events.some((event) => event.type === 'arrived' || event.type === 'calledAt')) {
        // The clock starts afresh after a voyage.
        app.clock = { speed: config.speedSettings[0]!, paused: false, carry: 0 };
        app.notice = null;
        show('port');
        return true;
      }
      // On the planning chart the card has no place: the sailing view takes it up.
      if (view === 'chart' && caught()) {
        show('sea');
        return true;
      }
      // A ship that has come to a stop is brought to it gently, not thrown there.
      if (result.events.some((event) => event.type === 'hoveTo' || event.type === 'caught')) {
        const after = onTrack().position;
        lag = { longitude: before.longitude - after.longitude, latitude: before.latitude - after.latitude };
      }
    } else message = result.reason;
    // A proposal is looked at afresh each day: the wind, and the coasts, may have changed.
    if (proposal && dayNumber(state, world) !== day) {
      const estimate = estimateVoyage(world, state, proposal.destination);
      if (estimate.ok) proposal.estimate = estimate;
      else {
        message = estimate.reason;
        proposal = null;
        releaseClock();
      }
    }
    refresh();
    return false;
  }

  function setPaused(to: boolean): void {
    // Nothing starts the clock while a course card or pirates wait for an answer.
    if (!to && (proposal !== null || caught())) return;
    app.clock.paused = to;
    refresh();
  }

  function setSpeed(to: number): void {
    app.clock.speed = to;
    refresh();
  }

  /** Pauses, lays `content` over the screen and keeps the way to take it off again. */
  function cover(opener: HTMLButtonElement, content: Node[], onEscape: () => void): void {
    const { clock } = app;
    const was = clock.paused;
    const focused = document.activeElement === opener;
    setPaused(true);
    const take = overlay(root, onEscape, ...content);
    closeCover = () => {
      closeCover = null;
      take();
      // A game loaded from under the cover has a clock of its own, which waits paused.
      if (app.clock === clock) setPaused(was);
      if (focused) opener.focus();
    };
  }

  function openCover(
    opener: HTMLButtonElement, content: HTMLElement, back: string, ready?: Promise<HTMLButtonElement | null>, look?: string,
  ): void {
    const close = button(back, () => closeCover?.(), look);
    // Over the calendar and the favors the way back shows its key, as on their own screens.
    if (opener.dataset['key'] === 'calendar' || opener.dataset['key'] === 'favours') keyed(close, 'back');
    cover(opener, [content, close], () => closeCover?.());
    close.focus();
    void ready?.then((first) => {
      if (document.activeElement === close) first?.focus();
    });
  }

  function openLedger(opener: HTMLButtonElement, back: string): void {
    const view = ledgerView(app, back, () => closeCover?.());
    cover(opener, [view.element], () => {
      if (!view.stepBack()) closeCover?.();
    });
    view.arrived();
  }

  return {
    underWay,
    proposal: () => proposal,
    message: () => message,
    propose,
    cancel,
    accept,
    send: (command) => (command.type === 'steer' ? setOut(command) : send(command)),
    proposalLines,
    onCourse,
    tick,
    drawnShip,
    openCover,
    openLedger,
    leave() {
      closeCover?.();
      releaseClock();
    },
    setPaused,
    setSpeed,
    watching,
    marks: (seen) => seen.map((thing) => ({
      ...thing,
      ...(thing.look === 'squall' ? { radiusKm: world.meetings.squall.radiusKm } : {}),
      ...(thing.id === state.meetings.caughtBy ? { alongside: true } : {}),
    })),
    showSpeeds(buttons, watch, press) {
      watch.hidden = !watching();
      buttons.forEach((control, i) => {
        const setting = config.speedSettings[i]!;
        press(control, setting === app.clock.speed, setting);
      });
    },
    things() {
      const { carry, paused } = app.clock;
      const part = paused || caught() ? 0 : carry;
      return thingsInSight(world, state).map((thing) => {
        const moved = drift.get(thing.id);
        return moved === undefined ? thing : {
          ...thing,
          position: {
            longitude: thing.position.longitude + moved.longitude * part,
            latitude: thing.position.latitude + moved.latitude * part,
          },
        };
      });
    },
    answer(type) {
      proposal = null;
      releaseClock();
      if (send({ type })) app.clock.paused = true;
      refresh();
    },
    seeAll() {
      // Farther than any two places on the chart are apart.
      see({ ...world, sailing: { ...world.sailing, sightKm: 19_000 } }, state.seen, shipPosition(world, state));
      refresh();
    },
  };
}
