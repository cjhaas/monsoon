import { describe, expect, it } from 'vitest';
import type { TileOptions } from '../../src/ui/parts';

describe('the options of a tile', () => {
  it('do not allow a warning on lapis, whose color cannot be read there', () => {
    // The typecheck fails on the line below the comment if the type comes to allow it.
    // @ts-expect-error
    const refused: TileOptions = { label: 'Crew', figure: '9 of 12', onLapis: true, warning: true };
    const allowed: TileOptions = { label: 'Crew', figure: '9 of 12', warning: true };
    expect([refused.onLapis, allowed.warning]).toEqual([true, true]);
  });
});
