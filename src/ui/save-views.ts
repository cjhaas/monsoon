// The rows of the save and load screens, which the chart also lays over itself.

import { AUTOSAVE_SLOT, slotNames } from '../shell/slots.ts';
import { dayNumber, type GameState } from '../sim/index.ts';
import type { App, Show } from './app.ts';
import { button, element } from './dom.ts';
import { openSaved } from './open-saved.ts';
import { readSlot, type Loaded, type Slot } from './saved.ts';
import { dateWords, portName, silverWords, slotTitle } from './words.ts';

export interface SlotsView {
  element: HTMLElement;
  /** Puts the focus on the control most likely wanted, once the slots have been read. */
  ready: Promise<HTMLButtonElement | null>;
}

function summaryWords(app: App, state: GameState): string {
  const port = state.place.kind === 'port' ? state.place.port : null;
  return [portName(app.world, port), dateWords(app.world, dayNumber(state, app.world)), silverWords(state.silver)].join(', ');
}

function slotWords(app: App, held: Slot): string {
  if (held.kind === 'empty') return 'Empty';
  if (held.kind === 'unreadable') return `⚠ This save cannot be read. ${held.reason}`;
  const note = held.loaded.version === 'latest' ? '' : ' (earlier version)';
  return `${summaryWords(app, held.loaded.state)}${note}`;
}

function slotCard(slot: string) {
  const summary = element('p', { className: 'summary', text: 'Looking…' });
  const actions = element('div', { className: 'row' });
  const card = element('section', { className: 'card slot', id: `slot-row-${slot}` },
    element('h3', { text: slotTitle(slot) }), summary, actions);
  return { card, summary, actions };
}

export function loadView(app: App, root: HTMLElement, show: Show): SlotsView {
  const rows = slotNames(app.world.config.saveSlots).map((slot) => ({ slot, ...slotCard(slot) }));
  const read = rows.map(async ({ slot, summary, actions }) => {
    await app.settled();
    const held = await readSlot(app.world, app.host, slot);
    summary.textContent = slotWords(app, held);
    if (held.kind !== 'game') return null;
    // A Load button for one version, asking first when there is a game in hand.
    const loadButton = (loaded: Loaded, label: string, into: HTMLElement) => {
      const open = () => openSaved(root, app, show, loaded);
      const load = button('Load', () => {
        if (app.state === null) return open();
        const yes = button('Load it', () => {
          offer();
          open();
        }, 'small');
        const no = button('Cancel', () => {
          offer();
          load.focus();
        }, 'quiet small');
        into.replaceChildren(
          element('p', { className: 'question warning', text: 'Load this save? Your present game since the last save will be lost.' }),
          yes, no);
        no.focus();
      }, 'small');
      load.setAttribute('aria-label', label);
      const offer = () => into.replaceChildren(load);
      offer();
      return load;
    };
    const first = loadButton(held.loaded, `Load ${slotTitle(slot)}`, actions);
    if (held.earlier.length > 0) {
      const list = held.earlier.map((earlier, i) => {
        const words = summaryWords(app, earlier.state);
        const into = element('div', { className: 'row' });
        loadButton(earlier, `Load ${slotTitle(slot)}, earlier version ${i + 1}: ${words}`, into);
        return element('li', {}, element('span', { text: words }), into);
      });
      actions.after(element('details', { className: 'earlier' },
        element('summary', { text: 'Earlier versions' }), element('ul', {}, ...list)));
    }
    return first;
  });
  return {
    element: element('div', { className: 'slots' }, ...rows.map((row) => row.card)),
    ready: Promise.all(read).then((buttons) => buttons.find((each) => each !== null) ?? null),
  };
}

export function saveView(app: App): SlotsView {
  const said = element('p', { id: 'saved' });
  said.setAttribute('role', 'status');
  const rows = slotNames(app.world.config.saveSlots).map((slot) => ({ slot, ...slotCard(slot) }));
  const read = rows.map(async ({ slot, summary, actions }) => {
    await app.settled();
    let held = await readSlot(app.world, app.host, slot);
    summary.textContent = slotWords(app, held);
    if (slot === AUTOSAVE_SLOT) {
      actions.replaceChildren(element('p', { className: 'why', text: 'The game writes this one itself.' }));
      return null;
    }
    const save = button('Save here', () => (held.kind === 'empty' ? void write() : ask()), 'small');
    save.setAttribute('aria-label', `Save in ${slotTitle(slot)}`);
    const offer = () => actions.replaceChildren(save);

    function ask(): void {
      const question = held.kind === 'game'
        ? `Replace the save from ${dateWords(app.world, dayNumber(held.loaded.state, app.world))}?`
        : 'Replace the save that cannot be read?';
      const yes = button('Replace', () => {
        offer();
        void write();
      }, 'small');
      const no = button('Cancel', () => {
        offer();
        save.focus();
      }, 'quiet small');
      actions.replaceChildren(element('p', { className: 'question warning', text: question }), yes, no);
      no.focus();
    }

    async function write(): Promise<void> {
      save.disabled = true;
      said.textContent = 'Saving…';
      said.className = '';
      const result = await app.saveTo(slot);
      held = await readSlot(app.world, app.host, slot);
      summary.textContent = slotWords(app, held);
      save.disabled = false;
      said.textContent = result.ok ? `Saved in ${slotTitle(slot)}.` : `⚠ The game could not be saved: ${result.reason}`;
      said.className = result.ok ? '' : 'warning';
      save.focus();
    }

    offer();
    return save;
  });
  return {
    element: element('div', { className: 'slots' }, ...rows.map((row) => row.card), said),
    ready: Promise.all(read).then((buttons) => buttons.find((each) => each !== null) ?? null),
  };
}
