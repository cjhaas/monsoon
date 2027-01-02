// The rows of the save and load screens, which the chart also lays over itself.

import { AUTOSAVE_SLOT, isRetiredSlot, slotNames } from '../shell/slots.ts';
import { calendarYear, dayNumber, hashState, settlementHere, type GameState } from '../sim/index.ts';
import type { App, Show } from './app.ts';
import { AUTOSAVE_HOLDS_RETIRED, loadCareerLabel, retiredSlotWords } from './career-words.ts';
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
  // A retired career is marked in place of its date: it is over.
  const when = state.retired === null
    ? [portName(app.world, port), dateWords(app.world, dayNumber(state, app.world))]
    : [retiredSlotWords(calendarYear(app.world, state.retired.day)), portName(app.world, port)];
  const here = settlementHere(app.world, state);
  if (here !== undefined) when[0] = here.name;
  return [...when, silverWords(state.silver)].join(', ');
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

/** The retired careers kept, the most lately retired first. */
async function keptCareers(app: App): Promise<{ slot: string; held: Slot }[]> {
  const slots = (await app.host.saves.list()).filter(isRetiredSlot);
  return Promise.all(slots.map(async (slot) => ({ slot, held: await readSlot(app.world, app.host, slot) })));
}

export function loadView(app: App, root: HTMLElement, show: Show): SlotsView {
  const rows = slotNames(app.world.config.saveSlots).map((slot) => ({ slot, ...slotCard(slot) }));
  const view = element('div', { className: 'slots' }, ...rows.map((row) => row.card));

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
      no.dataset['escape'] = '';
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

  // The careers come after the slots that can be played on, each in a row of its own.
  const careers = app.settled().then(() => keptCareers(app)).then(
    (found) => {
      const buttons = found.map(({ slot, held }) => {
        const { card, summary, actions } = slotCard(slot);
        view.append(card);
        summary.textContent = slotWords(app, held);
        return held.kind === 'game' ? loadButton(held.loaded, loadCareerLabel(summary.textContent), actions) : null;
      });
      const kept = new Set(found.flatMap(({ held }) => (held.kind === 'game' ? [hashState(held.loaded.state)] : [])));
      return { kept, first: buttons.find((each) => each !== null) ?? null };
    },
    (error: unknown) => {
      view.append(element('p', { className: 'warning', text: `⚠ The saved games cannot be read. ${(error as Error).message}` }));
      return { kept: new Set<string>(), first: null };
    },
  );

  const read = rows.map(async ({ slot, summary, actions }) => {
    await app.settled();
    const held = await readSlot(app.world, app.host, slot);
    const { kept } = await careers;
    summary.textContent = slotWords(app, held);
    if (held.kind !== 'game') return null;
    // The Autosave does not show a second time what has a row of its own.
    const shown = (loaded: Loaded) => slot !== AUTOSAVE_SLOT || !kept.has(hashState(loaded.state));
    let first: HTMLButtonElement | null = null;
    if (shown(held.loaded)) first = loadButton(held.loaded, `Load ${slotTitle(slot)}`, actions);
    else summary.textContent = AUTOSAVE_HOLDS_RETIRED;
    const others = held.earlier.filter(shown);
    if (others.length > 0) {
      const list = others.map((earlier, i) => {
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
    element: view,
    ready: Promise.all([Promise.all(read), careers])
      .then(([buttons, { first }]) => buttons.find((each) => each !== null) ?? first),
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
      no.dataset['escape'] = '';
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
