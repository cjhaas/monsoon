import type { Screen } from '../app.ts';
import { calendarView } from '../calendar-view.ts';
import { inPort } from './in-port.ts';

export const calendarScreen: Screen = (root, app, show) => {
  const screen = inPort(root, show, calendarView(app.world, app.state!));
  screen.back.focus();
  return screen.clear;
};
