import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SIZES = [16, 24, 32, 48, 64, 128, 256];

describe('the icon', () => {
  it('is an ICO file of seven PNG images, one for each size Windows asks for', () => {
    const ico = readFileSync(new URL('../../src/shell/icon/icon.ico', import.meta.url));
    // Reserved 0, then type 1 for an icon, then the number of images.
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, SIZES.length]);
    const entries = SIZES.map((_, i) => {
      const at = 6 + 16 * i;
      const length = ico.readUInt32LE(at + 8);
      const offset = ico.readUInt32LE(at + 12);
      return { width: ico[at]! || 256, height: ico[at + 1]! || 256, offset, length, png: ico.subarray(offset, offset + length) };
    });
    expect(entries.map((entry) => [entry.width, entry.height])).toEqual(SIZES.map((size) => [size, size]));
    let next = 6 + 16 * SIZES.length;
    for (const { width, offset, length, png } of entries) {
      expect(offset).toBe(next);
      next += length;
      expect(png.subarray(0, 8)).toEqual(PNG_SIGNATURE);
      // The image's own width and height, from its first chunk.
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, width]);
    }
    expect(ico.length).toBe(next);
  });
});
