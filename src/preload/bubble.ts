import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  onText: (fn: (text: string) => void): void => { ipcRenderer.on('bubble:text', (_e, text: string) => fn(text)); },
  onTail: (fn: (x: number, below: boolean) => void): void => { ipcRenderer.on('bubble:tail', (_e, x: number, below: boolean) => fn(x, below)); },
  size: (width: number, height: number): void => ipcRenderer.send('bubble:size', width, height),
  click: (): void => ipcRenderer.send('bubble:click'),
};
export type BubbleBridge = typeof bridge;
contextBridge.exposeInMainWorld('bubble', bridge);
