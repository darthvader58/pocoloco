import { contextBridge, ipcRenderer } from 'electron';
import type { Frame } from '../main/petWindow.ts';

const bridge = {
  onFrame: (fn: (frame: Frame) => void): void => { ipcRenderer.on('pet:frame', (_e, frame: Frame) => fn(frame)); },
  onScale: (fn: (scale: number) => void): void => { ipcRenderer.on('pet:scale', (_e, scale: number) => fn(scale)); },
  pointer: (kind: 'press' | 'release' | 'menu'): void => ipcRenderer.send('pet:pointer', kind),
  shown: (): void => ipcRenderer.send('pet:shown'),
};
export type PetBridge = typeof bridge;
contextBridge.exposeInMainWorld('pet', bridge);
