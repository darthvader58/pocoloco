import { contextBridge, ipcRenderer } from 'electron';
import type { Clip } from '../core/clip.ts';
import type { Settings } from '../core/settings.ts';

/** `listening` is true while Poco hears keys alongside other apps. `problem` tells why an agent could not be connected, and `notes` why there is nothing to watch right now. */
export interface State { settings: Settings; listening: boolean; problem: string; notes: { docker: string; kubernetes: string } }
type Deep<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: Deep<T[K]> } : T;
export type Change = Deep<Settings>;

const bridge = {
  get: (): Promise<State> => ipcRenderer.invoke('settings:get') as Promise<State>,
  clips: (): Promise<Clip[]> => ipcRenderer.invoke('settings:clips') as Promise<Clip[]>,
  patch: (change: Change): void => ipcRenderer.send('settings:patch', change),
  play: (id: string): void => ipcRenderer.send('settings:play', id),
  open: (what: 'permission' | 'project'): void => ipcRenderer.send('settings:open', what),
  onChange: (fn: (state: State) => void): void => { ipcRenderer.on('settings:changed', (_e, state: State) => fn(state)); },
};
export type SettingsBridge = typeof bridge;
contextBridge.exposeInMainWorld('poco', bridge);
