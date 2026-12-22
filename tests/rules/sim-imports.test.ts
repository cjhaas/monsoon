import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const simDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/sim');

const allowedPackages = ['zod'];
const forbiddenWords = ['Math\\.random', 'Date', 'window', 'document', 'setTimeout', 'performance'];

const importPatterns = [
  // import ... from 'x' and export ... from 'x'
  /\b(?:import|export)\b[^'";()=]*?\bfrom\s*['"]([^'"\n]+)['"]/g,
  // import 'x'
  /\bimport\s*['"]([^'"\n]+)['"]/g,
  // import('x') and require('x')
  /\b(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]/g,
  // /// <reference path="x" /> and types="x"
  /\/\/\/\s*<reference\s+(?:path|types)\s*=\s*['"]([^'"\n]+)['"]/g,
];
// import(someVariable): the target cannot be checked, so it is refused.
const computedImport = /\b(?:import|require)\s*\(\s*(?!['"\s])/;

function isAllowed(specifier: string, file: string): boolean {
  if (specifier.startsWith('.')) {
    const path = relative(simDir, resolve(dirname(file), specifier));
    return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
  }
  return allowedPackages.some((name) => specifier === name || specifier.startsWith(`${name}/`));
}

function violations(source: string, file: string): string[] {
  const found: string[] = [];
  for (const pattern of importPatterns) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1] ?? '';
      if (!isAllowed(specifier, file)) found.push(`imports "${specifier}"`);
    }
  }
  if (computedImport.test(source)) found.push('has an import with a computed target');
  for (const word of forbiddenWords) {
    if (new RegExp(`\\b${word}\\b`).test(source)) found.push(`mentions ${word.replace('\\', '')}`);
  }
  return found;
}

describe('src/sim is pure logic', () => {
  const files = readdirSync(simDir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => resolve(simDir, name));

  it('has files to scan', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('imports only from itself and zod, and uses no clock, DOM or unseeded random', () => {
    const problems = files.flatMap((file) =>
      violations(readFileSync(file, 'utf8'), file).map(
        (problem) => `${relative(simDir, file)} ${problem}`,
      ),
    );
    expect(problems).toEqual([]);
  });

  // The checker itself is tested, so a broken pattern cannot pass silently.
  const nested = resolve(simDir, 'deep/file.ts');

  it.each([
    "import { x } from '../../ui/index.ts';",
    "import {\n  x,\n} from '../../chart/index.ts';",
    "export * from '../../shell/index.ts';",
    "import type { Stats } from 'node:fs';",
    "import 'electron';",
    "const m = await import('vite');",
    "const fs = require('fs');",
    "import data from '../../../data/config.json';",
    '/// <reference types="node" />',
    'const m = await import(name);',
    'const r = Math.random();',
    'const now = Date.now();',
    'window.alert();',
    'document.title;',
    'setTimeout(() => {}, 1);',
    'performance.now();',
  ])('refuses %s', (source) => {
    expect(violations(source, nested)).not.toEqual([]);
  });

  it.each([
    "import { z } from 'zod';",
    "import { x } from '../index.ts';",
    "export { y } from './other.ts';",
    'const updated = advanceDate;',
  ])('allows %s', (source) => {
    expect(violations(source, nested)).toEqual([]);
  });
});
