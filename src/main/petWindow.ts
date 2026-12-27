import { BrowserWindow, ipcMain, type IpcMainEvent } from 'electron';
import { join } from 'node:path';
import type { SoundId } from '../core/clip.ts';
import type { Point } from '../core/pixels.ts';
import { reviveAfterCrash } from './revive.ts';

export interface Frame {
  pixels: Uint8ClampedArray;
  /** Which of two colors the lines have, or null for a picture in many colors. */
  line: 'dark' | 'light' | null;
  sound: { id: SoundId; volume: number } | null;
}
type PointerKind = 'press' | 'release' | 'menu';

export const SAFE_PAGE = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } as const;

/** A see-through window for Poco or the ball. It shows finished frames and reports clicks, nothing more. */
export class PetWindow {
  readonly window: BrowserWindow;
  readonly ready: Promise<void>;
  shown = 0;
  private readonly grid: number;
  private scale: number;
  private clickable = false;
  private last = '';
  private at: Point = { x: 0, y: 0 };
  private handlers = new Map<PointerKind, () => void>();

  /** `grid` is the size of the picture in its own pixels, and `scale` how many screen pixels each of them fills. */
  constructor(o: { grid: number; scale: number; overFullscreen: boolean }) {
    this.grid = o.grid;
    this.scale = o.scale;
    const mac = process.platform === 'darwin';
    this.window = new BrowserWindow({
      ...this.size(), show: false, transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true,
      acceptFirstMouse: true, alwaysOnTop: true, enableLargerThanScreen: true, roundedCorners: false, title: 'Poco',
      ...(mac ? { type: 'panel' } : {}),
      webPreferences: { ...SAFE_PAGE, preload: join(import.meta.dirname, 'pet-preload.cjs'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.window.setAlwaysOnTop(true, 'screen-saver');
    this.setOverFullscreen(o.overFullscreen);
    this.window.setIgnoreMouseEvents(true);
    ipcMain.on('pet:pointer', this.onPointer);
    ipcMain.on('pet:shown', this.onShown);
    this.ready = this.load();
    reviveAfterCrash(this.window, () => void this.load());
  }

  private async load(): Promise<void> {
    await this.window.loadFile(join(import.meta.dirname, 'pet.html'));
    this.last = '';
    this.window.webContents.send('pet:size', this.grid, this.scale);
    this.window.showInactive();
  }

  private onPointer = (e: IpcMainEvent, kind: PointerKind): void => {
    if (this.isMine(e)) this.handlers.get(kind)?.();
  };

  private onShown = (e: IpcMainEvent): void => {
    if (this.isMine(e)) this.shown++;
  };

  /** A message can still arrive just after its window closed. */
  private isMine(e: IpcMainEvent): boolean {
    return !this.window.isDestroyed() && e.sender === this.window.webContents;
  }

  private size(): { width: number; height: number } {
    const side = Math.ceil(this.grid * this.scale - 0.001);
    return { width: side, height: side };
  }

  on(kind: PointerKind, handler: () => void): void {
    this.handlers.set(kind, handler);
  }

  show(frame: Frame): void {
    // A page that crashed gets the whole picture once it is back.
    if (this.window.isDestroyed() || this.window.webContents.isCrashed()) return;
    const p = frame.pixels;
    // Comparing the picture is cheaper than sending and painting one that has not changed.
    const same = Buffer.from(p.buffer, p.byteOffset, p.byteLength).toString('latin1');
    if (same === this.last && !frame.sound) return;
    this.last = same;
    this.window.webContents.send('pet:frame', frame);
  }

  /** Puts the top left corner of the picture at a point on the screen. */
  moveTo(p: Point): void {
    const { width, height } = this.size();
    const x = Math.round(p.x), y = Math.round(p.y);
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

  setScale(scale: number): void {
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
