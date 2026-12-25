// The Electron main process: one window on the built page, and the save files.

import { app, BrowserWindow, ipcMain, Menu, net, protocol, session } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import config from '../../data/config.json';
import { CHART_COLOURS } from '../chart/palette.ts';
import { createCloseGuard } from './close-guard.ts';
import { iconFile } from './icon-file.ts';
import { createSaveStore } from './save-store.ts';
import { AUTOSAVE_SLOT } from './slots.ts';
import { startSmoke } from './smoke.ts';

/** The page is served under its own scheme, so that "only our own files" means something. */
const ORIGIN = 'app://monsoon';
const pageFolder = join(__dirname, '..', 'ui');

app.setName('Monsoon');
const smoke = app.commandLine.hasSwitch('smoke')
  ? startSmoke(app.commandLine.getSwitchValue('smoke-out'), app.commandLine.getSwitchValue('smoke-data'))
  : null;
// A smoke run has a folder of its own, set by startSmoke: it never sees the real saves.
if (smoke === null) {
  app.setPath('userData', app.commandLine.getSwitchValue('user-data-dir') || join(app.getPath('appData'), 'Monsoon'));
}
// Two copies would write the same saves. The lock goes with the user-data folder.
const first = app.requestSingleInstanceLock();
if (!first) app.exit(0);
app.on('second-instance', () => {
  const [window] = BrowserWindow.getAllWindows();
  if (window === undefined) return;
  if (window.isMinimized()) window.restore();
  window.focus();
});
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

async function serve(request: Request): Promise<Response> {
  const file = normalize(join(pageFolder, decodeURIComponent(new URL(request.url).pathname)));
  if (!file.startsWith(pageFolder + sep)) return new Response(null, { status: 403 });
  try {
    return await net.fetch(pathToFileURL(file).toString());
  } catch {
    return new Response(null, { status: 404 });
  }
}

function handleSaves(): void {
  const store = createSaveStore(join(app.getPath('userData'), 'saves'), config.saveVersionsKept);
  const text = (value: unknown): string => {
    if (typeof value !== 'string') throw new TypeError('Text expected.');
    return value;
  };
  ipcMain.handle('saves:list', () => store.listNewestFirst());
  ipcMain.handle('saves:read', (_event, slot) => store.read(text(slot)));
  // For the tests of the smoke run: read in no other mode.
  const failSave = smoke !== null && process.env['MONSOON_SMOKE_FAIL_SAVE'] !== undefined;
  ipcMain.handle('saves:write', (_event, slot, save) => {
    if (failSave && text(slot) !== AUTOSAVE_SLOT) throw new Error('made to fail by MONSOON_SMOKE_FAIL_SAVE');
    store.write(text(slot), text(save));
  });
  ipcMain.on('quit', () => app.quit());
}

/** What the preload is told of a smoke run. The faults are for the tests of the run itself. */
function smokeArguments(): string[] {
  if (smoke === null) return [];
  return [
    '--monsoon-smoke',
    ...(process.env['MONSOON_SMOKE_CHANGE_LOAD'] === undefined ? [] : ['--monsoon-smoke-change-load']),
    ...(process.env['MONSOON_SMOKE_CONSOLE_ERROR'] === undefined ? [] : ['--monsoon-smoke-console-error']),
  ];
}

function openWindow(): void {
  const window = new BrowserWindow({
    width: 1600,
    height: 900,
    useContentSize: true,
    icon: join(__dirname, iconFile(process.platform)),
    backgroundColor: CHART_COLOURS.ink,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Tells the preload to offer the page the smoke run's calls.
      additionalArguments: smokeArguments(),
    },
  });
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11') return;
    event.preventDefault();
    window.setFullScreen(!window.isFullScreen());
  });
  const guard = createCloseGuard({
    ask: () => window.webContents.send('close-asked'),
    close: () => window.close(),
    after: (ms, then) => {
      const timer = setTimeout(then, ms);
      return () => clearTimeout(timer);
    },
  });
  window.on('close', (event) => {
    if (guard.requested()) event.preventDefault();
  });
  window.webContents.ipc.on('close-ready', () => guard.answered());
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  smoke?.watch(window);
  window.loadURL(`${ORIGIN}/index.html`).catch((error: unknown) => smoke?.fail('load page', String(error)));
}

void app.whenReady().then(() => {
  // A second copy is already on its way out.
  if (!first) return;
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  protocol.handle('app', serve);
  handleSaves();
  openWindow();
}).catch((error: unknown) => {
  if (smoke === null) throw error;
  smoke.fail('start', String(error));
});

app.on('window-all-closed', () => app.quit());
