// The planning chart: the whole ocean, to look over, and to propose and set a course on. The
// clock runs here as it does in the sailing view, and the two share what they do (voyage.ts).
// The game is changed only through app.act.

import { createChart } from '../../chart/chart.ts';
import { paintScene, settlementAt, townAt, type Drawn } from '../../chart/scene.ts';
import { MAP_HEIGHT, MAP_WIDTH, unproject, type Pixel, type View } from '../../chart/view.ts';
import {
  careerOver, crewSlowing, crewSpeedLoss, dayNumber, distanceKm, foodDays, inSight, nextStepKm, positionSeen, shipPosition, shipType, timeInDays,
  waterDays, windAt, hullWorn, shownVoyageDays, knownSettlements, settlementHere, type Position, knownReefs, reefPosition,
} from '../../sim/index.ts';
import { ashoreScreen, type Screen } from '../app.ts';
import { keyed } from '../button-keys.ts';
import { calendarView } from '../calendar-view.ts';
import { focusCard, leaveFocusOnClick, spaceIsTheControls } from '../clock-keys.ts';
import { overAtSeaWords } from '../career-words.ts';
import { setHandle } from '../chart-debug.ts';
import { favoursView } from '../favours-view.ts';
import { button, element } from '../dom.ts';
import { LEDGER_WORDS } from '../ledger-words.ts';
import { crewBoundsWords, crewRoomWords } from '../port-words.ts';
import { loadView, saveView } from '../save-views.ts';
import { GAME_KEYS, openHelp } from '../help.ts';
import { chartWorstWords, dayWords, eventWords, headingWords, seaWords, shortOfCrewAtSeaWords, windWords, wornHullWords, storesDaysWords } from '../sailing-words.ts';
import { atWords, backToWords } from '../settlement-words.ts';
import { boundName, dateWords, owedWords, portName, silverWords, namesOf } from '../words.ts';
import { pointOnHeading } from '../steering.ts';
import { watchWords } from '../meetings-words.ts';
import { voyage } from '../voyage.ts';

export const chartScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const { config } = world;
  const trip = voyage({ root, app, show, view: 'chart', refresh: () => refresh() });
  const underWay = () => trip.underWay();

  let following = false;
  let drawn: Drawn | null = null;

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
  const crewShort = element('dd', { id: 'crew-short', className: 'fact-note warning' });
  facts.append(crewShort);
  const storesValue = fact('Food and water', 'food');
  const crewValue = fact('Crew', 'crew');
  // What the ship needs and holds, on a line of its own under the number aboard.
  const crewBounds = element('dd', { id: 'crew-bounds', className: 'fact-note' });
  facts.append(crewBounds);
  const hullValue = fact('Hull', 'hull');
  const silverValue = fact('Silver', 'silver');
  const owed = element('p', { id: 'owed', className: 'loss' });
  const worn = line('worn-hull', 'warning');

  const pause = button('Pause', () => trip.setPaused(!app.clock.paused), 'quiet');
  const speeds = config.speedSettings.map((setting) => button(`${setting}×`, () => trip.setSpeed(setting), 'quiet'));
  const watch = element('p', { id: 'watch', className: 'warning', text: watchWords });
  const follow = keyed(button('Follow the ship', () => setFollowing(!following), 'quiet'), 'follow');

  const proposalText = element('div', { id: 'proposal' });
  const accept = button('Sail this course', () => trip.accept());
  const cancel = button('Cancel', () => trip.cancel(), 'quiet');
  const drop = button(seaWords.heaveTo, () => trip.send({ type: 'clearCourse' }), 'quiet');
  const say = line('message', 'warning');
  say.setAttribute('role', 'status');
  const events = element('ul', { className: 'events' });
  const ship = keyed(button(seaWords.backToShip, () => show('sea'), 'quiet'), 'back');
  const ashore = () => show(ashoreScreen(state) ?? 'port');
  const back = button(seaWords.backToPort, ashore, 'quiet');
  const ledger = keyed(button(seaWords.ledger, () => trip.openLedger(ledger, LEDGER_WORDS.backToChart), 'quiet'), 'ledger');
  const calendar = keyed(button('Wind calendar', () => openCalendar(), 'quiet'), 'calendar');
  const favours = keyed(button('Favors', () => openFavours(), 'quiet'), 'favours');
  const save = keyed(button('Save', () => openSave(), 'quiet'), 'save');
  const load = keyed(button('Load', () => openLoad(), 'quiet'), 'load');
  const help = keyed(button('Help', () => openHelp(root, app), 'quiet'), 'help');
  const problem = line('save-problem', 'warning');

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
    // Follow the ship, with its long cap, takes the wider share of a row beside Pause.
    element('div', { className: 'row follow' }, follow, pause),
    element('div', { className: 'row' }, watch, ...speeds),
    element('div', { className: 'row' }, ledger, calendar),
    element('div', { className: 'row four' }, save, load, favours, help),
    problem,
    proposalText,
    element('div', { className: 'row' }, accept, cancel),
    drop,
    say,
    events,
    element('div', { className: 'row foot' }, ship, back),
  );
  const screen = element('div', { className: 'chart-screen' }, map, panel);
  root.append(screen);

  function pressed(control: HTMLButtonElement, on: boolean, label: string): void {
    control.setAttribute('aria-pressed', String(on));
    // A mark in the words, so that what is chosen is not told by colour alone.
    // The key's cap, if it has one, stays.
    control.replaceChildren(on ? `✓ ${label}` : label, ...control.querySelectorAll('.key-cap'));
  }

  function refreshProposal(): void {
    const lines = trip.proposalLines();
    proposalText.replaceChildren(...lines);
    accept.hidden = cancel.hidden = lines.length === 0;
  }

  function refresh(): void {
    const day = dayNumber(state, world);
    const proposal = trip.proposal();
    date.textContent = dateWords(world, day);
    const here = settlementHere(world, state);
    back.textContent = here === undefined ? seaWords.backToPort : backToWords(here.name);
    let short: string | null = null;
    if (!underWay() && here !== undefined) where.textContent = atWords(here.name);
    else if (!underWay()) where.textContent = `In port at ${portName(world, state.place.kind === 'port' ? state.place.port : null)}`;
    else if (state.heading !== null) where.textContent = `At sea, holding ${headingWords(state.heading.degrees)}`;
    else if (state.course === null) where.textContent = 'At sea, no course';
    else {
      const to = boundName(world, state.course) ?? 'a point at sea';
      const { days, worst, short: stores } = trip.onCourse()!;
      where.textContent = `At sea, bound for ${to}: about ${dayWords(shownVoyageDays(days))} by the usual winds${chartWorstWords(world, days, worst)}`;
      short = stores;
    }
    over.textContent = underWay() && careerOver(world, state) ? overAtSeaWords(world.career.careerLastYear) : '';
    shortOnCourse.textContent = short ?? '';
    shortOnCourse.hidden = short === null;
    const wind = windAt(world, state.seed, shipPosition(world, state), timeInDays(world, state));
    windText.textContent = windWords(wind);
    windArrow.style.transform = `rotate(${wind.toward}deg)`;
    windArrow.hidden = wind.name === 'calm';

    const nextKm = nextStepKm(world, state);
    speedValue.textContent = underWay() && nextKm !== null ? `${Math.round(nextKm * config.stepsPerDay)} km a day` : '—';
    storesValue.textContent = storesDaysWords(Math.min(foodDays(world, state), waterDays(world, state)), state.food, state.water);
    const type = shipType(world, state.ship);
    // The want of crew is said once, under the speed: the number aboard is plain.
    crewShort.hidden = crewSpeedLoss(world, state.ship) <= 0;
    crewShort.textContent = crewShort.hidden ? '' : `⚠ ${shortOfCrewAtSeaWords(state.ship.crew, type.crewNeeded, crewSlowing(world, state))}`;
    // While the line under the speed gives the crew and the number needed, the row gives only the rest.
    const toldAbove = !crewShort.hidden;
    crewValue.textContent = String(state.ship.crew);
    crewValue.hidden = toldAbove;
    crewBounds.textContent = toldAbove ? crewRoomWords(type.crewMaximum) : crewBoundsWords(type.crewNeeded, type.crewMaximum);
    crewBounds.classList.toggle('in-row', toldAbove);
    const wornHull = hullWorn(world, state.ship);
    hullValue.textContent = `${wornHull ? '⚠ ' : ''}${Math.round((100 * state.ship.hull) / type.sturdiness)}%`;
    hullValue.classList.toggle('warning', wornHull);
    // Once the career is over there is no mending to speak of.
    worn.textContent = wornHull && !careerOver(world, state) ? `⚠ ${wornHullWords}` : '';
    worn.hidden = worn.textContent === '';
    silverValue.textContent = silverWords(state.silver);
    owed.textContent = owedWords(state.owed);
    owed.hidden = state.owed === 0;

    const { paused } = app.clock;
    pressed(pause, paused, paused ? 'Paused' : 'Pause');
    trip.showSpeeds(speeds, watch, (control, on, setting) => pressed(control, on, `${setting}×`));
    pressed(follow, following, 'Follow the ship');
    drop.hidden = state.course === null && state.heading === null;
    back.hidden = underWay();
    say.textContent = trip.message();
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
    if (proposal && (state.course !== null || state.heading !== null)) where.hidden = shortOnCourse.hidden = drop.hidden = true;
    else where.hidden = false;
    // The panel never scrolls: the oldest news goes until the rest fits.
    while (events.firstElementChild && panel.scrollHeight > panel.clientHeight) events.firstElementChild.remove();
  }

  // --- What the player does ---

  function setFollowing(to: boolean): void {
    following = to;
    refresh();
  }

  function propose(destination: Parameters<typeof trip.propose>[0]): void {
    trip.propose(destination);
    // Only a click on the map proposes a course here.
    if (trip.proposal()) focusCard(accept, false);
  }

  function openCalendar(): void {
    trip.openCover(calendar, calendarView(world, state), 'Back to the chart');
  }

  function openFavours(): void {
    trip.openCover(favours, favoursView(world, state), 'Back to the chart', undefined, 'look-quiet');
  }

  function openSave(): void {
    const view = saveView(app);
    trip.openCover(save, element('div', { className: 'covered' }, element('h2', { text: 'Save' }), view.element), 'Back to the chart', view.ready);
  }

  function openLoad(): void {
    const view = loadView(app, root, show);
    trip.openCover(load, element('div', { className: 'covered' }, element('h2', { text: 'Load' }), view.element), 'Back to the chart', view.ready);
  }

  // --- The clock and the picture ---

  function centred(view: View, on: Position): View {
    const centre = unproject(view, { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 });
    return { ppd: view.ppd, lon0: view.lon0 + on.longitude - centre.longitude, latTop: view.latTop + on.latitude - centre.latitude };
  }

  function onFrame(elapsed: number): void {
    if (trip.tick(elapsed, screen.inert)) return;
    if (following) chart.followTo(centred(chart.view(), trip.drawnShip().position));
  }

  function onClick(at: Pixel): void {
    const view = chart.view();
    const sighted = knownSettlements(world, state).map((entry) => entry.id);
    const port = townAt(measure, world, view, at, sighted);
    if (port !== null) return propose({ kind: 'port', port });
    const settlement = settlementAt(measure, world, view, at, sighted);
    propose(settlement === null ? { kind: 'sea', position: unproject(view, at) } : { kind: 'settlement', settlement });
  }

  const known = (at: Position) => inSight(world, state, at) || positionSeen(world, state, at);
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
    fog: () => ({ seen: state.seen, ship: trip.drawnShip().position }),
    paint: (context, view, coast) => {
      const drawnShip = trip.drawnShip();
      const { course } = state;
      const proposal = trip.proposal();
      let left: Position[] | null = null;
      if (course) {
        // The points not yet passed, after the ship itself.
        let along = 0;
        const ahead = course.points.findIndex((point, i) => {
          if (i > 0) along += distanceKm(course.points[i - 1]!, point);
          return along > drawnShip.sailed;
        });
        left = [drawnShip.position, ...course.points.slice(ahead === -1 ? course.points.length - 1 : ahead)];
      }
      drawn = paintScene(context, world, coast, view, {
        seed: state.seed,
        day: dayNumber(state, world),
        ship: drawnShip,
        mooredAt: course !== null || state.place.kind === 'sea' ? null
          : state.place.kind === 'port' ? state.place.port : state.place.settlement,
        settlements: knownSettlements(world, state).map((entry) => entry.id),
        course: left,
        proposal: proposal?.estimate.ok ? proposal.estimate.route.points : null,
        windShown: known,
        known,
        // Reefs found stay marked on the chart.
        reefs: knownReefs(world, state).map((reef) => ({ ...reef, washed: !inSight(world, state, reefPosition(reef)) })),
        heading: state.heading ? [drawnShip.position, pointOnHeading(drawnShip.position, state.heading, 100)] : null,
        // Sails and squalls in sight, by the same marks as the sailing view, with no words.
        things: trip.marks(trip.things()),
      });
    },
  });

  // --- Keys ---

  const isKey = (keys: readonly string[], event: KeyboardEvent) => keys.includes(event.key);

  const listening = new AbortController();
  const { signal } = listening;
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const space = event.key === ' ';
    if (space && spaceIsTheControls(event)) return;
    const setting = config.speedSettings[(GAME_KEYS.speeds as readonly string[]).indexOf(event.key)];
    if (isKey(GAME_KEYS.pause, event)) trip.setPaused(!app.clock.paused);
    else if (setting !== undefined) trip.setSpeed(setting);
    // Escape closes a course card first, and with none open goes back to the ship.
    else if (isKey(GAME_KEYS.back, event)) {
      if (trip.proposal() === null) show('sea');
      else trip.cancel();
    }
    // A focused button takes its own Enter.
    else if (isKey(GAME_KEYS.sail, event) && !(event.target instanceof HTMLButtonElement)) trip.accept();
    else return;
    event.preventDefault();
  }, { signal });
  // A Space that was the clock's presses nothing when it comes up.
  window.addEventListener('keyup', (event) => {
    if (event.key === ' ' && !spaceIsTheControls(event)) event.preventDefault();
  }, { signal });
  leaveFocusOnClick(screen);

  setHandle({
    app, world, chart, trip, drawn: () => drawn, following: () => following, covered: () => screen.inert, refresh,
  });
  refresh();
  const stopListening = app.onSaveProblem(refresh);

  return () => {
    stopListening();
    delete window.monsoonChart;
    trip.leave();
    listening.abort();
    chart.destroy();
    screen.remove();
  };
};

