// A picture to draw on (rectangles, lines, text) and save as PNG.

import { encodePng } from './png.ts';

// 5 x 7 glyphs, one number per row, the high bit of five being the left column.
const FONT: Record<string, readonly number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 14], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 27, 17], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [31, 2, 4, 2, 1, 17, 14], '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8], '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12], '-': [0, 0, 0, 14, 0, 0, 0], ' ': [0, 0, 0, 0, 0, 0, 0],
};

export class Picture {
  readonly width: number;
  readonly height: number;
  private readonly pixels: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height * 3);
  }

  /** `colour` is "#RRGGBB". Parts outside the picture are ignored. */
  rect(x: number, y: number, width: number, height: number, colour: string): void {
    const value = Number.parseInt(colour.slice(1), 16);
    const left = Math.max(0, Math.round(x));
    const top = Math.max(0, Math.round(y));
    const right = Math.min(this.width, Math.round(x + width));
    const bottom = Math.min(this.height, Math.round(y + height));
    for (let row = top; row < bottom; row += 1) {
      for (let column = left; column < right; column += 1) {
        const at = (row * this.width + column) * 3;
        this.pixels[at] = value >> 16;
        this.pixels[at + 1] = (value >> 8) & 0xff;
        this.pixels[at + 2] = value & 0xff;
      }
    }
  }

  line(x1: number, y1: number, x2: number, y2: number, colour: string, thickness = 1): void {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))));
    for (let i = 0; i <= steps; i += 1) {
      const x = x1 + ((x2 - x1) * i) / steps;
      const y = y1 + ((y2 - y1) * i) / steps;
      this.rect(x - thickness / 2, y - thickness / 2, thickness, thickness, colour);
    }
  }

  /** A line with a two-stroke head at (x2, y2). */
  arrow(x1: number, y1: number, x2: number, y2: number, colour: string, thickness = 1, head = 4): void {
    this.line(x1, y1, x2, y2, colour, thickness);
    const back = Math.atan2(y1 - y2, x1 - x2);
    for (const side of [-0.5, 0.5]) {
      this.line(x2, y2, x2 + head * Math.cos(back + side), y2 + head * Math.sin(back + side), colour, thickness);
    }
  }

  textWidth(text: string, scale = 1): number {
    return Math.max(0, text.length * 6 - 1) * scale;
  }

  /** Capitals, digits, hyphen and space; lower case is drawn as capitals. */
  text(x: number, y: number, text: string, colour: string, scale = 1): void {
    [...text.toUpperCase()].forEach((letter, index) => {
      const glyph = FONT[letter];
      if (glyph === undefined) throw new RangeError(`No glyph for "${letter}"`);
      glyph.forEach((bits, row) => {
        for (let column = 0; column < 5; column += 1) {
          if (bits & (16 >> column)) {
            this.rect(x + (index * 6 + column) * scale, y + row * scale, scale, scale, colour);
          }
        }
      });
    });
  }

  toPng(): Buffer {
    return encodePng(this.width, this.height, this.pixels);
  }
}
