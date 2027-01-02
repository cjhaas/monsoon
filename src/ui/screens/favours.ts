import type { Screen } from '../app.ts';
import { HELP_BUTTON } from '../audience-words.ts';
import { button, element } from '../dom.ts';
import { favoursView } from '../favours-view.ts';
import { keyed } from '../button-keys.ts';
import { openHelp } from '../help.ts';
import { inPort } from './in-port.ts';

export const favoursScreen: Screen = (root, app, show) => {
  const screen = inPort(root, app, show, favoursView(app.world, app.state!));
  const help = keyed(button(HELP_BUTTON, () => openHelp(root, app), 'look-quiet'), 'help');
  const foot = element('div', { className: 'row foot' });
  screen.back.before(foot);
  screen.back.className = 'look-quiet';
  keyed(screen.back, 'back');
  foot.append(screen.back, help);
  screen.back.focus();
  return screen.clear;
};
