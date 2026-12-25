// Draws src/shell/icon.svg with Playwright's Chromium at each size Windows asks for, and puts
// the PNGs into one ICO file. The made files are kept in the tree, so that building and
// packaging need no browser. Chromium runs headless, so no window opens.

import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICON_SIZES, icoFile } from './lib/ico.ts';

const shell = fileURLToPath(new URL('../src/shell/', import.meta.url));
const out = join(shell, 'icon');
const svg = readFileSync(join(shell, 'icon.svg'), 'utf8');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const pngs = [];
  for (const size of ICON_SIZES) {
    await page.setViewportSize({ width: size, height: size });
    const sized = svg.replace('width="256" height="256"', `width="${size}" height="${size}"`);
    await page.setContent(`<body style="margin:0;display:grid">${sized}</body>`);
    const png = await page.screenshot({ omitBackground: true });
    writeFileSync(join(out, `icon-${size}.png`), png);
    pngs.push({ size, png });
  }
  writeFileSync(join(out, 'icon.ico'), icoFile(pngs));
  console.log(`Made ${ICON_SIZES.length} PNGs and icon.ico in ${out}`);
} finally {
  await browser.close();
}
