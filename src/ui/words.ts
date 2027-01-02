import { AUTOSAVE_SLOT, isRetiredSlot } from '../shell/slots.ts';
import { formatDate, fromDayNumber, type World } from '../sim/index.ts';

export function slotTitle(slot: string): string {
  if (isRetiredSlot(slot)) return 'Retired career';
  return slot === AUTOSAVE_SLOT ? 'Autosave' : `Slot ${slot.replace('slot-', '')}`;
}

export function portName(world: World, port: string | null): string {
  if (port === null) return 'At sea';
  return world.ports.find((entry) => entry.id === port)?.name ?? port;
}

export function dateWords(world: World, day: number): string {
  return formatDate(fromDayNumber(day, world.config.startDate));
}

/** Wages owed, with a sign as well as the loss colour. */
export function owedWords(owed: number): string {
  return `⚠ Owed: ${silverWords(owed)}`;
}

export function silverWords(silver: number): string {
  return `${silver.toLocaleString('en-GB')} silver`;
}

export const goodName = (world: World, id: string) => world.goods.find((entry) => entry.id === id)!.name.toLowerCase();

/** The names the news lines use. */
export function namesOf(world: World) {
  return {
    port: (id: string) => portName(world, id),
    good: (id: string) => goodName(world, id),
    settlement: (id: string) => settlementName(world, id),
  };
}

export const settlementName = (world: World, id: string) => world.settlements.find((entry) => entry.id === id)!.name;

/** The name of what a course is making for, or null when it is bound for a point at sea. */
export function boundName(
  world: World, course: { destinationPort: string | null; destinationSettlement?: string | undefined },
): string | null {
  if (course.destinationSettlement !== undefined) return settlementName(world, course.destinationSettlement);
  return course.destinationPort === null ? null : portName(world, course.destinationPort);
}
