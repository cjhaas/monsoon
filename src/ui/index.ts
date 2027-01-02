import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/500-italic.css';
import '@fontsource/eb-garamond/600.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import './tokens.css';
import './screens.css';
import type { MonsoonApi } from '../shell/api.ts';
import { newGame, type GameState, type World } from '../sim/index.ts';
import type { ScreenName } from './app.ts';
import { createBrowserApi } from '../shell/browser-api.ts';
import { DATA } from './data.ts';
import { loadWorld } from './load-world.ts';
import { fitStage } from './scale.ts';
import { chooseSeed } from './seed.ts';
import { runSmoke } from './smoke.ts';
import { listenForButtonKeys } from './button-keys.ts';
import { GAME_KEYS, openHelp } from './help.ts';
import { dataErrorScreen } from './screens/data-error.ts';
import { partsSheet } from './screens/parts-sheet.ts';
import { createApp } from './session.ts';
import { screenSwitcher } from './show.ts';

declare global {
  interface Window {
    /** Set by Electron's preload, or else by the page to the browser stand-in. */
    monsoon?: MonsoonApi;
    /** Only with `?debug=1`, for tests. */
    monsoonGame?: {
      /** A copy of the game, or null at the title. */
      state(): GameState | null;
      /** Jumps a game not yet sailed to another day, and draws the screen again. */
      setDay(day: number): void;
      setHull(points: number): void;
      /** This ship is sold in the present port too, to show a yard with two for sale. */
      sellHere(ship: string): void;
      /** Every write of a save fails with this reason, or null to write again. */
      failSaves(reason: string | null): void;
    };
  }
}

const stage = document.getElementById('stage')!;

function fit(): void {
  const { scale, left, top } = fitStage(window.innerWidth, window.innerHeight);
  stage.style.transform = `translate(${left}px, ${top}px) scale(${scale})`;
}
window.addEventListener('resize', fit);
fit();

function nothingAppears(of: World): World {
  const { trader, pirates, squall } = of.meetings;
  const none = { coastChance: 0, openChance: 0 };
  return {
    ...of,
    reefs: [],
    meetings: { ...of.meetings, trader: { ...trader, ...none }, pirates: { ...pirates, ...none }, squall: { ...squall, ...none } },
  };
}

const built = loadWorld(DATA);
if (built.ok) {
  const asked = new URLSearchParams(window.location.search);
  const debug = asked.get('debug') === '1';
  // `&calm=1`, with `debug=1`: nothing appears at sea and there are no reefs, for tests that time or follow a voyage.
  const world = debug && asked.get('calm') === '1' ? nothingAppears(built.world) : built.world;
  // In a plain browser the stand-in takes the preload object's place, under the same name.
  const host = (window.monsoon ??= createBrowserApi(window.localStorage, world.config.saveVersionsKept));
  const app = createApp(world, host, debug);
  const show = screenSwitcher(stage, app);
  host.onCloseAsked?.(() => void app.beforeClose().then(() => host.closeReady?.()));
  // Ahead of every screen and cover, so that F1 is heard whatever is on top.
  window.addEventListener('keydown', (event) => {
    // With Ctrl, Alt or Meta held, a function key is not the game's.
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    // The game's function keys are never the browser's: F5 would load the page again.
    const ours: readonly string[] = [...GAME_KEYS.save, ...GAME_KEYS.load];
    if (ours.includes(event.key)) event.preventDefault();
    if (!(GAME_KEYS.help as readonly string[]).includes(event.key)) return;
    event.preventDefault();
    openHelp(stage, app);
  }, { capture: true });
  // Before any screen listens, so that a button's key is heard the same way on each.
  listenForButtonKeys(stage);
  if (app.debug) {
    window.monsoonGame = {
      state: () => structuredClone(app.state),
      setDay(day) {
        app.state!.step = day * world.config.stepsPerDay;
        show(stage.dataset['screen'] as ScreenName);
      },
      setHull(points) {
        app.state!.ship.hull = points;
        show(stage.dataset['screen'] as ScreenName);
      },
      sellHere(ship) {
        const place = app.state!.place;
        if (place.kind !== 'port') throw new Error('Ships are sold only in port.');
        world.ships.find((entry) => entry.id === ship)!.soldAt.push(place.port);
        show(stage.dataset['screen'] as ScreenName);
      },
      failSaves: (reason) => app.failSaves(reason),
    };
  }
  // `?screen=chart` (with `&view=whole` or `close`) or the name of a screen of the port goes
  // straight there in a new game, for tests; `&port=` says where it starts.
  const screens = ['chart', 'sea', 'port', 'market', 'tavern', 'shipyard', 'wait', 'calendar', 'ledger', 'save', 'load', 'audience', 'favours'] as const;
  const screen = screens.find((name) => name === asked.get('screen'));
  const made = screen ? newGame(world, chooseSeed(window.location.search), asked.get('port') ?? undefined) : null;
  // The sheet of shared parts is no part of the game: only a test, with `debug=1`, sees it.
  if (app.debug && asked.get('screen') === 'parts') {
    partsSheet(stage, Number(asked.get('page') ?? 1));
  } else if (made?.ok) {
    app.begin(made.state);
    const { longitude, latitude, pixelsPerDegree } = world.chart.closeView;
    if (asked.get('view') === 'close') app.chartView = { lon0: longitude, latTop: latitude, ppd: pixelsPerDegree };
    show(screen!);
  } else {
    show('title');
  }
  if (host.smoke) void runSmoke(app, show, host);
} else {
  dataErrorScreen(stage, built.problems);
  window.monsoon?.smoke?.step('load data', false, built.problems.join('; '));
  window.monsoon?.smoke?.finish();
}
