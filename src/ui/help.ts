// The controls: the keys the screens listen for, and the help screen that lists them.

import { MAP_KEYS } from '../chart/keys.ts';
import { careerOver } from '../sim/index.ts';
import type { App } from './app.ts';
import { patronHelp } from './audience-words.ts';
import { careerHelp } from './career-words.ts';
import { button, element, overlay } from './dom.ts';
import { owedHelp } from './port-words.ts';

export const GAME_KEYS = {
  pause: [' '],
  /** One key for each speed setting, in order. */
  speeds: ['1', '2', '3', '4'],
  follow: ['f', 'F'],
  sail: ['Enter'],
  back: ['Escape'],
  help: ['F1'],
  audience: ['a', 'A'],
  favours: ['f', 'F'],
  retire: ['r', 'R'],
  fullScreen: ['F11'],
  choose: ['ArrowUp', 'ArrowDown'],
} as const satisfies Record<string, readonly string[]>;

const NAMES: Record<string, string> = {
  ' ': 'Space', Escape: 'Esc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', '-': '−',
};

/** The first of a control's keys, as written on a keyboard. */
const named = (keys: readonly string[]) => NAMES[keys[0]!] ?? keys[0]!.toUpperCase().replace('HOME', 'Home').replace('ENTER', 'Enter');

export interface HelpEntry {
  id: string;
  control: string;
  does: string;
  /** Only the Windows app can do this. */
  appOnly?: boolean;
}

export const HELP: readonly { group: string; entries: readonly HelpEntry[]; note?: string; hull?: string }[] = [
  {
    group: 'On the chart',
    note: 'The chart\u2019s days are reckoned by the usual winds. Near a change of the wind it gives a second, longer figure: that is the one to buy food and water for.',
    hull: 'Gales at sea and a closed coast in its season damage the hull. A shipyard in port mends it.',
    entries: [
      { id: 'propose', control: 'Click the sea or a port', does: 'Propose a course there' },
      { id: 'sail', control: named(GAME_KEYS.sail), does: 'Sail the course proposed' },
      { id: 'pause', control: named(GAME_KEYS.pause), does: 'Pause and go on' },
      { id: 'speeds', control: `${GAME_KEYS.speeds[0]} to ${GAME_KEYS.speeds.at(-1)}`, does: 'How fast the days pass' },
      { id: 'follow', control: named(GAME_KEYS.follow), does: 'Follow the ship' },
      { id: 'arrows', control: [MAP_KEYS.left, MAP_KEYS.right, MAP_KEYS.up, MAP_KEYS.down].map(named).join(' '), does: 'Move the map' },
      { id: 'drag', control: 'Drag', does: 'Move the map' },
      { id: 'zoom', control: `${named(MAP_KEYS.zoomIn)} and ${named(MAP_KEYS.zoomOut)}`, does: 'Look closer or further off' },
      { id: 'wheel', control: 'Mouse wheel', does: 'Look closer or further off' },
      { id: 'whole', control: named(MAP_KEYS.whole), does: 'See the whole ocean' },
    ],
  },
  {
    group: 'In port',
    note: 'Each good is sold only in the ports it comes from, and every port buys all of them.',
    entries: [
      { id: 'audience', control: named(GAME_KEYS.audience), does: 'Ask for an audience, where there is a ruler' },
      { id: 'favours', control: named(GAME_KEYS.favours), does: 'The favors list, when you hold a favor or owe a debt' },
      { id: 'retire', control: named(GAME_KEYS.retire), does: 'Retire from the sea; you are asked first' },
      { id: 'choose', control: GAME_KEYS.choose.map((key) => named([key])).join(' '), does: 'Choose a good at the market' },
      { id: 'leave', control: named(GAME_KEYS.back), does: 'Back to port from the market, tavern and the rest' },
      { id: 'focus', control: 'Tab', does: 'Move from one button to the next' },
      { id: 'press', control: 'Enter or Space', does: 'Press the button marked' },
    ],
  },
  {
    group: 'Anywhere',
    entries: [
      { id: 'help', control: named(GAME_KEYS.help), does: 'This help' },
      { id: 'close', control: named(GAME_KEYS.back), does: 'Close what is on top, or go back' },
      { id: 'fullScreen', control: named(GAME_KEYS.fullScreen), does: 'Full screen, and back', appOnly: true },
    ],
  },
];

let open = false;

/** Lays the help over whatever is there, and gives it back as it was. */
export function openHelp(root: HTMLElement, app: App): void {
  if (open) return;
  open = true;
  const focused = document.activeElement;
  const inApp = app.host.quit !== undefined;
  const close = () => {
    open = false;
    take();
    if (focused instanceof HTMLElement) focused.focus();
  };
  // The screens of the patrons have their own help, on what is meant there.
  const aboutPatrons = root.dataset['screen'] === 'audience' || root.dataset['screen'] === 'favours'
    // The favours list laid over the chart.
    || root.querySelector('.overlay .favours-view') !== null;
  const aboutCareer = ['property', 'retire', 'summary'].includes(root.dataset['screen'] ?? '');
  const about = aboutCareer ? careerHelp(app.world) : aboutPatrons ? patronHelp(app.world) : null;
  const title = aboutCareer ? 'Property, age and retirement' : aboutPatrons ? 'Patrons and favors' : 'Controls';
  const groups = about !== null
    ? about.map(({ heading, lines }) =>
      element('section', {}, element('h3', { text: heading }), ...lines.map((text) => element('p', { text }))))
    : HELP.map(({ group, entries, note, hull }) =>
      element('section', {}, element('h3', { text: group }), element('dl', {}, ...entries
        .filter((entry) => inApp || !entry.appOnly)
        .flatMap((entry) => [element('dt', { text: entry.control }), element('dd', { id: `help-${entry.id}`, text: entry.does })])),
        ...(note === undefined ? [] : [element('p', { className: 'help-note', text: note })]),
        ...(hull === undefined ? [] : [element('p', { id: 'help-hull', className: 'help-note', text: hull })])));
  // Where wages are warned of, the last column also says how a debt of them is paid.
  // Once the career is over no day passes, so nothing is said of paying.
  if (about === null && ['port', 'tavern'].includes(root.dataset['screen'] ?? '') && !careerOver(app.world, app.state!)) {
    const { heading, lines } = owedHelp(app.world.upkeep.minimumCrew);
    groups.at(-1)!.append(element('div', { id: 'help-owed', className: 'help-owed' },
      element('h3', { text: heading }), ...lines.map((text) => element('p', { text }))));
  }
  const done = button('Close', close);
  const box = element('section', { className: about === null ? 'card help' : 'card help about' },
    element('h2', { text: title }), element('div', { className: 'help-groups' }, ...groups), done);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', title);
  const take = overlay(root, close, box);
  done.focus();
}
