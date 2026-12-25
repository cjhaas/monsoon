// The window's icon, as the build puts it beside the main process's file and as packaging
// carries it into the app folder. Windows takes the ICO; Electron elsewhere takes a PNG.

export const WINDOWS_ICON = 'icon.ico';
export const OTHER_ICON = 'icon-256.png';

export const iconFile = (platform: string): string => (platform === 'win32' ? WINDOWS_ICON : OTHER_ICON);
