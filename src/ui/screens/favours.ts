import type { Screen } from '../app.ts';
import { button, element } from '../dom.ts';
import { favoursView } from '../favours-view.ts';
import { openHelp } from '../help.ts';
import { inPort } from './in-port.ts';

export const favoursScreen: Screen = (root, app, show) => {
  const screen = inPort(root, show, favoursView(app.world, app.state!));
  const help = button('Help (F1)', () => openHelp(root, app), 'quiet small');
  const foot = element('div', { className: 'row foot' });
  screen.back.before(foot);
  foot.append(screen.back, help);
  screen.back.focus();
  return screen.clear;
};
