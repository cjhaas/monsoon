// What standing brings for good: the patron's title, property, and what the property yields.
// The privileges that come and go with standing are in the price functions: see `standsAt`.

import { fromDayNumber } from './calendar.ts';
import { careerOver } from './career.ts';
import type { SimEvent } from './events.ts';
import { bandFrom, debtRefusal } from './patrons.ts';
import type { Patron, PropertyRow, PropertyTier } from './patrons-schema.ts';
import { dayNumber, type GameState } from './state.ts';
import type { World } from './world.ts';

/**
 * Gives the patron's title, if it has not been given and the captain stands high enough.
 * Call at an audience. A house that is owed silver gives nothing.
 */
export function giveTitle(world: World, state: GameState, patron: Patron): SimEvent[] {
  const entry = state.patrons[patron.id]!;
  if (entry.title || entry.debt > 0 || entry.standing < bandFrom(world, world.patrons.favouredFromBand)) return [];
  entry.title = true;
  return [{ type: 'titleGiven', patron: patron.id, shownAs: patron.shownAs, title: patron.title.name }];
}

export interface PropertyChoice {
  tier: PropertyTier;
  row: PropertyRow;
  /** The day it was bought, or null if it is not held. */
  held: { day: number } | null;
  /** Why it cannot be bought now, in the patron's port; empty when it can, or is held. */
  reasons: string[];
}

/** Everything that stands in the way of buying a tier not held. */
function inTheWay(world: World, state: GameState, patron: Patron, row: PropertyRow): string[] {
  const entry = state.patrons[patron.id]!;
  const reasons: string[] = [];
  if (entry.debt > 0) reasons.push(debtRefusal(patron.shownAs, entry.debt));
  const needed = world.patrons.bands.find((band) => band.id === world.patrons.propertyBands[row.tier])!;
  if (entry.standing < needed.from) {
    reasons.push(`Your standing with ${patron.shownAs} must reach ${needed.name} before you can buy ${row.name}.`);
  }
  const { landGreatFavours } = world.patrons;
  if (row.tier === 'land' && entry.greatFavoursDone < landGreatFavours) {
    const what = landGreatFavours === 1 ? 'a great favour' : `${landGreatFavours} great favours`;
    reasons.push(`You must first have done ${what} for ${patron.shownAs}.`);
  }
  if (row.price > state.silver) {
    const figure = (silver: number) => silver.toLocaleString('en-GB');
    reasons.push(`There is not enough silver: the price of ${row.name} is ${figure(row.price)} silver, ${figure(row.price - state.silver)} more than you have.`);
  }
  return reasons;
}

/** A patron's three tiers, held or not, with what stands in the way of each. */
export function propertyChoices(world: World, state: GameState, patronId: string): PropertyChoice[] {
  const patron = world.patrons.patrons.find((entry) => entry.id === patronId);
  if (patron === undefined) throw new RangeError(`There is no patron "${patronId}"`);
  const { property } = state.patrons[patron.id]!;
  return patron.properties.map((row) => {
    const owned = property.find((entry) => entry.tier === row.tier);
    return {
      tier: row.tier,
      row,
      held: owned === undefined ? null : { day: owned.day },
      reasons: owned === undefined ? inTheWay(world, state, patron, row) : [],
    };
  });
}

/** Why a purchase would be refused, or null if it would be made. */
export function buyPropertyRefusal(world: World, state: GameState, patronId: string, tier: PropertyTier): string | null {
  const patron = world.patrons.patrons.find((entry) => entry.id === patronId);
  if (patron === undefined) return `There is no patron called "${patronId}".`;
  if (state.place.kind !== 'port' || state.place.port !== patron.port) {
    const port = world.ports.find((entry) => entry.id === patron.port)!.name;
    return `Property from ${patron.shownAs} can be bought only in ${port}.`;
  }
  const choice = propertyChoices(world, state, patron.id).find((entry) => entry.tier === tier)!;
  if (choice.held !== null) return `You already hold ${choice.row.name} from ${patron.shownAs}.`;
  return choice.reasons[0] ?? null;
}

/** Call only when `buyPropertyRefusal` gives null. Takes no time. */
export function buyProperty(world: World, state: GameState, patronId: string, tier: PropertyTier): SimEvent[] {
  const patron = world.patrons.patrons.find((entry) => entry.id === patronId)!;
  const { name, price } = patron.properties.find((row) => row.tier === tier)!;
  state.silver -= price;
  state.patrons[patron.id]!.property.push({ tier, day: dayNumber(state, world) });
  return [{ type: 'propertyBought', patron: patron.id, shownAs: patron.shownAs, tier, name, price }];
}

/**
 * The end of a day: when the day beginning is 1 January, every property held pays its
 * year's yield. A day begins once, so it is paid once a year. Nothing is paid once the
 * career is over, by its last year or by retirement.
 */
export function yieldDayEnd(world: World, state: GameState, events: SimEvent[]): void {
  const { month, day } = fromDayNumber(dayNumber(state, world), world.config.startDate);
  if (month !== 1 || day !== 1) return;
  if (state.retired !== null || careerOver(world, state)) return;
  let silver = 0;
  let properties = 0;
  for (const patron of world.patrons.patrons) {
    for (const { tier } of state.patrons[patron.id]!.property) {
      silver += patron.properties.find((row) => row.tier === tier)!.yield;
      properties += 1;
    }
  }
  if (properties === 0) return;
  state.silver += silver;
  events.push({ type: 'yieldPaid', silver, properties });
}
