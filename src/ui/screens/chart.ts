// The sailing screen: the chart, the clock that runs while the ship is at sea, and the panel.
// The game is changed only through app.act.

import { createChart, type Chart } from '../../chart/chart.ts';
import { paintScene, townAt, type Drawn } from '../../chart/scene.ts';
import { MAP_HEIGHT, MAP_WIDTH, project, unproject, type Pixel, type View } from '../../chart/view.ts';
import {
  careerOver, courseDaysLeft, dayNumber, distanceKm, estimateVoyage, foodDays, headingAlong, nextStepKm, pointAlong, shipPosition, shownVoyageDays,
  shipType, timeInDays, voyageAtWorst, voyagePerils, waterDays, windAt, hullWorn,
  type AtWorst, type Command, type Estimate, type GameState, type Peril, type Place, type Position, type SimEvent,
} from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { calendarView } from '../calendar-view.ts';
import { overAtSeaWords } from '../career-words.ts';
import { favoursView } from '../favours-view.ts';
import { tickClock } from '../clock.ts';
import { button, element, overlay } from '../dom.ts';
import { chartCrewWords } from '../port-words.ts';
import { loadView, saveView } from '../save-views.ts';
import { GAME_KEYS, openHelp } from '../help.ts';
import {
  chartSupplyWarning, chartWorstWords, dayWords, eventWords, perilWarnings, windWords, wornHullWords, type LogEntry,
} from '../sailing-words.ts';
import { dateWords, owedWords, portName, silverWords, namesOf } from '../words.ts';

declare global {
  interface Window {
    /** Only with `?debug=1`, for tests. */
    monsoonChart?: Pick<Chart, 'view' | 'marks' | 'timings' | 'settling'> & {
      project(position: Position): { x: number; y: number };
      /** A copy of the game. */
      state(): GameState;
      /** Jumps a game not yet sailed to another day. */
      setDay(day: number): void;
      clock(): { speed: number; paused: boolean; following: boolean };
      drawn(): Drawn | null;
      /** Puts these in the panel's news. */
      tell(log: LogEntry[]): void;
    };
  }
}

export const chartScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const { config } = world;
  const rates = { secondsPerDay: config.secondsPerDayAt1x, stepsPerDay: config.stepsPerDay, mostSteps: config.maxStepsPerFrame };
  const underWay = () => state.place.kind === 'sea' || state.course !== null;

  let speed = config.speedSettings[0]!;
  let paused = app.openPaused;
  app.openPaused = false;
  let following = false;
  let carry = 0;
  let message = '';
  let proposal: { destination: Place; estimate: Estimate } | null = null;
  let nextKm: number | null = null;
  let drawn: Drawn | null = null;
  // The longer figure is reckoned once for each estimate, and kept with it: an estimate is made
  // from where the ship lies when a course is proposed, and afresh each day it stays proposed.
  const proposed = new WeakMap<Estimate, AtWorst>();
  // Reckoned once for each estimate, as the longer figure is.
  const expected = new WeakMap<Estimate, Peril[]>();
  let underSail: { course: GameState['course']; day: number; arrival: number; turn: AtWorst['turn'] } | null = null;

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

  /** The days left at the worst on the course set, never fewer than by the usual winds. */
  function worstLeft(left: number): AtWorst {
    const course = state.course!;
    const day = dayNumber(state, world);
    const now = timeInDays(world, state);
    if (underSail?.course !== course || underSail.day !== day) {
      const worst = voyageAtWorst(world, state, course, course.sailedKm);
      underSail = { course, day, arrival: now + worst.days, turn: worst.turn };
    }
    return { days: Math.max(left, underSail.arrival - now), turn: underSail.turn };
  }

  // --- The panel ---

  const map = element('div', { className: 'chart-map' });
  const line = (id: string, className = '') => element('p', { id, className });
  const date = line('date', 'panel-date');
  const where = line('where');
  const over = line('career-over', 'warning');
  const shortOnCourse = line('course-warning', 'warning');
  const windArrow = element('span', { className: 'wind-arrow', text: '↑' });
  windArrow.setAttribute('aria-hidden', 'true');
  const windText = element('span', { id: 'wind' });
  const facts = element('dl', { className: 'facts' });
  const fact = (term: string, id: string) => {
    const value = element('dd', { id });
    facts.append(element('dt', { text: term }), value);
    return value;
  };
  const speedValue = fact('Speed', 'speed');
  const foodValue = fact('Food', 'food');
  const waterValue = fact('Water', 'water');
  const crewValue = fact('Crew', 'crew');
  const hullValue = fact('Hull', 'hull');
  const silverValue = fact('Silver', 'silver');
  const owed = element('p', { id: 'owed', className: 'loss' });
  const worn = line('worn-hull', 'warning');

  const pause = button('Pause', () => setPaused(!paused), 'quiet');
  const speeds = config.speedSettings.map((setting) => button(`${setting}×`, () => setSpeed(setting), 'quiet'));
  const follow = button('Follow the ship', () => setFollowing(!following), 'quiet');

  const proposalText = element('div', { id: 'proposal' });
  const accept = button('Sail this course', () => acceptCourse());
  const cancel = button('Cancel', () => cancelProposal(), 'quiet');
  const drop = button('Drop the course', () => send({ type: 'clearCourse' }), 'quiet');
  const say = line('message', 'warning');
  say.setAttribute('role', 'status');
  const events = element('ul', { className: 'events' });
  const back = button('Back to port', () => show('port'), 'quiet');
  const calendar = button('Wind calendar', () => openCalendar(), 'quiet');
  const favours = button('Favors', () => openFavours(), 'quiet');
  const save = button('Save', () => openSave(), 'quiet');
  const load = button('Load', () => openLoad(), 'quiet');
  const help = button('Help (F1)', () => openHelp(root, app), 'quiet');
  const problem = line('save-problem', 'warning');
  let closeCover: (() => void) | null = null;

  const panel = element(
    'aside',
    { className: 'chart-panel' },
    date,
    where,
    over,
    shortOnCourse,
    element('p', {}, windArrow, windText),
    facts,
    worn,
    owed,
    pause,
    element('div', { className: 'row' }, ...speeds),
    element('div', { className: 'row' }, follow, calendar),
    element('div', { className: 'row four' }, save, load, favours, help),
    problem,
    proposalText,
    element('div', { className: 'row' }, accept, cancel),
    drop,
    say,
    events,
    back,
  );
  const screen = element('div', { className: 'chart-screen' }, map, panel);
  root.append(screen);

  function pressed(control: HTMLButtonElement, on: boolean, label: string): void {
    control.setAttribute('aria-pressed', String(on));
    // A mark in the words, so that what is chosen is not told by colour alone.
    control.textContent = on ? `✓ ${label}` : label;
  }

  function refreshProposal(): void {
    const lines: HTMLElement[] = [];
    if (proposal?.estimate.ok) {
      const { destination, estimate } = proposal;
      const name = destination.kind === 'port' ? portName(world, destination.port) : 'a point at sea';
      const food = foodDays(world, state);
      const water = waterDays(world, state);
      lines.push(
        element('p', { id: 'proposal-destination', text: `To ${name}` }),
        element('p', { text: `${Math.round(estimate.route.lengthKm).toLocaleString('en-GB')} km, about ${dayWords(shownVoyageDays(estimate.days))} by the usual winds${chartWorstWords(world, estimate.days, worstFor(estimate))}` }),
      );
      const warning = chartSupplyWarning(world, estimate.days, worstFor(estimate), food, water);
      if (warning !== null) lines.push(element('p', { id: 'supply-warning', className: 'warning', text: warning }));
      for (const text of perilWarnings(world, perilsFor(destination, estimate), state.ship.hull)) {
        lines.push(element('p', { className: 'warning peril-warning', text }));
      }
    }
    proposalText.replaceChildren(...lines);
    accept.hidden = cancel.hidden = !proposal?.estimate.ok;
  }

  function refresh(): void {
    const day = dayNumber(state, world);
    date.textContent = dateWords(world, day);
    const bound = state.course?.destinationPort;
    let short: string | null = null;
    if (!underWay()) where.textContent = `In port at ${portName(world, state.place.kind === 'port' ? state.place.port : null)}`;
    else if (state.course === null) where.textContent = 'At sea, no course';
    else {
      const to = bound ? portName(world, bound) : 'a point at sea';
      const left = courseDaysLeft(world, state)!;
      const worst = worstLeft(left);
      where.textContent = `At sea, bound for ${to}: about ${dayWords(shownVoyageDays(left))} by the usual winds${chartWorstWords(world, left, worst)}`;
      short = chartSupplyWarning(world, left, worst, foodDays(world, state), waterDays(world, state));
    }
    over.textContent = underWay() && careerOver(world, state) ? overAtSeaWords(world.career.careerLastYear) : '';
    shortOnCourse.textContent = short ?? '';
    shortOnCourse.hidden = short === null;
    const wind = windAt(world, state.seed, shipPosition(world, state), timeInDays(world, state));
    windText.textContent = windWords(wind);
    windArrow.style.transform = `rotate(${wind.toward}deg)`;
    windArrow.hidden = wind.name === 'calm';

    nextKm = nextStepKm(world, state);
    speedValue.textContent = underWay() && nextKm !== null ? `${Math.round(nextKm * config.stepsPerDay)} km a day` : '—';
    foodValue.textContent = dayWords(foodDays(world, state));
    waterValue.textContent = dayWords(waterDays(world, state));
    const type = shipType(world, state.ship);
    const shortOfCrew = state.ship.crew < type.crewNeeded;
    crewValue.textContent = `${shortOfCrew ? '⚠ ' : ''}${chartCrewWords(state.ship.crew, type.crewNeeded, type.crewMaximum)}`;
    crewValue.classList.toggle('warning', shortOfCrew);
    const wornHull = hullWorn(world, state.ship);
    hullValue.textContent = `${wornHull ? '⚠ ' : ''}${Math.round((100 * state.ship.hull) / type.sturdiness)}%`;
    hullValue.classList.toggle('warning', wornHull);
    // Once the career is over there is no mending to speak of.
    worn.textContent = wornHull && !careerOver(world, state) ? `⚠ ${wornHullWords}` : '';
    worn.hidden = worn.textContent === '';
    silverValue.textContent = silverWords(state.silver);
    owed.textContent = owedWords(state.owed);
    owed.hidden = state.owed === 0;

    pressed(pause, paused, paused ? 'Paused' : 'Pause');
    speeds.forEach((control, i) => pressed(control, config.speedSettings[i] === speed, `${config.speedSettings[i]}×`));
    pressed(follow, following, 'Follow the ship');
    drop.hidden = state.course === null;
    back.hidden = underWay();
    say.textContent = message;
    problem.textContent = app.saveProblem === null ? '' : `⚠ ${app.saveProblem}`;
    problem.title = app.saveProblem ?? '';
    events.replaceChildren(
      ...app.log.slice(-4).map((entry) => {
        const words = eventWords(entry.event, entry.days, namesOf(world));
        return element('li', { className: words.loss ? 'loss' : '', text: `${dateWords(world, entry.day)}: ${words.text}` });
      }),
    );
    refreshProposal();
    // A course being considered takes the place of what is said about the present one, and of
    // what a worn hull does: the panel has not the room, and the hull figure still warns.
    worn.hidden = worn.textContent === '' || proposal !== null;
    if (proposal && state.course !== null) where.hidden = shortOnCourse.hidden = drop.hidden = true;
    else where.hidden = false;
    // The panel never scrolls: the oldest news goes until the rest fits.
    while (events.firstElementChild && panel.scrollHeight > panel.clientHeight) events.firstElementChild.remove();
  }

  // --- What the player does ---

  function setPaused(to: boolean): void {
    paused = to;
    refresh();
  }

  function setSpeed(to: number): void {
    speed = to;
    refresh();
  }

  function setFollowing(to: boolean): void {
    following = to;
    refresh();
  }

  function propose(destination: Place): void {
    const estimate = estimateVoyage(world, state, destination);
    // The game's own reason for refusing; the course already set is left alone.
    message = estimate.ok ? '' : estimate.reason;
    proposal = estimate.ok ? { destination, estimate } : null;
    refresh();
    if (proposal) accept.focus();
  }

  function cancelProposal(): void {
    proposal = null;
    message = '';
    refresh();
  }

  function send(command: Command): boolean {
    const result = app.act(command);
    message = result.ok ? '' : result.reason;
    if (result.ok) heard(result.events);
    if (result.ok && command.type !== 'advanceTime') refresh();
    return result.ok;
  }

  function acceptCourse(): void {
    if (proposal === null) return;
    const { destination } = proposal;
    proposal = null;
    const leaving = state.place.kind === 'port';
    if (send({ type: 'setCourse', destination })) {
      // What happened before this voyage has been told.
      if (leaving) app.log = [];
      paused = false;
      carry = 0;
    }
    refresh();
  }

  function heard(happened: readonly SimEvent[]): void {
    for (const event of happened) {
      if (event.type === 'reachedPoint') {
        paused = true;
        message = 'The ship has reached the point. The clock is paused.';
      }
    }
  }

  /** A screen laid over the chart, which keeps everything as it was but stands still. */
  function openCover(
    opener: HTMLButtonElement, content: HTMLElement, ready?: Promise<HTMLButtonElement | null>, look?: string,
  ): void {
    const was = paused;
    setPaused(true);
    const close = button('Back to the chart', () => closeCover?.(), look);
    const take = overlay(root, () => closeCover?.(), content, close);
    close.focus();
    void ready?.then((first) => {
      if (document.activeElement === close) first?.focus();
    });
    closeCover = () => {
      closeCover = null;
      take();
      setPaused(was);
      opener.focus();
    };
  }

  function openCalendar(): void {
    openCover(calendar, calendarView(world, state));
  }

  function openFavours(): void {
    openCover(favours, favoursView(world, state), undefined, 'look-quiet');
  }

  function openSave(): void {
    const view = saveView(app);
    openCover(save, element('div', { className: 'covered' }, element('h2', { text: 'Save' }), view.element), view.ready);
  }

  function openLoad(): void {
    const view = loadView(app, root, show);
    openCover(load, element('div', { className: 'covered' }, element('h2', { text: 'Load' }), view.element), view.ready);
  }

  // --- The clock and the picture ---

  /** Where the ship is drawn: part of the way to where the next step will put it. */
  function drawnShip() {
    const { course } = state;
    if (course === null || nextKm === null) {
      return { position: shipPosition(world, state), heading: 90, underWay: underWay(), sailed: 0 };
    }
    const sailed = Math.min(course.lengthKm, course.sailedKm + nextKm * carry);
    return { position: pointAlong(course, sailed), heading: headingAlong(course.points, sailed), underWay: true, sailed };
  }

  function centred(view: View, on: Position): View {
    const centre = unproject(view, { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 });
    return { ppd: view.ppd, lon0: view.lon0 + on.longitude - centre.longitude, latTop: view.latTop + on.latitude - centre.latitude };
  }

  function onFrame(elapsed: number): void {
    // Time stands still while anything is laid over the chart.
    if (underWay() && !screen.inert) {
      const ticked = tickClock(rates, elapsed, speed, carry, paused);
      carry = ticked.carry;
      if (ticked.steps > 0) {
        const day = dayNumber(state, world);
        const result = app.act({ type: 'advanceTime', steps: ticked.steps });
        if (result.ok) {
          heard(result.events);
          if (result.events.some((event) => event.type === 'arrived')) {
            show('port');
            return;
          }
        } else message = result.reason;
        // A proposal is looked at afresh each day: the wind, and the coasts, may have changed.
        if (proposal && dayNumber(state, world) !== day) {
          const estimate = estimateVoyage(world, state, proposal.destination);
          if (estimate.ok) proposal.estimate = estimate;
          else {
            message = estimate.reason;
            proposal = null;
          }
        }
        refresh();
      }
    }
    if (following) chart.followTo(centred(chart.view(), drawnShip().position));
  }

  function onClick(at: Pixel): void {
    const view = chart.view();
    const port = townAt(measure, world, view, at);
    propose(port === null ? { kind: 'sea', position: unproject(view, at) } : { kind: 'port', port });
  }

  const measure = element('canvas').getContext('2d')!;
  const chart = createChart(map, world, {
    ...(app.chartView ? { view: app.chartView } : {}),
    onView: (view) => (app.chartView = view),
    measure: app.debug,
    onFrame,
    onClick,
    onDrag: () => {
      if (following) setFollowing(false);
    },
    paint: (context, view, coast) => {
      const ship = drawnShip();
      const { course } = state;
      let left: Position[] | null = null;
      if (course) {
        // The points not yet passed, after the ship itself.
        let along = 0;
        const ahead = course.points.findIndex((point, i) => {
          if (i > 0) along += distanceKm(course.points[i - 1]!, point);
          return along > ship.sailed;
        });
        left = [ship.position, ...course.points.slice(ahead === -1 ? course.points.length - 1 : ahead)];
      }
      drawn = paintScene(context, world, coast, view, {
        seed: state.seed,
        day: dayNumber(state, world),
        ship,
        mooredAt: state.place.kind === 'port' && course === null ? state.place.port : null,
        course: left,
        proposal: proposal?.estimate.ok ? proposal.estimate.route.points : null,
      });
    },
  });

  // --- Keys ---

  const isKey = (keys: readonly string[], event: KeyboardEvent) => keys.includes(event.key);

  const listening = new AbortController();
  const { signal } = listening;
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const setting = config.speedSettings[(GAME_KEYS.speeds as readonly string[]).indexOf(event.key)];
    if (isKey(GAME_KEYS.pause, event)) setPaused(!paused);
    else if (setting !== undefined) setSpeed(setting);
    else if (isKey(GAME_KEYS.follow, event)) setFollowing(!following);
    else if (isKey(GAME_KEYS.back, event)) {
      if (proposal === null && message === '' && !underWay()) show('port');
      else cancelProposal();
    }
    // A focused button takes its own Enter.
    else if (isKey(GAME_KEYS.sail, event) && !(event.target instanceof HTMLButtonElement)) acceptCourse();
    else return;
    event.preventDefault();
  }, { signal });
  // Space would otherwise also press whichever button has the focus.
  window.addEventListener('keyup', (event) => event.key === ' ' && event.preventDefault(), { signal });

  if (app.debug) {
    const { view, marks, timings, settling } = chart;
    window.monsoonChart = {
      view,
      marks,
      timings,
      settling,
      project: (position) => project(view(), position),
      state: () => structuredClone(state),
      setDay(day) {
        state.step = day * config.stepsPerDay;
        refresh();
      },
      clock: () => ({ speed, paused: paused || screen.inert, following }),
      drawn: () => drawn,
      tell(log) {
        app.log = log;
        refresh();
      },
    };
  }
  refresh();
  const stopListening = app.onSaveProblem(refresh);

  return () => {
    stopListening();
    delete window.monsoonChart;
    closeCover?.();
    listening.abort();
    chart.destroy();
    screen.remove();
  };
};

