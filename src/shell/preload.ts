import { contextBridge, ipcRenderer } from 'electron';
import type { MonsoonApi } from './api.ts';

const api: MonsoonApi = {
  saves: {
    list: () => ipcRenderer.invoke('saves:list'),
    read: (slot) => ipcRenderer.invoke('saves:read', slot),
    write: (slot, text) => ipcRenderer.invoke('saves:write', slot, text),
  },
  quit: () => ipcRenderer.send('quit'),
  onCloseAsked: (listener) => void ipcRenderer.on('close-asked', () => listener()),
  closeReady: () => ipcRenderer.send('close-ready'),
};

if (process.argv.includes('--monsoon-smoke')) {
  api.smoke = {
    step: (name, ok, message) => ipcRenderer.send('smoke:step', name, ok, message),
    finish: () => ipcRenderer.send('smoke:finish'),
    changeLoad: process.argv.includes('--monsoon-smoke-change-load'),
    consoleError: process.argv.includes('--monsoon-smoke-console-error'),
  };
}

contextBridge.exposeInMainWorld('monsoon', api);
