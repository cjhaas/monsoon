// The controls: the keys the screens listen for, and the help screen that lists them.

import { MAP_KEYS } from '../chart/keys.ts';
import type { App } from './app.ts';
import { button, element, overlay } from './dom.ts';

export const GAME_KEYS = {
  pause: [' '],
  /** One key for each speed setting, in order. */
  speeds: ['1', '2', '3', '4'],
  follow: ['f', 'F'],
  sail: ['Enter'],
  back: ['Escape'],
  help: ['F1'],
  fullScreen: ['F11'],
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

export const HELP: readonly { group: string; entries: readonly HelpEntry[] }[] = [
  {
    group: 'On the chart',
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
    entries: [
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
  const groups = HELP.map(({ group, entries }) =>
    element('section', {}, element('h3', { text: group }), element('dl', {}, ...entries
      .filter((entry) => inApp || !entry.appOnly)
      .flatMap((entry) => [element('dt', { text: entry.control }), element('dd', { id: `help-${entry.id}`, text: entry.does })]))));
  const done = button('Close', close);
  const box = element('section', { className: 'card help' },
    element('h2', { text: 'Controls' }), element('div', { className: 'help-groups' }, ...groups), done);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Controls');
  const take = overlay(root, close, box);
  done.focus();
}
