import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, LEAST_CONTRAST, TEXT_PAIRS } from '../../src/ui/contrast';
import { outlookWords, sinceWords } from '../../src/ui/port-words';
import { buyRefusal, holdFree, holdParts, holdUsed, mostBuyable } from '../../src/sim';
import { newState, testWorld } from './helpers';

const world = testWorld();

describe('since your last visit', () => {
  it('says dearer, cheaper, the same or a first visit, with an arrow and a signed number', () => {
    expect(sinceWords(120, 100)).toEqual({ text: '▲ +20, dearer', way: 'dearer' });
    expect(sinceWords(93, 100)).toEqual({ text: '▼ −7, cheaper', way: 'cheaper' });
    expect(sinceWords(100, 100)).toEqual({ text: '＝ 0, the same', way: null });
    expect(sinceWords(100, undefined)).toEqual({ text: 'First visit', way: null });
  });
});

describe('the wind outlook', () => {
  const say = (earliest: number, latest: number) =>
    outlookWords({ id: 'x', name: 'The turn', earliest: 100 + earliest, latest: 100 + latest }, 100);

  it('is given in weeks when far enough off, rounded outward', () => {
    expect(say(21, 35)).toBe('The turn in 3 to 5 weeks');
    expect(say(10, 30)).toBe('The turn in 1 to 5 weeks');
  });

  it('is given in days when near, or when weeks would not tell the ends apart', () => {
    expect(say(3, 20)).toBe('The turn in 3 to 20 days');
    expect(say(8, 12)).toBe('The turn in 8 to 12 days');
  });

  it('names the one day when the earliest and latest are the same', () => {
    expect(say(21, 21)).toBe('The turn in 21 days');
    expect(say(1, 1)).toBe('The turn in 1 day');
  });
});

describe('text colours', () => {
  const tokens = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8');
  const colour = (name: string) => {
    const found = new RegExp(`--colour-${name}: (#[0-9A-Fa-f]{6});`).exec(tokens);
    if (!found) throw new Error(`No token --colour-${name}`);
    return found[1]!;
  };

  it('contrast is measured as WCAG measures it', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  it.each(TEXT_PAIRS)('%s on %s can be read', (text, background) => {
    expect(contrast(colour(text), colour(background))).toBeGreaterThanOrEqual(LEAST_CONTRAST);
  });
});

describe('the port pictures', () => {
  it('are all there', () => {
    for (const port of world.ports) {
      expect(existsSync(new URL(`../../src/ui/assets/ports/${port.picture}`, import.meta.url)), port.picture).toBe(true);
    }
  });
});

describe('what the market screen asks', () => {
  it('the most that can be bought: that many is let through and one more is not', () => {
    let bySilver = 0;
    let byHold = 0;
    for (const silver of [0, 50, 3000, 1_000_000]) {
      const state = Object.assign(newState(world, 3), { silver });
      for (const { id, holdSpace } of world.goods) {
        const most = mostBuyable(world, state, id);
        if (most > 0) expect(buyRefusal(world, state, id, most)).toBeNull();
        expect(buyRefusal(world, state, id, most + 1)).not.toBeNull();
        if ((most + 1) * holdSpace > holdFree(world, state)) byHold += 1;
        else bySilver += 1;
      }
    }
    expect(bySilver).toBeGreaterThan(0);
    expect(byHold).toBeGreaterThan(0);
  });

  it('how the hold is shared out: the parts make the whole', () => {
    const state = newState(world, 3);
    state.cargo['pepper'] = 4;
    state.food = 41;
    const parts = holdParts(world, state);
    expect(parts.cargo).toBe(4 * world.goods.find((good) => good.id === 'pepper')!.holdSpace);
    expect(parts.food).toBe(Math.ceil(41 / world.upkeep.foodRationsPerHoldUnit));
    expect(parts.cargo + parts.food + parts.water).toBe(holdUsed(world, state));
  });
});
