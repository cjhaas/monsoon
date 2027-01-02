import type { App, Screen, ScreenName, Show } from './app.ts';
import { audienceScreen } from './screens/audience.ts';
import { calendarScreen } from './screens/calendar.ts';
import { chartScreen } from './screens/chart.ts';
import { favoursScreen } from './screens/favours.ts';
import { ledgerScreen } from './screens/ledger.ts';
import { loadScreen } from './screens/load.ts';
import { marketScreen } from './screens/market.ts';
import { newGameScreen } from './screens/new-game.ts';
import { portScreen } from './screens/port.ts';
import { propertyScreen } from './screens/property.ts';
import { retireScreen } from './screens/retire.ts';
import { saveScreen } from './screens/save.ts';
import { seaScreen } from './screens/sea.ts';
import { shipyardScreen } from './screens/shipyard.ts';
import { summaryScreen } from './screens/summary.ts';
import { tavernScreen } from './screens/tavern.ts';
import { titleScreen } from './screens/title.ts';
import { waitScreen } from './screens/wait.ts';

const SCREENS: Record<ScreenName, Screen> = {
  title: titleScreen,
  newGame: newGameScreen,
  load: loadScreen,
  port: portScreen,
  market: marketScreen,
  tavern: tavernScreen,
  shipyard: shipyardScreen,
  wait: waitScreen,
  calendar: calendarScreen,
  ledger: ledgerScreen,
  chart: chartScreen,
  sea: seaScreen,
  save: saveScreen,
  audience: audienceScreen,
  favours: favoursScreen,
  property: propertyScreen,
  retire: retireScreen,
  summary: summaryScreen,
};

/** One screen at a time on the root. */
export function screenSwitcher(root: HTMLElement, app: App): Show {
  let clear: (() => void) | undefined;
  const show: Show = (name) => {
    clear?.();
    root.dataset['screen'] = name;
    clear = SCREENS[name](root, app, show);
  };
  return show;
}
