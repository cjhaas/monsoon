// The favours held, the one that may be due soonest first, and the debts. The port has it as a screen and
// the chart lays it over itself.

import { careerOver, coastInTheWay, favoursByDeadline, favourVoyage, type Favour, type GameState, type World } from '../sim/index.ts';
import {
  coastWords, debtListWords, DEBTS_HEADING, FAVOURS_HEADING, heldTiles, listedByWords, listedName, listedTask, NO_FAVOURS,
  unbrokenNames, voyageWords, whereWords,
} from './audience-words.ts';
import { overFavourWords } from './career-words.ts';
import { element } from './dom.ts';
import { tile } from './parts.ts';
import { patronSeal } from './seals.ts';

export function favoursView(world: World, state: GameState): HTMLElement {
  const patronOf = (id: string) => world.patrons.patrons.find((patron) => patron.id === id)!;
  const line = (className: string, text: string) => element('p', { className, text: unbrokenNames(world, text) });

  const saidCoasts = new Set<string>();

  /** The line for a closed coast in the way, said on the first card it stops and not again. */
  function coastLine(favour: Favour): HTMLElement[] {
    const inTheWay = coastInTheWay(world, state, favour);
    if (inTheWay === null || saidCoasts.has(inTheWay.coast)) return [];
    saidCoasts.add(inTheWay.coast);
    return [line('voyage warning coast-in-the-way', `\u26a0 ${coastWords(world, inTheWay)}`)];
  }

  /** What is said under the figures. */
  function said(favour: Favour): HTMLElement[] {
    // No way or deadline is spoken of to a captain who can do no more.
    if (careerOver(world, state)) return [line('voyage', overFavourWords)];
    const way = favourVoyage(world, state, favour);
    const voyage = voyageWords(world, state, favour, way);
    const where = whereWords(world, favour, way);
    return [
      line('by', listedByWords(world, state, favour)),
      ...coastLine(favour),
      ...(voyage === null ? [] : [line(voyage.late ? 'voyage warning' : 'voyage', voyage.text)]),
      ...(where === null ? [] : [line('where', where)]),
    ];
  }

  const cards = favoursByDeadline(world, state).map(({ favour }) => element('section',
    { className: 'card held-card', id: `listed-${favour.id}` },
    patronSeal(favour.patron, 96),
    element('div', { className: 'held-name' },
      element('h3', { text: unbrokenNames(world, listedName(patronOf(favour.patron).shownAs, favour.great)) }),
      // The tiles say what is asked; with no tiles, a sentence does.
      ...(careerOver(world, state) ? [line('task', listedTask(world, favour))] : [])),
    element('div', { className: 'held-tiles' },
      ...(careerOver(world, state) ? [] : heldTiles(world, state, favour).map((words) => tile(words)))),
    element('div', { className: 'held-words' }, ...said(favour))));

  const debts = world.patrons.patrons
    .filter((patron) => state.patrons[patron.id]!.debt > 0)
    .map((patron) => element('div', { className: 'debt-line' },
      patronSeal(patron.id, 56),
      element('p', {
        className: 'loss',
        text: unbrokenNames(world, `\u26a0 ${debtListWords(world, patron.shownAs, state.patrons[patron.id]!.debt, patron.port)}`),
      })));

  const list = element('div', { className: 'favours-list' },
    ...(cards.length === 0 ? [element('p', { id: 'no-favours', text: NO_FAVOURS })] : cards),
    ...(debts.length === 0 ? [] : [element('section', { className: 'card', id: 'debts' },
      element('h3', { text: DEBTS_HEADING }), element('div', { className: 'debt-lines' }, ...debts))]));
  // With many debts it scrolls, and the arrow keys scroll it once it has the focus.
  list.tabIndex = 0;
  list.setAttribute('role', 'region');
  list.setAttribute('aria-label', FAVOURS_HEADING);

  return element('div', { className: 'favours-view' }, element('h2', { text: FAVOURS_HEADING }), list);
}
