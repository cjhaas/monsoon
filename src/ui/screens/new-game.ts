import { newGame } from '../../sim/index.ts';
import type { Screen } from '../app.ts';
import { button, element, mount } from '../dom.ts';
import { chooseSeed } from '../seed.ts';

export const newGameScreen: Screen = (root, app, show) => {
  const { world } = app;
  const choices = world.ports.map((port) => {
    const input = element('input');
    input.type = 'radio';
    input.name = 'port';
    input.value = port.id;
    input.checked = port.id === world.config.defaultStartPort;
    return element('label', { className: 'choice' }, input, element('span', { text: port.name }));
  });
  const ports = element('fieldset', {}, element('legend', { text: 'Choose the port to start from' }), ...choices);
  const problem = element('p', { className: 'warning' });

  const begin = button('Begin', () => {
    const port = ports.querySelector<HTMLInputElement>('input:checked')?.value;
    const made = newGame(world, chooseSeed(window.location.search), port);
    if (!made.ok) {
      problem.textContent = made.reason;
      return;
    }
    app.begin(made.state);
    show('port');
  });

  const clear = mount(
    root,
    element('h2', { text: 'New game' }),
    ports,
    problem,
    element('div', { className: 'row' }, button('Back', () => show('title'), 'quiet'), begin),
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
