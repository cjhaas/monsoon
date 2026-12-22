import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHART_COLOURS } from '../../src/chart/palette';
import { createBrowserApi } from '../../src/shell/browser-api';
import { loadWorld } from '../../src/ui/load-world';
import { fitStage } from '../../src/ui/scale';
import { chooseSeed } from '../../src/ui/seed';
import { rawData } from './helpers';

describe('the stage scale', () => {
  it.each([
    ['the design size', 1920, 1080, { scale: 1, left: 0, top: 0 }],
    ['a smaller window of the same shape', 1280, 720, { scale: 2 / 3, left: 0, top: 0 }],
    ['a wide window', 2560, 1080, { scale: 1, left: 320, top: 0 }],
    ['a tall window', 960, 1000, { scale: 0.5, left: 0, top: 230 }],
  ])('fits %s whole and centred', (_name, width, height, fit) => {
    const made = fitStage(width, height);
    expect(made.scale).toBeCloseTo(fit.scale, 10);
    expect(made.left).toBeCloseTo(fit.left, 6);
    expect(made.top).toBeCloseTo(fit.top, 6);
  });
});

describe('the browser stand-in', () => {
  const storage = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    };
  };

  it.each([0, 2, 5])('keeps the latest and exactly %i earlier versions', async (versionsKept) => {
    const { saves } = createBrowserApi(storage(), versionsKept);
    for (let i = 1; i <= 8; i += 1) await saves.write('slot-1', `save ${i}`);
    const expected = Array.from({ length: versionsKept + 1 }, (_, i) => ({ version: i === 0 ? 'latest' : i, text: `save ${8 - i}` }));
    expect(await saves.read('slot-1')).toEqual(expected);
  });

  it('lists the slots, the most lately written first', async () => {
    const { saves } = createBrowserApi(storage(), 1);
    expect(await saves.list()).toEqual([]);
    await saves.write('slot-2', 'a');
    await saves.write('autosave', 'b');
    await saves.write('slot-2', 'c');
    expect(await saves.list()).toEqual(['slot-2', 'autosave']);
    expect(await saves.read('slot-3')).toEqual([]);
  });

  it.each(['../out', 'a.1', '', 'slot 1'])('refuses the slot name "%s"', async (slot) => {
    const host = createBrowserApi(storage(), 1);
    await expect(host.saves.write(slot, 'x')).rejects.toThrow(/Not a save slot name/);
    await expect(host.saves.read(slot)).rejects.toThrow(/Not a save slot name/);
    expect(await host.saves.list()).toEqual([]);
  });

  it('cannot quit', () => {
    expect(createBrowserApi(storage(), 1).quit).toBeUndefined();
  });
});

describe('the start of the page', () => {
  it('builds the world from good data', () => {
    expect(loadWorld(rawData()).ok).toBe(true);
  });

  it('reports the problems of broken data', () => {
    const files = rawData();
    delete files['ports.json'];
    const result = loadWorld(files);
    expect(result.ok ? [] : result.problems).toContain('ports.json: file is missing');
  });

  it('takes the seed from the address, or draws one', () => {
    expect(chooseSeed('?seed=42')).toBe(42);
    for (const search of ['', '?seed=', '?seed=-1', '?seed=1.5', '?seed=4294967296']) {
      const seed = chooseSeed(search);
      expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffff_ffff).toBe(true);
    }
  });
});

describe('the chart colours', () => {
  it('are those of the screen tokens', () => {
    const tokens = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8');
    for (const [name, colour] of Object.entries(CHART_COLOURS)) expect(tokens, name).toContain(colour);
  });
});
