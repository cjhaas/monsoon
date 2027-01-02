// The sailing view: the sea close up round the ship, with the instruments on a rail along the
// bottom. The captain steers by clicking the water, or makes for a city by its name. What it
// shares with the planning chart is in voyage.ts. The game is changed only through app.act.

import { createChart } from '../../chart/chart.ts';
import { SHIP_ART } from '../../chart/ship-art.ts';
import { sailsOf, sideOf, type Side } from '../../chart/ship-look.ts';
import { paintScene, settlementHuts, townHouses, type Drawn } from '../../chart/scene.ts';
import { project, unproject, type Pixel, type View } from '../../chart/view.ts';
import {
  careerOver, crewSlowing, crewSpeedLoss, dayNumber, daysOut, distanceKm, EARTH_RADIUS_KM, foodDays, inSight, isSea, nextStepKm, positionSeen,
  type GameState,
  shipPosition, shipType, slowArc, tileAt, timeInDays, waterDays, windAt, hullWorn, knownSettlements, settlementHere,
  caughtQuote, knownReefs, reefPosition,
  type Place, type Position, type Seen,
} from '../../sim/index.ts';
import { ashoreScreen, type Screen } from '../app.ts';
import { keyed } from '../button-keys.ts';
import { calendarView } from '../calendar-view.ts';
import { focusCard, leaveFocusOnClick, spaceIsTheControls } from '../clock-keys.ts';
import { overAtSeaWords } from '../career-words.ts';
import { setHandle } from '../chart-debug.ts';
import { compassView } from '../compass-view.ts';
import { button, element } from '../dom.ts';
import { favoursView } from '../favours-view.ts';
import { GAME_KEYS, openHelp } from '../help.ts';
import {
  dayWords, daysOutWords, hullShareWords, inPortWords, kmADayWords, makeForWords, railHeadingWords, seaWords, shortOfCrewAtSeaWords,
  slowArcWords, speedSettingWords, steerWords, warningWords, windWords, storesDaysWords,
} from '../sailing-words.ts';
import { placeName, type Rect } from '../name-place.ts';
import { loadView, saveView } from '../save-views.ts';
import { chartBearing, headingTo, pointOnHeading } from '../steering.ts';
import { voyage } from '../voyage.ts';
import {
  caughtDaysWords, caughtWords, goodsWords, payWords, reefWords, thingWords, watchWords,
} from '../meetings-words.ts';
import { atWords, backToWords } from '../settlement-words.ts';
import { boundName, dateWords, owedWords, portName } from '../words.ts';

/** The stage pixels of the map: the stage above the rail. */
export const SEA_SIZE = { width: 1920, height: 976 };

/** Nearer to the ship than this, in kilometers, a click names no heading. */
const AT_SHIP_KM = 0.5;
/** The side each game's sails were last on. Not saved: a game loaded starts from the plain rule. */
const lastSide = new WeakMap<GameState, Side>();
/** Room left round the button plate for a wind mark, which reaches so far from where it stands. */
const MARK_REACH = 60;
/** Room left between the steering label and what is said of a thing. */
const STEER_GAP = 4;

/** The heading last held in each game, from which a ship hove to is turned. */
const lastHeading = new WeakMap<GameState, number>();

export const seaScreen: Screen = (root, app, show) => {
  const { world } = app;
  const state = app.state!;
  const { config } = world;
  const trip = voyage({ root, app, show, view: 'sea', refresh: () => refresh() });
  const underWay = () => trip.underWay();

  /** Stage pixels to a degree, so that the eye's reach is the circle of the data. */
  const ppd = world.chart.sailingView.sightRadiusPixels / ((world.sailing.sightKm / EARTH_RADIUS_KM) * (180 / Math.PI));
  const around = (on: Position): View =>
    ({ ppd, lon0: on.longitude - SEA_SIZE.width / 2 / ppd, latTop: on.latitude + SEA_SIZE.height / 2 / ppd });

  let drawn: Drawn | null = null;
  let pointer: Pixel | null = null;
  // The line to the pointer fades once the pointer has lain still, and after an arrow key
  // steers it stays away until the pointer next moves.
  let still = 0;
  let steeredByKeys = false;
  let strength = 0;
  const fading = world.chart.sailingView;
  const noMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function fade(elapsed: number): void {
    still += elapsed;
    const wanted = pointer !== null && !steeredByKeys && still < fading.pointerLineFadeMs ? 1 : 0;
    const step = noMotion.matches ? 1 : elapsed / fading.pointerLineFadeTakesMs;
    strength = wanted === 1 ? Math.min(1, strength + step) : Math.max(0, strength - step);
  }

  const map = element('div', { className: 'chart-map sea-map' });

  // --- Over the map ---

  const places = element('div', { className: 'sea-places' });
  const named = [
    ...world.ports.map((port) => ({ ...port, destination: { kind: 'port', port: port.id } as const })),
    ...world.settlements.map((entry) => ({ ...entry, destination: { kind: 'settlement', settlement: entry.id } as const })),
  ];
  // By id: no settlement shares one with a port.
  const cities = new Map(named.map(({ id, name, destination }) => {
    const small = destination.kind === 'settlement';
    // A click with no count of presses came from the keys.
    const make = button('', (event) => propose(destination, event.detail === 0), small ? 'sea-city sea-settlement' : 'sea-city');
    make.append(
      element('span', { className: 'sea-city-name', text: name }),
      element('span', { className: 'sea-make', text: makeForWords(name) }),
    );
    make.setAttribute('aria-label', makeForWords(name));
    make.dataset[destination.kind] = id;
    // A settlement is named only once it has been sighted.
    make.hidden = small;
    places.append(make);
    return [id, make];
  }));

  const steerLabel = element('p', { className: 'sea-steer', id: 'steer-label' });
  const atShip = element('p', { className: 'sea-at-ship', id: 'ship-news' });
  const notice = element('p', { className: 'sea-notice', id: 'notice' });
  notice.setAttribute('role', 'status');
  const atPlace = element('p', { className: 'sea-at-ship', id: 'place-news' });
  atPlace.setAttribute('role', 'status');

  const small = (text: string, onClick: () => void) => button(text, onClick, 'quiet small');
  const covered = (title: string, content: HTMLElement) =>
    element('div', { className: 'covered' }, element('h2', { text: title }), content);
  const BACK = seaWords.backToShip;
  const chartButton = small(seaWords.chart, () => show('chart'));
  const ledger = small(seaWords.ledger, () => trip.openLedger(ledger, BACK));
  const calendar = small(seaWords.windCalendar, () => trip.openCover(calendar, calendarView(world, state), BACK));
  const favours = small(seaWords.favours, () => trip.openCover(favours, favoursView(world, state), BACK, undefined, 'look-quiet'));
  const save = small(seaWords.save, () => {
    const view = saveView(app);
    trip.openCover(save, covered(seaWords.save, view.element), BACK, view.ready);
  });
  const load = small(seaWords.load, () => {
    const view = loadView(app, root, show);
    trip.openCover(load, covered(seaWords.load, view.element), BACK, view.ready);
  });
  const help = small(seaWords.help, () => openHelp(root, app));
  // Where the ship lies, the way back is to that place.
  const ashore = () => show(ashoreScreen(state) ?? 'port');
  const back = small(seaWords.backToPort, ashore);
  const problem = element('p', { className: 'warning', id: 'save-problem' });
  keyed(ledger, 'ledger');
  keyed(calendar, 'calendar');
  keyed(favours, 'favours');
  keyed(save, 'save');
  keyed(load, 'load');
  keyed(help, 'help');
  const buttons = element('div', { className: 'sea-buttons' }, chartButton, ledger, calendar, favours, save, load, help, back);
  const top = element('div', { className: 'sea-top' }, buttons, problem);

  const proposalText = element('div', { id: 'proposal' });
  const accept = button(seaWords.sail, () => trip.accept(), 'small');
  const cancel = button(seaWords.cancel, () => trip.cancel(), 'quiet small');
  const card = element('section', { className: 'sea-card' }, proposalText, element('div', { className: 'row' }, accept, cancel));
  card.setAttribute('aria-label', seaWords.courseProposed);

  // --- What is said beside things on the water, and the card when pirates are alongside ---

  const thingLayer = element('div', { className: 'sea-things' });
  const words = new Map<string, HTMLElement>();
  const goodName = (id: string) => world.goods.find((good) => good.id === id)!.name.toLowerCase();

  const answerButton = (id: string, type: 'payPirates' | 'giveCargo', key: 'payPirates' | 'giveCargo' | 'goOn') => {
    const label = element('span');
    const made = button('', () => trip.answer(type), 'small');
    made.id = id;
    made.append(label);
    keyed(made, key);
    return { made, label };
  };
  const pay = answerButton('pay-pirates', 'payPirates', 'payPirates');
  const give = answerButton('give-cargo', 'giveCargo', 'giveCargo');
  const goOn = answerButton('go-on', 'payPirates', 'goOn');
  const givenGoods = element('p', { id: 'cargo-given' });
  const caughtDays = element('p', { id: 'caught-days' });
  const neither = element('p', { id: 'caught-neither', text: caughtWords.neither });
  const giveRow = element('div', { className: 'caught-answer' }, give.made, givenGoods);
  const caughtCard = element(
    'section', { className: 'sea-card caught-card', id: 'caught-card' },
    element('h2', { text: caughtWords.title }), caughtDays, neither,
    element('div', { className: 'caught-answers' }, element('div', { className: 'caught-answer' }, pay.made), giveRow,
      element('div', { className: 'caught-answer' }, goOn.made)),
  );
  caughtCard.setAttribute('role', 'alertdialog');
  caughtCard.setAttribute('aria-label', caughtWords.title);
  caughtCard.hidden = true;

  function refreshCaught(): void {
    const quote = caughtQuote(world, state);
    caughtCard.hidden = quote === null;
    // Off the page while no pirates are alongside, so that its words are not there to be read.
    if (quote === null) caughtCard.remove();
    else if (!caughtCard.isConnected) screen.insertBefore(caughtCard, rail);
    // Nothing else on the screen acts while the card is up.
    for (const each of [map, places, top, rail]) each.inert = quote !== null;
    if (quote === null) return;
    caughtDays.textContent = caughtDaysWords(quote.days);
    neither.hidden = !quote.neither;
    pay.made.parentElement!.hidden = !quote.canPay;
    pay.label.textContent = payWords(quote.silver);
    giveRow.hidden = !quote.canGive;
    give.label.textContent = caughtWords.give;
    givenGoods.textContent = goodsWords(quote.cargo, goodName);
    goOn.made.parentElement!.hidden = !quote.neither;
    goOn.label.textContent = caughtWords.goOn;
  }

  // --- The rail ---

  const cell = (name: string, id: string, className = '') => {
    const figure = element('p', { id, className: 'rail-figure' });
    const made = element('div', { className: `rail-cell ${className}` }, element('p', { className: 'caps-label', text: name }), figure);
    return { made, figure };
  };
  const date = element('p', { id: 'date', className: 'rail-figure' });
  const out = element('p', { id: 'days-out', className: 'rail-note' });
  const dateCell = element('div', { className: 'rail-cell' }, date, out);
  const compass = compassView(88);
  const heading = cell(seaWords.heading, 'heading');
  const wind = cell(seaWords.wind, 'wind', 'rail-wind');
  const arcNote = element('p', { id: 'arc-note', className: 'rail-note', text: slowArcWords });
  wind.made.append(arcNote);
  const speed = cell(seaWords.speed, 'speed');
  const crewShort = element('p', { id: 'crew-short', className: 'rail-note warning' });
  speed.made.append(crewShort);
  const stores = cell(seaWords.stores, 'food');
  const hull = cell(seaWords.hull, 'hull');
  const heave = button(seaWords.heaveTo, () => trip.send({ type: 'clearCourse' }), 'quiet small');
  const pause = button(seaWords.pause, () => trip.setPaused(!app.clock.paused), 'quiet small');
  const speeds = config.speedSettings.map((setting) => button(speedSettingWords(setting), () => trip.setSpeed(setting), 'quiet small'));
  const watch = element('p', { id: 'watch', className: 'rail-note warning', text: watchWords });
  const rail = element(
    'div',
    { className: 'rail' },
    dateCell,
    element('div', { className: 'rail-rule' }),
    element('div', { className: 'rail-compass-cell' }, compass.element, heading.made),
    wind.made,
    speed.made,
    element('div', { className: 'rail-rule' }),
    stores.made,
    hull.made,
    element('div', { className: 'rail-clock' }, watch, heave, pause, ...speeds),
  );

  const screen = element(
    'div', { className: 'sea-screen' }, map, places, steerLabel, thingLayer, atShip, atPlace, notice, top, card, rail);
  root.append(screen);

  function pressed(control: HTMLButtonElement, on: boolean, label: string): void {
    control.setAttribute('aria-pressed', String(on));
    control.textContent = label;
  }

  function newsShowing() {
    const news = app.notice;
    // It stays until the next, or until the ship has sailed a day.
    return news !== null && state.step - news.step < config.stepsPerDay ? news : null;
  }

  // What lies over the map, where no city's name may go; reckoned again after anything changes.
  let lying: Rect[] | null = null;

  function refresh(): void {
    lying = null;
    const present = presentHeading();
    if (present !== undefined) lastHeading.set(state, present);
    const day = dayNumber(state, world);
    date.textContent = dateWords(world, day);
    const gone = daysOut(state, world);
    const here = settlementHere(world, state);
    out.textContent = state.place.kind === 'port' && !underWay()
      ? inPortWords(portName(world, state.place.port))
      : here !== undefined && !underWay() ? atWords(here.name)
        : gone === null ? '' : daysOutWords(gone.day, portName(world, gone.port));
    out.hidden = out.textContent === '';

    const course = state.course;
    const bearing = course !== null
      ? trip.drawnShip().heading
      : state.heading?.degrees ?? null;
    const bound = course ? boundName(world, course) ?? seaWords.aPointAtSea : null;
    heading.figure.textContent = railHeadingWords(bearing, bound);
    const blowing = windAt(world, state.seed, shipPosition(world, state), timeInDays(world, state));
    const arc = slowArc(world, state.ship, blowing, world.chart.sailingView.slowArcShare);
    compass.show(bearing, blowing, arc);
    wind.figure.textContent = windWords(blowing);
    arcNote.hidden = arc === null;

    const nextKm = nextStepKm(world, state);
    speed.figure.textContent = underWay() && nextKm !== null ? kmADayWords(nextKm * config.stepsPerDay) : seaWords.noSpeed;
    crewShort.hidden = crewSpeedLoss(world, state.ship) <= 0;
    crewShort.textContent = crewShort.hidden
      ? '' : warningWords(shortOfCrewAtSeaWords(
        state.ship.crew, shipType(world, state.ship).crewNeeded, crewSlowing(world, state)));
    const lasting = Math.min(foodDays(world, state), waterDays(world, state));
    const short = lasting < world.sailing.lowStoresDays || (trip.onCourse()?.short ?? null) !== null;
    const supply = storesDaysWords(lasting, state.food, state.water);
    stores.figure.textContent = short ? warningWords(supply) : supply;
    stores.figure.classList.toggle('warning', short);
    const type = shipType(world, state.ship);
    const worn = hullWorn(world, state.ship);
    const sound = hullShareWords(Math.round((100 * state.ship.hull) / type.sturdiness));
    hull.figure.textContent = worn ? warningWords(sound) : sound;
    hull.figure.classList.toggle('warning', worn);

    const { paused } = app.clock;
    pressed(pause, paused, paused ? seaWords.paused : seaWords.pause);
    trip.showSpeeds(speeds, watch, (control, on, setting) => pressed(control, on, speedSettingWords(setting)));
    refreshCaught();
    heave.hidden = state.course === null && state.heading === null;
    back.hidden = underWay();
    back.textContent = here === undefined ? seaWords.backToPort : backToWords(here.name);
    problem.textContent = app.saveProblem === null ? '' : warningWords(app.saveProblem);
    problem.title = app.saveProblem ?? '';

    const lines = trip.proposalLines();
    proposalText.replaceChildren(...lines);
    card.hidden = lines.length === 0 || !caughtCard.hidden;

    // News that has a place is written beside it, and only there.
    const news = newsShowing();
    // While the card is up it says that pirates are alongside.
    const placeless = news && !news.atShip && news.settlement === undefined && caughtCard.hidden ? news : null;
    notice.textContent = placeless?.text ?? '';
    notice.hidden = placeless === null;
    notice.classList.toggle('loss', placeless?.loss ?? false);
    atShip.textContent = news?.atShip ? news.text : '';
    atShip.hidden = atShip.textContent === '';
    atPlace.textContent = news?.settlement === undefined ? '' : news.text;
    atPlace.hidden = atPlace.textContent === '';
  }

  function propose(destination: Place, byKeys: boolean): void {
    trip.propose(destination);
    if (trip.proposal()) focusCard(accept, byKeys);
  }

  /** The place under a map pixel, if it is water and not where the ship lies. */
  function waterAt(view: View, at: Pixel): Position | null {
    const position = unproject(view, at);
    const { column, row } = tileAt(world.grid, position.longitude, position.latitude);
    return isSea(world.grid, column, row) && distanceKm(shipPosition(world, state), position) > AT_SHIP_KM ? position : null;
  }

  function onClick(at: Pixel): void {
    const to = waterAt(chart.view(), at);
    if (to === null) return;
    trip.cancel();
    trip.send({ type: 'steer', heading: headingTo(shipPosition(world, state), to) });
  }

  /** The heading she holds or her course lies on, or none with neither. */
  const presentHeading = () => (state.course !== null ? trip.drawnShip().heading : state.heading?.degrees);

  /** Turns the heading by one step: from the one held, or the last one, or the way she is drawn lying. */
  function turn(way: -1 | 1): void {
    const from = presentHeading() ?? lastHeading.get(state) ?? drawn?.pointing ?? 0;
    const heading = (((from + way * world.chart.sailingView.steerStepDegrees) % 360) + 360) % 360;
    // Kept even if refused, so that the next press turns further.
    lastHeading.set(state, heading);
    trip.send({ type: 'steer', heading });
  }

  // --- The picture ---

  const measure = element('canvas').getContext('2d')!;
  const known = (at: Position) => inSight(world, state, at) || positionSeen(world, state, at);
  /** Whether a wind mark here would run under the button plate, the first of what lies over the map. */
  const underPlate = ({ x, y }: Pixel) => {
    const plate = (lying ??= lyingOver())[0];
    return plate !== undefined && x > plate.x - MARK_REACH && x < plate.x + plate.width + MARK_REACH
      && y < plate.y + plate.height + MARK_REACH;
  };

  const box = (of: HTMLElement, x = of.offsetLeft, y = of.offsetTop): Rect =>
    ({ x, y, width: of.offsetWidth, height: of.offsetHeight });

  /** The button plate and a failed save's reason, the card, the notice and the news by the ship. */
  function lyingOver(): Rect[] {
    const plate = [buttons, problem].filter((each) => each.offsetWidth > 0)
      .map((each) => box(each, top.offsetLeft + each.offsetLeft, top.offsetTop + each.offsetTop));
    const rest = [
      ...(card.hidden ? [] : [box(card)]),
      ...(caughtCard.hidden ? [] : [box(caughtCard)]),
      // Centered on its place by the style sheet, which the offset does not say.
      ...(notice.hidden ? [] : [box(notice, notice.offsetLeft - notice.offsetWidth / 2)]),
      ...(atShip.hidden ? [] : [box(atShip)]),
    ];
    return [...plate, ...rest];
  }

  /** How wide a city's button is at its widest, when it reads "Make for". */
  const widths = new Map<string, number>();
  function widest(id: string, name: string): number {
    let width = widths.get(id);
    if (width === undefined) {
      const style = getComputedStyle(cities.get(id)!);
      measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      // The padding and border of the button.
      width = Math.ceil(measure.measureText(makeForWords(name)).width) + 26;
      if (document.fonts.status === 'loaded') widths.set(id, width);
    }
    return width;
  }

  let tall = 0;

  /** The words beside each thing and reef drawn: where they may go, nearest the mark. */
  function placeWords(seen: readonly Seen[], picture: Drawn, view: View): Rect[] {
    lying ??= lyingOver();
    const onScreen = ({ x, y }: Pixel) => x > 0 && y > 0 && x < SEA_SIZE.width && y < SEA_SIZE.height;
    const marks = [
      ...picture.things.map((drawnThing) => ({
        key: `thing-${drawnThing.id}`, look: drawnThing.look, at: drawnThing.at,
        text: thingWords(seen.find((each) => each.id === drawnThing.id)!),
        // Clear of the whole of a squall's patch, and of the drawing of a vessel.
        half: drawnThing.radius?.y ?? (drawnThing.look === 'pirates' ? 30 : 22),
      })),
      ...picture.reefs.map((reef) => ({
        key: `reef-${reef.id}`, look: 'reef', at: reef.at, text: reefWords, half: reef.radius.y,
      })),
    ].filter((mark) => onScreen(mark.at));
    const shown = new Set(marks.map((mark) => mark.key));
    for (const [key, made] of words) {
      if (shown.has(key)) continue;
      made.remove();
      words.delete(key);
    }
    const reach = SHIP_ART[state.ship.type]!.reach;
    const ship = { x: picture.ship.x - reach, y: picture.ship.y - reach, width: 2 * reach, height: 2 * reach };
    const bodies = marks.map((mark) => ({ x: mark.at.x - mark.half, y: mark.at.y - mark.half, width: 2 * mark.half, height: 2 * mark.half }));
    const taken: Rect[] = [];
    marks.forEach((mark, i) => {
      let made = words.get(mark.key);
      if (made === undefined) {
        made = element('p', { className: 'sea-thing' });
        made.dataset['look'] = mark.look;
        words.set(mark.key, made);
        thingLayer.append(made);
      }
      made.dataset['look'] = mark.look;
      if (made.textContent !== mark.text) made.textContent = mark.text;
      const at = placeName(bodies[i]!, { width: made.offsetWidth, height: made.offsetHeight }, 'right', SEA_SIZE,
        [...lying!, ship, ...bodies.filter((_, k) => k !== i), ...taken]);
      taken.push(at);
      made.style.left = `${at.x}px`;
      made.style.top = `${at.y}px`;
    });
    return [...taken, ...bodies];
  }

  /**
   * Where the steering label goes, from the pointer: below and right of it, or else whichever
   * side of it keeps clear of what is said of things, or above or below what is in the way.
   */
  function steerPlace(from: Pixel, width: number, height: number, said: readonly Rect[]): Pixel {
    const beside = [[18, 18], [-18 - width, 18], [18, -18 - height], [-18 - width, -18 - height]] as const;
    const past = said.flatMap((other) => [other.y + other.height + STEER_GAP, other.y - height - STEER_GAP])
      .flatMap((y) => [[18, y - from.y], [-18 - width, y - from.y]] as const)
      .sort(([, a], [, b]) => Math.abs(a) - Math.abs(b));
    const clear = ([x, y]: readonly [number, number]) => {
      const [left, top] = [from.x + x, from.y + y];
      return left >= 0 && top >= 0 && left + width <= SEA_SIZE.width && top + height <= SEA_SIZE.height
        && !said.some((other) => left < other.x + other.width + STEER_GAP && other.x < left + width + STEER_GAP
          && top < other.y + other.height + STEER_GAP && other.y < top + height + STEER_GAP);
    };
    const [x, y] = [...beside, ...past].find(clear) ?? beside[0];
    return { x, y };
  }

  function placeLabels(view: View, shipAt: Pixel, said: readonly Rect[]): void {
    const reach = SHIP_ART[state.ship.type]!.reach;
    atShip.style.left = `${shipAt.x + reach}px`;
    atShip.style.top = `${shipAt.y - 20}px`;
    lying ??= lyingOver();
    tall ||= [...cities.values()].find((each) => each.offsetHeight > 0)?.offsetHeight ?? 0;
    const ship = { x: shipAt.x - reach, y: shipAt.y - reach, width: 2 * reach, height: 2 * reach };
    const taken: Rect[] = [...said];
    const sighted = knownSettlements(world, state).map((entry) => entry.id);
    const small = settlementHuts(measure, world, view, sighted);
    // News of a settlement goes beside its huts, and the names keep clear of it and of all huts.
    const told = atPlace.hidden ? undefined : small.find((each) => each.id === app.notice?.settlement);
    if (told !== undefined) {
      const own = named.find((each) => each.id === told.id)!.labelSide;
      const size = { width: atPlace.offsetWidth, height: atPlace.offsetHeight };
      const at = placeName(told.houses, size, own === 'top' ? 'bottom' : 'top', SEA_SIZE, [...lying, ship]);
      atPlace.style.left = `${at.x}px`;
      atPlace.style.top = `${at.y}px`;
      taken.push(at);
    }
    // The cities first: a settlement's name keeps clear of theirs.
    for (const { id, houses } of [...townHouses(measure, world, view), ...small]) {
      const make = cities.get(id)!;
      const port = named.find((each) => each.id === id)!;
      const shown = houses.x + houses.width > 0 && houses.y + houses.height > 0
        && houses.x < SEA_SIZE.width && houses.y < SEA_SIZE.height;
      make.hidden = !shown;
      if (!shown) continue;
      const size = { width: widest(id, port.name), height: tall || 36 };
      const huts = small.filter((each) => each.id !== id).map((each) => each.houses);
      const at = placeName(houses, size, port.labelSide, SEA_SIZE, [...lying, ship, ...huts, ...taken]);
      taken.push(at);
      // Held by the edge nearest the houses, so that the shorter name lies against them too.
      const right = at.x + at.width <= houses.x;
      const left = at.x >= houses.x + houses.width;
      make.style.left = `${right ? at.x + at.width : left ? at.x : at.x + at.width / 2}px`;
      make.style.top = `${at.y}px`;
      make.style.transform = right ? 'translateX(-100%)' : left ? 'none' : 'translateX(-50%)';
    }
  }

  const chart = createChart(map, world, {
    view: around(shipPosition(world, state)),
    size: SEA_SIZE,
    fixed: true,
    measure: app.debug,
    onFrame(elapsed) {
      fade(elapsed);
      if (trip.tick(elapsed, screen.inert)) return;
      // News that has had its day is taken down, whether or not a step has passed.
      if ((!notice.hidden || !atShip.hidden || !atPlace.hidden) && newsShowing() === null) refresh();
      chart.followTo(around(trip.drawnShip().position));
    },
    onClick,
    onHover(at) {
      // Over the rail, the plate or a card the pointer has left the map: the line goes at once.
      if (at === null) strength = 0;
      else if (pointer === null || at.x !== pointer.x || at.y !== pointer.y) {
        still = 0;
        steeredByKeys = false;
      }
      pointer = at;
    },
    fog: () => ({ seen: state.seen, ship: trip.drawnShip().position }),
    paint(context, view, coast) {
      const ship = trip.drawnShip();
      const { course, heading: held } = state;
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
      const proposal = trip.proposal();
      const over = pointer && strength > 0 && !screen.inert && caughtCard.hidden ? waterAt(view, pointer) : null;
      const seen = trip.things();
      const wind = windAt(world, state.seed, ship.position, timeInDays(world, state));
      // The side follows the heading only while under way; hove to or moored, the sails stay.
      const sailing = course !== null || held !== null;
      const side = !sailing && lastSide.has(state) ? lastSide.get(state)!
        : sideOf(ship.heading, wind, world.chart.sailingView.sailSideMarginDegrees, lastSide.get(state));
      lastSide.set(state, side);
      drawn = paintScene(context, world, coast, view, {
        seed: state.seed,
        day: dayNumber(state, world),
        ship: { ...ship, heading: ship.pointing },
        mooredAt: null,
        settlements: knownSettlements(world, state).map((entry) => entry.id),
        reefs: knownReefs(world, state).map((reef) => ({ ...reef, washed: !inSight(world, state, reefPosition(reef)) })),
        things: trip.marks(seen),
        course: left,
        proposal: proposal?.estimate.ok ? proposal.estimate.route.points : null,
        size: SEA_SIZE,
        windShown: (at) => known(at) && !underPlate(project(view, at)),
        known,
        heading: held ? [ship.position, pointOnHeading(ship.position, held, 100)] : null,
        sailing: {
          ship: { type: state.ship.type, sails: sailsOf(world, state, ship.heading, wind), side },
          mooredAt: course !== null || state.place.kind === 'sea' ? null
            : state.place.kind === 'port' ? state.place.port : state.place.settlement,
          pointer: over ? pointer : null,
          pointerStrength: strength,
          endWords: seaWords.chartEnds,
        },
      });
      const said = placeWords(seen, drawn, view);
      placeLabels(view, drawn.ship, said);
      steerLabel.hidden = over === null;
      if (over) {
        steerLabel.style.opacity = String(strength);
        const degrees = headingTo(shipPosition(world, state), over);
        const words = steerWords(degrees);
        if (steerLabel.textContent !== words) steerLabel.textContent = words;
        const { x: dx, y: dy } = steerPlace(pointer!, steerLabel.offsetWidth, steerLabel.offsetHeight, said);
        steerLabel.style.left = `${pointer!.x + dx}px`;
        steerLabel.style.top = `${pointer!.y + dy}px`;
        steerLabel.dataset['heading'] = String(chartBearing(degrees, shipPosition(world, state).latitude));
      }
    },
  });
  steerLabel.hidden = true;

  // --- Keys ---

  const isKey = (keys: readonly string[], event: KeyboardEvent) => keys.includes(event.key);
  const listening = new AbortController();
  const { signal } = listening;
  window.addEventListener('keydown', (event) => {
    // The card's own buttons take their keys; nothing else acts while it is up.
    if (event.ctrlKey || event.altKey || event.metaKey || !caughtCard.hidden) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // Not behind a cover, over a course card's question, or in a box being typed in.
      if (screen.inert || trip.proposal() !== null || event.target instanceof HTMLInputElement) return;
      turn(event.key === 'ArrowLeft' ? -1 : 1);
      steeredByKeys = true;
      strength = 0;
      event.preventDefault();
      return;
    }
    const space = event.key === ' ';
    if (space && spaceIsTheControls(event)) return;
    const setting = config.speedSettings[(GAME_KEYS.speeds as readonly string[]).indexOf(event.key)];
    if (isKey(GAME_KEYS.pause, event)) trip.setPaused(!app.clock.paused);
    else if (setting !== undefined) trip.setSpeed(setting);
    else if (isKey(GAME_KEYS.back, event)) {
      if (trip.proposal() === null && !underWay()) ashore();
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
    app, world, chart, trip, drawn: () => drawn, following: () => true, covered: () => screen.inert, refresh,
  });

  // Said once as the view opens: what the rail has no place for.
  const opening = underWay() && careerOver(world, state)
    ? overAtSeaWords(world.career.careerLastYear)
    : state.owed > 0 ? owedWords(state.owed) : null;
  if (opening !== null) app.notice = { text: opening, loss: true, step: state.step, atShip: false };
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
