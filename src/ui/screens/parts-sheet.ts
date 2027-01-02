// Every shared part in every form, for tests to look over. It is reached only with
// `?debug=1&screen=parts&page=1` (pages 1 to 5): the packaged game loads its page with no query.

import { keyed } from '../button-keys.ts';
import { button, counter, element, mount } from '../dom.ts';
import { emblem, EMBLEM_NAMES } from '../emblems.ts';
import { bar, noticeLine, placeCard, quotation, reasonLine, resultLine, sidePanel, tile } from '../parts.ts';
import { EXAMPLE_SEALS, PATRON_SEALS, seal, type SealDescription } from '../seals.ts';

const nothing = () => {};
const row = (...children: Node[]) => element('div', { className: 'sheet-row' }, ...children);
const label = (text: string) => element('p', { className: 'caps-label', text });
const countRow = (...children: Node[]) => element('div', { className: 'sheet-row count-row' }, ...children);

/** Seals in the forms the two examples do not have. */
const OTHER_SEALS: readonly SealDescription[] = [
  { border: 'square', outer: 'hull', inner: 'shallow-sea', device: 'star' },
  { border: 'eight-point', outer: 'gold', inner: 'lapis', device: 'star' },
  { border: 'square', outer: 'lapis', inner: 'gold', device: 'roundel' },
];

function drawings(): Node[] {
  return [
    element('h2', { text: 'Emblems, seals and tiles' }),
    row(...EMBLEM_NAMES.map((name) => emblem(name, 160))),
    row(...EMBLEM_NAMES.map((name) => emblem(name, 80))),
    row(
      ...EXAMPLE_SEALS.map((each, i) => seal(each, 180, `Example seal ${i + 1}`)),
      ...EXAMPLE_SEALS.map((each) => seal(each, 80)),
    ),
    row(
      tile({ label: 'Silver in hand', figure: '2,468' }),
      tile({ label: 'Wages at sea', figure: '12 silver a day', note: 'for the whole crew' }),
      tile({ label: 'Crew', figure: '9 of 12', note: 'the ship is short of hands', warning: true }),
    ),
    element(
      'div',
      { className: 'sheet-row on-lapis-strip' },
      tile({ label: 'Silver in hand', figure: '2,468', onLapis: true }),
      tile({ label: 'Due in', figure: '140 days', note: 'the turn after next', onLapis: true }),
    ),
  ];
}

function beside(): Node[] {
  const count = counter('hands', nothing);
  count.group.classList.add('large-count');
  return [
    sidePanel({ emblem: emblem('tavern', 250), port: 'Malindi', screen: 'The tavern', date: '13 December 1480', silver: '2,635' }),
    element(
      'div',
      { className: 'side-content' },
      label('Hold'),
      bar({
        name: 'Hold',
        whole: 60,
        parts: [{ name: 'Cargo', value: 38, fill: 'lapis' }, { name: 'Food and water', value: 21, fill: 'gold' }],
        legend: { rest: 'Free' },
      }),
      label('Your crew'),
      bar({
        name: 'Crew',
        whole: 20,
        parts: [{ name: 'Aboard', value: 12, fill: 'lapis' }],
        mark: { value: 12, label: 'needs 12' },
        ends: { start: '0', end: 'holds 20' },
      }),
      label('Hull'),
      bar({ name: 'Hull', whole: 100, parts: [{ name: 'Sound', value: 64, fill: 'lapis' }] }),
      countRow(count.group, button('Hire 1: 40 silver', nothing, 'look-main'), button('All', nothing, 'look-ordinary')),
      noticeLine('Wages are owed: the crew will not stay long.'),
      reasonLine('The ship holds no more hands.'),
      resultLine('You hired 2 hands for 80 silver.'),
      quotation('They say rice fetches 129 a unit at Hormuz.'),
    ),
  ];
}

function buttons(): Node[] {
  const looks = [
    ['look-main', 'Accept'], ['look-ordinary', 'Decline'], ['look-quiet', 'Retire'], ['look-top', 'Wind calendar'],
  ] as const;
  const pair = (refused: boolean) => row(...looks.map(([look, text]) => {
    const made = button(text, nothing, look);
    if (text === 'Retire') keyed(made, 'retire');
    made.disabled = refused;
    return made;
  }));
  const refused = (made: HTMLButtonElement) => {
    made.disabled = true;
    return made;
  };
  return [
    element('h2', { text: 'Buttons and place cards' }),
    label('As they are'),
    pair(false),
    label('Refused'),
    pair(true),
    element(
      'div',
      { className: 'sheet-places' },
      placeCard({ name: 'Market', emblem: 'market' }, nothing),
      keyed(placeCard({ name: 'Audience', emblem: 'audience' }, nothing), 'audience'),
      placeCard({ name: 'Tavern', emblem: 'tavern' }, nothing),
      placeCard({ name: 'Shipyard', emblem: 'shipyard' }, nothing),
      keyed(placeCard({ name: 'Favors', emblem: 'favours' }, nothing), 'favours'),
      placeCard({ name: 'Set sail', emblem: 'sail', solid: true }, nothing),
      placeCard({ name: 'Sleep one day', emblem: 'sleep', note: 'costs 24 silver', small: true }, nothing),
      placeCard({ name: 'Wait for the wind', emblem: 'wait', note: 'turns in 14 to 17 weeks', small: true }, nothing),
      refused(placeCard({ name: 'Sleep one day', emblem: 'sleep', note: 'A course is set.', small: true }, nothing)),
      refused(placeCard({ name: 'Shipyard', emblem: 'shipyard', note: 'The yard is shut.' }, nothing)),
      refused(placeCard({ name: 'Set sail', emblem: 'sail', note: 'The coast is closed.', solid: true }, nothing)),
    ),
  ];
}

/** The forms the first three pages do not show. */
function others(): Node[] {
  const count = counter('refused hands', nothing);
  count.group.classList.add('large-count');
  for (const each of count.group.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) each.disabled = true;
  const hire = button('Hire 1: 40 silver', nothing, 'look-main');
  const dismiss = button('Dismiss', nothing, 'look-ordinary');
  hire.disabled = dismiss.disabled = true;
  return [
    sidePanel({ emblem: seal(EXAMPLE_SEALS[0]!, 250, 'Seal on the side panel'), port: 'Malindi', screen: 'The audience', date: '13 December 1480', silver: '2,635' }),
    element(
      'div',
      { className: 'side-content' },
      row(...OTHER_SEALS.map((each) => seal(each, 160))),
      label('Hold, with no name for what is free'),
      bar({
        name: 'Stores',
        whole: 60,
        parts: [{ name: 'Goods', value: 20, fill: 'hull' }, { name: 'Water', value: 15, fill: 'sea' }, { name: 'Envoys', value: 4, fill: 'secondary' }],
        legend: {},
      }),
      label('A mark with no end labels'),
      bar({ name: 'Standing', whole: 100, parts: [{ name: 'Standing', value: 45, fill: 'lapis' }], mark: { value: 60, label: 'needs 60' } }),
      label('A mark near the start'),
      bar({ name: 'Near the start', whole: 200, parts: [{ name: 'Aboard', value: 3, fill: 'lapis' }], mark: { value: 1, label: 'needs 1' }, ends: { start: '0', end: 'holds 200' } }),
      label('A mark near the end'),
      bar({ name: 'Near the end', whole: 20, parts: [{ name: 'Aboard', value: 18, fill: 'lapis' }], mark: { value: 19, label: 'needs 19' }, ends: { start: '0', end: 'holds 20' } }),
      label('A count refused'),
      countRow(count.group, hire, dismiss),
      reasonLine('There is no one to hire here.'),
    ),
  ];
}

/** The nine patrons\u2019 seals, each at the size of the audience\u2019s panel and at a small one. */
function seals(): Node[] {
  const one = ([patron, description]: [string, SealDescription]) => element('div', { className: 'sheet-seal' },
    seal(description, 220), seal(description, 80), element('p', { className: 'caps-label', text: patron }));
  const all = Object.entries(PATRON_SEALS).map(one);
  return [element('h2', { text: 'The patrons\u2019 seals' }), row(...all.slice(0, 5)), row(...all.slice(5))];
}

const PAGES = [drawings, beside, buttons, others, seals];

export function partsSheet(root: HTMLElement, page: number): void {
  root.dataset['screen'] = 'parts';
  mount(root, ...(PAGES[page - 1] ?? drawings)());
}
