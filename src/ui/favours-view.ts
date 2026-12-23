// The favours held, the one that may be due soonest first, and the debts. The port has it as a screen and
// the chart lays it over itself.

import { careerOver, favoursByDeadline, favourVoyage, type GameState, type World } from '../sim/index.ts';
import { byWords, debtListWords, taskWords, voyageWords, whereWords } from './audience-words.ts';
import { overFavourWords } from './career-words.ts';
import { element } from './dom.ts';

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

export function favoursView(world: World, state: GameState): HTMLElement {
  const patronOf = (id: string) => world.patrons.patrons.find((patron) => patron.id === id)!;

  const cards = favoursByDeadline(world, state).map(({ favour }) => {
    const patron = patronOf(favour.patron);
    const head = [
      element('h3', { text: `${capital(patron.shownAs)}${favour.great ? ' (a great favour)' : ''}` }),
      element('p', { className: 'task', text: `${taskWords(world, favour)}.` }),
    ];
    // No way or deadline is spoken of to a captain who can do no more.
    if (careerOver(world, state)) {
      return element('section', { className: 'card', id: `listed-${favour.id}` }, ...head,
        element('p', { className: 'voyage', text: overFavourWords }));
    }
    const way = favourVoyage(world, state, favour);
    const voyage = voyageWords(world, state, favour, way);
    const where = whereWords(world, favour, way);
    return element('section', { className: 'card', id: `listed-${favour.id}` },
      ...head,
      element('p', { className: 'by', text: byWords(world, state, favour) }),
      element('p', { className: voyage.late ? 'voyage warning' : 'voyage', text: voyage.text }),
      ...(where === null ? [] : [element('p', { className: 'where', text: where })]));
  });

  const debts = world.patrons.patrons
    .filter((patron) => state.patrons[patron.id]!.debt > 0)
    .map((patron) => element('p', {
      className: 'loss',
      text: `\u26a0 ${debtListWords(world, patron.shownAs, state.patrons[patron.id]!.debt, patron.port)}`,
    }));

  return element('div', { className: 'favours-view' },
    element('h2', { text: 'Favours' }),
    ...(cards.length === 0 ? [element('p', { id: 'no-favours', text: 'You hold no favour. Ask for an audience in a port with a ruler.' })] : cards),
    ...(debts.length === 0 ? [] : [element('section', { className: 'card', id: 'debts' }, element('h3', { text: 'Debts' }), ...debts)]));
}
