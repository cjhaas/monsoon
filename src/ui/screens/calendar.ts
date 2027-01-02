import type { Screen } from '../app.ts';
import { calendarView } from '../calendar-view.ts';
import { keyed } from '../button-keys.ts';
import { inPort } from './in-port.ts';

export const calendarScreen: Screen = (root, app, show) => {
  const screen = inPort(root, app, show, calendarView(app.world, app.state!));
  keyed(screen.back, 'back');
  screen.back.focus();
  return screen.clear;
};
