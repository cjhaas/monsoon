// The Windows app folder as `npm run package:win` makes it, from the build the screen tests
// have just made.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Installed with @electron/packager, which writes the exe's resources with it.
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';
import { OTHER_ICON, WINDOWS_ICON, iconFile } from '../../src/shell/icon-file';
import { expect, test } from './fixtures';

const root = fileURLToPath(new URL('../..', import.meta.url));

/** The images of the first icon group in an exe, the one Windows shows for the file. */
function exeIcons(path: string): Buffer[] {
  const { entries } = NtExecutableResource.from(NtExecutable.from(readFileSync(path), { ignoreCert: true }));
  const group = Resource.IconGroupEntry.fromEntries(entries)[0]!;
  return group.getIconItemsFromEntries(entries).map((item) => Buffer.from(item.isRaw() ? item.bin : item.generate()));
}

test('the packaged app folder holds the icon for the window and in the exe', () => {
  test.skip(test.info().project.name !== 'electron', 'one packaging is enough');
  test.setTimeout(240_000);
  execFileSync(process.execPath, ['tools/package-win.ts'], { cwd: root, stdio: 'pipe' });
  const app = join(root, 'out', 'Monsoon-win32-x64', 'resources', 'app');
  // The main process looks beside its own file, which the app's package.json names.
  const { main } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')) as { main: string };
  for (const [platform, name] of [['win32', WINDOWS_ICON], ['linux', OTHER_ICON]] as const) {
    const packaged = readFileSync(join(app, dirname(main), iconFile(platform)));
    expect(packaged.equals(readFileSync(join(root, 'src', 'shell', 'icon', name)))).toBe(true);
  }
  const ours = Data.IconFile.from(readFileSync(join(root, 'src', 'shell', 'icon', WINDOWS_ICON))).icons
    .map(({ data }) => Buffer.from(data.isRaw() ? data.bin : data.generate()));
  const theirs = exeIcons(join(root, 'out', 'Monsoon-win32-x64', 'Monsoon.exe'));
  expect(theirs.map((image) => image.length)).toEqual(ours.map((image) => image.length));
  expect(theirs.every((image, i) => image.equals(ours[i]!))).toBe(true);
});
