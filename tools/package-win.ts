// Makes out/Monsoon-win32-x64/ with Monsoon.exe. The app inside is dist/ and a minimal
// package.json: everything it needs is bundled into dist by the build.

import { packager } from '@electron/packager';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appManifest } from './lib/windows.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const json = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));

const stage = join(root, 'out', 'stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const manifest = appManifest(json('package.json'));
writeFileSync(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
cpSync(join(root, 'dist'), join(stage, 'dist'), { recursive: true });

const [folder] = await packager({
  dir: stage,
  out: join(root, 'out'),
  name: 'Monsoon',
  executableName: 'Monsoon',
  // Written into the exe's resources, in place of Electron's.
  icon: join(root, 'src', 'shell', 'icon', 'icon.ico'),
  // Otherwise the packager insists on an author in package.json.
  win32metadata: { CompanyName: 'Monsoon' },
  platform: 'win32',
  arch: 'x64',
  appVersion: manifest.version,
  electronVersion: json('node_modules/electron/package.json').version,
  download: { cacheRoot: join(root, 'tools', '.cache', 'electron') },
  // There is nothing to prune: the stage has no node_modules.
  prune: false,
  asar: false,
  overwrite: true,
});
rmSync(stage, { recursive: true, force: true });
console.log(`Made ${folder}`);
