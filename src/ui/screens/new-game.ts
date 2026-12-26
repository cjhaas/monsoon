import { newGame } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, element, mount } from '../dom.ts';
import { BACK, BEGIN, CARD_LABELS, CHOOSE_PORT, NEW_GAME, portLines } from '../new-game-words.ts';
import { chooseSeed } from '../seed.ts';

export const newGameScreen: Screen = (root, app, show) => {
  const { world } = app;
  const choices = world.ports.map((port) => {
    const input = element('input');
    input.type = 'radio';
    input.name = 'port';
    input.value = port.id;
    input.checked = port.id === world.config.defaultStartPort;
    const name = element('span', { className: 'place-name', id: `choice-${port.id}`, text: port.name });
    const said = portLines(world, port.id);
    const rows = (['cheap', 'court', 'yard'] as const).map((row) => element('span', { className: 'port-row' },
      element('span', { className: 'caps-label', text: CARD_LABELS[row] }),
      element('span', { className: `port-${row}`, text: said[row] })));
    const lines = element('span', { className: 'port-lines', id: `about-${port.id}` },
      element('span', { className: 'port-lies', text: said.lies }),
      element('span', { className: 'port-rows' }, ...rows));
    // Named by the port alone: another port's line may speak of it.
    input.setAttribute('aria-labelledby', name.id);
    input.setAttribute('aria-describedby', lines.id);
    return element('label', { className: 'choice' }, input, element('span', { className: 'port-face' }, name, lines));
  });
  const ports = element('fieldset', {}, element('legend', { text: CHOOSE_PORT }), ...choices);
  const problem = element('p', { className: 'notice-line' });

  const begin = button(BEGIN, () => {
    const port = ports.querySelector<HTMLInputElement>('input:checked')?.value;
    const made = newGame(world, chooseSeed(window.location.search), port);
    if (!made.ok) {
      problem.textContent = made.reason;
      return;
    }
    app.begin(made.state);
    show('port');
  }, 'look-main');

  const clear = mount(
    root,
    element('h2', { text: NEW_GAME }),
    ports,
    problem,
    element('div', { className: 'row foot' }, button(BACK, () => show('title'), 'look-quiet'), begin),
  );
  ports.querySelector<HTMLInputElement>('input:checked')?.focus();
  const listening = new AbortController();
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    show('title');
  }, { signal: listening.signal });
  return () => {
    listening.abort();
    clear();
  };
};
