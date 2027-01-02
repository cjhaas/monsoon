// The food and water box of the market and of a settlement: what is aboard, buying days more,
// and putting days ashore. The price is the game's own for where the ship lies.

import {
  daysToPutAshore, foodDays, putAshoreAmounts, putAshoreRefusal, seaRations, suppliesCost, suppliesRefusal, waterDays,
  type Command,
} from '../sim/index.ts';
import type { App } from './app.ts';
import { button, element } from './dom.ts';
import { MARKET_WORDS as WORDS, putAshoreAllWords, putAshoreWords, suppliesButtonWords } from './market-words.ts';
import { storesDaysWords } from './sailing-words.ts';

/** Sends a command from a button; `instead` names where the focus goes if it has gone dead. */
export type Send = (command: Command, from: HTMLButtonElement, instead?: () => HTMLElement) => void;

/** `last` is where the focus goes when no button of the box can be pressed. */
export function suppliesBox(app: App, send: Send, last: () => HTMLElement) {
  const { world } = app;
  const state = app.state!;
  const stores = element('p', { id: 'food' });
  const supplies = world.upkeep.supplyDaysOffered.map((days) => {
    // For every mouth aboard, an envoy's party too.
    const need = () => {
      const aDay = seaRations(world, state);
      return { food: days * aDay.food, water: days * aDay.water };
    };
    const why = element('p', { className: 'why-line', id: `why-supplies-${days}` });
    let reason: string | null = null;
    const made = button('', () => send({ type: 'buySupplies', ...need() }, made), 'look-ordinary');
    made.setAttribute('aria-describedby', why.id);
    return {
      made,
      why,
      cell: element('div', { className: 'offer' }, made, why),
      reason: () => reason,
      refresh() {
        const asked = need();
        reason = suppliesRefusal(world, state, asked.food, asked.water);
        made.textContent = suppliesButtonWords(days, suppliesCost(world, state, asked.food, asked.water));
        made.disabled = reason !== null;
      },
    };
  });

  // A reason that stops more than one of them is written once, for the row.
  const sharedWhy = element('p', { className: 'why-line', id: 'why-supplies-shared' });
  function sayReasons(): void {
    const reasons = supplies.map((each) => each.reason());
    const shared = reasons.find((reason, i) => reason !== null && reasons.indexOf(reason) !== i) ?? null;
    sharedWhy.textContent = shared ?? '';
    sharedWhy.hidden = shared === null;
    for (const each of supplies) {
      const own = each.reason() === shared ? null : each.reason();
      each.why.textContent = own ?? '';
      each.made.setAttribute('aria-describedby', each.reason() !== null && own === null ? sharedWhy.id : each.why.id);
    }
  }

  // The same lengths, to take off again, and all of it.
  const ashoreLabel = element('p', { className: 'caps-label', id: 'ashore-label', text: WORDS.ashore });
  const ashoreWhy = element('p', { className: 'why-line', id: 'why-ashore' });
  const ashoreButton = (days: () => number) => {
    const made: HTMLButtonElement = button('', (event) => {
      // Pressed by the keys, the focus stays among these; by the mouse, it does as elsewhere.
      send({ type: 'putAshore', days: days() }, made, event.detail === 0 ? () => nextAfter(made) : undefined);
    }, 'look-ordinary');
    made.setAttribute('aria-describedby', ashoreLabel.id);
    return { made, cell: element('div', { className: 'offer ashore' }, made) };
  };
  const say = (made: HTMLButtonElement, { shown, name }: { shown: string; name: string }) => {
    made.textContent = shown;
    made.setAttribute('aria-label', name);
  };
  const ashore = world.upkeep.supplyDaysOffered.map((days) => {
    const { made, cell } = ashoreButton(() => days);
    return {
      made,
      cell,
      refresh() {
        const there = putAshoreRefusal(world, state, days) === null;
        say(made, putAshoreWords(days, there ? putAshoreAmounts(world, state, days).room : null));
        made.disabled = !there;
        made.setAttribute('aria-describedby', there ? ashoreLabel.id : `${ashoreLabel.id} ${ashoreWhy.id}`);
        // With nothing aboard at all there is nothing to choose among.
        cell.hidden = daysToPutAshore(world, state) === 0;
      },
    };
  });
  const everything = ashoreButton(() => daysToPutAshore(world, state));
  everything.made.id = 'put-ashore-all';
  /** Offered only while there is something aboard. */
  function refreshEverything(): void {
    const days = daysToPutAshore(world, state);
    say(everything.made, putAshoreAllWords(putAshoreAmounts(world, state, days).room));
    everything.cell.hidden = everything.made.disabled = days === 0;
  }

  /**
   * Where the focus goes when a button to put ashore has gone dead: the nearest of them still
   * live, the shorter first; else the first to buy with; else the good chosen. Never the way out.
   */
  function nextAfter(from: HTMLButtonElement): HTMLElement {
    const all = [...ashore.map((each) => each.made), everything.made];
    const at = all.indexOf(from);
    const near = all.map((made, i) => ({ made, away: Math.abs(i - at) })).sort((a, b) => a.away - b.away);
    return near.find(({ made }) => !made.disabled)?.made
      ?? supplies.find(({ made }) => !made.disabled)?.made
      ?? last();
  }

  const ashoreGroup = element('div', { className: 'supplies-ashore' },
    ashoreLabel, ...ashore.map((each) => each.cell), everything.cell, ashoreWhy);
  ashoreGroup.setAttribute('role', 'group');
  ashoreGroup.setAttribute('aria-labelledby', ashoreLabel.id);
  const boxed = element('section', { className: 'market-box supplies' },
    element('div', { className: 'supplies-aboard' }, element('p', { className: 'caps-label', text: WORDS.foodAndWater }), stores),
    ...supplies.map((each) => each.cell),
    sharedWhy,
    ashoreGroup);

  function refresh(): void {
    stores.textContent = storesDaysWords(Math.min(foodDays(world, state), waterDays(world, state)), state.food, state.water);
    supplies.forEach((each) => each.refresh());
    sayReasons();
    ashore.forEach((each) => each.refresh());
    refreshEverything();
    const nothing = daysToPutAshore(world, state) === 0;
    ashoreWhy.textContent = nothing ? WORDS.nothingAshore
      : ashore.some((each) => each.made.disabled) ? WORDS.notThatMuch : '';
    ashoreWhy.hidden = ashoreWhy.textContent === '';
    ashoreWhy.classList.toggle('alone', nothing);
  }

  return { element: boxed, refresh };
}
