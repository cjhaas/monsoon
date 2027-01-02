import type { Screen } from '../app.ts';
import { element } from '../dom.ts';
import { saveView } from '../save-views.ts';
import { inPort } from './in-port.ts';

export const saveScreen: Screen = (root, app, show) => {
  const view = saveView(app);
  const screen = inPort(root, app, show, element('h2', { text: 'Save' }), view.element);
  screen.back.focus();
  void view.ready.then((first) => {
    if (document.activeElement === screen.back) first?.focus();
  });
  return screen.clear;
};
