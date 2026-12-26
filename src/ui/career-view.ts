// The reckoning of a life, as the summary screen and the question of retiring show it. It
// takes what the game has worked out and works out nothing itself.

import type { LifeSummary, World } from '../sim/index.ts';
import { figureWords, homeWords, HOUSE_HEADINGS, houseUntouched, houseWords, lifeSpanWords } from './career-words.ts';
import { element } from './dom.ts';
import { tile } from './parts.ts';

export function lifeView(world: World, summary: LifeSummary, heading: HTMLElement): HTMLElement {
  const figures = element('div', { className: 'life-figures' }, ...figureWords(summary).map(({ id, term, value, loss }) => {
    const made = tile({ label: term, figure: value, id: `figure-${id}` });
    if (loss) made.classList.add('is-loss');
    return made;
  }));
  const rows = summary.patrons.map((house) => {
    const [name, ...rest] = houseWords(house);
    const row = element('tr', { id: `house-${house.id}`, className: houseUntouched(house) ? 'untouched' : '' },
      element('th', { text: name! }),
      ...rest.map((text) => element('td', { text })));
    if (house.debt > 0) row.lastElementChild!.className = 'loss';
    return row;
  });
  const table = element('table', { className: 'houses' },
    element('thead', {}, element('tr', {}, ...HOUSE_HEADINGS.map((text) => element('th', { text })))),
    element('tbody', {}, ...rows));
  return element('div', { className: 'life' },
    heading,
    element('p', { id: 'life-span', text: lifeSpanWords(world, summary) }),
    element('p', { id: 'closing-line', text: summary.closingLine }),
    element('p', { id: 'home', text: homeWords(summary) }),
    figures,
    table);
}
