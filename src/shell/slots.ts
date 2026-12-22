// Save slot names. No Node imports: the page and the browser stand-in use these too.

export const AUTOSAVE_SLOT = 'autosave';

export const SLOT_NAME = /^[A-Za-z0-9-]+$/;

/** The autosave slot and the manual ones. */
export function slotNames(manualSlots: number): string[] {
  return [AUTOSAVE_SLOT, ...Array.from({ length: manualSlots }, (_, i) => `slot-${i + 1}`)];
}
