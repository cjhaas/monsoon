// Save slot names. No Node imports: the page and the browser stand-in use these too.

export const AUTOSAVE_SLOT = 'autosave';

export const SLOT_NAME = /^[A-Za-z0-9-]+$/;

const RETIRED_PREFIX = 'retired-';

/**
 * The slot that keeps one retired career. `career` tells it from every other, so that no
 * career replaces another, and neither the autosave nor the player's saves write there.
 */
export const retiredSlot = (career: string) => `${RETIRED_PREFIX}${career}`;
export const isRetiredSlot = (slot: string) => slot.startsWith(RETIRED_PREFIX);

/** The autosave slot and the manual ones. */
export function slotNames(manualSlots: number): string[] {
  return [AUTOSAVE_SLOT, ...Array.from({ length: manualSlots }, (_, i) => `slot-${i + 1}`)];
}
