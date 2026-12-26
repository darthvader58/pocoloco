import { BrowserWindow, ipcMain, type IpcMainEvent } from 'electron';
import { join } from 'node:path';
import type { SoundId } from '../core/clip.ts';
import type { Point } from '../core/pixels.ts';

export type Scale = 1 | 2 | 3;
export interface Frame {
  pixels: Uint8ClampedArray;
  text: string | null;
  clock: string | null;
  sound: { id: SoundId; volume: number } | null;
}
type PointerKind = 'press' | 'release' | 'menu';

/** Room above Poco for the speech bubble. */
export const BUBBLE = { height: 110, width: 260 };

export const SAFE_PAGE = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } as const;

/** A see-through window for Poco or the ball. It shows finished frames and reports clicks, nothing more. */
export class PetWindow {
  readonly window: BrowserWindow;
  readonly ready: Promise<void>;
  shown = 0;
  private readonly grid: number;
  private readonly bubble: { width: number; height: number };
  private scale: Scale;
  private clickable = false;
  private last = '';
  private at: Point = { x: 0, y: 0 };
  private handlers = new Map<PointerKind, () => void>();

  /** `grid` is the size of the picture in its own pixels. */
  constructor(o: { grid: number; scale: Scale; overFullscreen: boolean; bubble?: { width: number; height: number } }) {
    this.grid = o.grid;
    this.bubble = o.bubble ?? { width: 0, height: 0 };
    this.scale = o.scale;
    const mac = process.platform === 'darwin';
    this.window = new BrowserWindow({
      ...this.size(), show: false, transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true,
      acceptFirstMouse: true, alwaysOnTop: true, enableLargerThanScreen: true, roundedCorners: false, title: 'Poco',
      ...(mac ? { type: 'panel' } : {}),
      webPreferences: { ...SAFE_PAGE, preload: join(import.meta.dirname, 'pet-preload.cjs'), backgroundThrottling: false },
    });
    this.window.setAlwaysOnTop(true, 'screen-saver');
    this.setOverFullscreen(o.overFullscreen);
    this.window.setIgnoreMouseEvents(true);
    ipcMain.on('pet:pointer', this.onPointer);
    ipcMain.on('pet:shown', this.onShown);
    this.ready = this.window.loadFile(join(import.meta.dirname, 'pet.html')).then(() => {
      this.window.webContents.send('pet:size', this.grid, this.scale);
      this.window.showInactive();
    });
  }

  private onPointer = (e: IpcMainEvent, kind: PointerKind): void => {
    if (e.sender === this.window.webContents) this.handlers.get(kind)?.();
  };

  private onShown = (e: IpcMainEvent): void => {
    if (e.sender === this.window.webContents) this.shown++;
  };

  private size(): { width: number; height: number } {
    return { width: Math.max(this.bubble.width, this.grid * this.scale), height: this.grid * this.scale + this.bubble.height };
  }

  on(kind: PointerKind, handler: () => void): void {
    this.handlers.set(kind, handler);
  }

  show(frame: Frame): void {
    const p = frame.pixels;
    // Comparing the picture is cheaper than sending and painting one that has not changed.
    const same = Buffer.from(p.buffer, p.byteOffset, p.byteLength).toString('latin1') + `${frame.text}|${frame.clock}`;
    if (same === this.last && !frame.sound) return;
    this.last = same;
    if (!this.window.isDestroyed()) this.window.webContents.send('pet:frame', frame);
  }

  /** Puts the top left corner of the picture at a point on the screen. */
  moveTo(p: Point): void {
    const { width, height } = this.size();
    const x = Math.round(p.x - (width - this.grid * this.scale) / 2), y = Math.round(p.y - this.bubble.height);
    if (x === this.at.x && y === this.at.y) return;
    this.at = { x, y };
    // Always passing the size stops Windows from slowly growing the window on scaled screens.
    this.window.setBounds({ x, y, width, height });
  }

  setClickable(on: boolean): void {
    if (on === this.clickable) return;
    this.clickable = on;
    this.window.setIgnoreMouseEvents(!on);
  }

  setScale(scale: Scale): void {
    if (scale === this.scale) return;
    this.scale = scale;
    this.last = '';
    this.at = { x: NaN, y: NaN };
    this.window.webContents.send('pet:size', this.grid, scale);
  }

  close(): void {
    ipcMain.off('pet:pointer', this.onPointer);
    ipcMain.off('pet:shown', this.onShown);
    if (!this.window.isDestroyed()) this.window.destroy();
  }

  setOverFullscreen(on: boolean): void {
    if (process.platform !== 'win32') this.window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: on, skipTransformProcessType: true });
  }
}
