import { BrowserWindow, ipcMain, type IpcMainEvent } from 'electron';
import { join } from 'node:path';
import { placeBubble } from '../core/bubble.ts';
import type { Area } from '../core/motion.ts';
import type { Point } from '../core/pixels.ts';
import { SAFE_PAGE } from './petWindow.ts';
import { reviveAfterCrash } from './revive.ts';

/** Poco's speech bubble. Its own window, so that it always fits on the screen, wherever Poco is. */
export class BubbleWindow {
  readonly window: BrowserWindow;
  ready: Promise<void>;
  private readonly onClick: () => void;
  private text: string | null = null;
  private size: { width: number; height: number } | null = null;
  private at = '';
  /** Whether there is something to click away. Otherwise clicks go to the app below. */
  clickable = false;

  constructor(o: { overFullscreen: boolean; onClick: () => void }) {
    this.onClick = o.onClick;
    this.window = new BrowserWindow({
      width: 240, height: 110, show: false, transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true,
      acceptFirstMouse: true, alwaysOnTop: true, enableLargerThanScreen: true, roundedCorners: false, title: 'Poco says',
      ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { ...SAFE_PAGE, preload: join(import.meta.dirname, 'bubble-preload.cjs') },
    });
    this.window.setAlwaysOnTop(true, 'screen-saver');
    this.setOverFullscreen(o.overFullscreen);
    this.window.setIgnoreMouseEvents(true);
    ipcMain.on('bubble:size', this.onSize);
    ipcMain.on('bubble:click', this.clicked);
    this.ready = this.load();
    reviveAfterCrash(this.window, () => { this.text = this.size = null; this.at = ''; this.ready = this.load(); });
  }

  private load(): Promise<void> { return this.window.loadFile(join(import.meta.dirname, 'bubble.html')); }

  private onSize = (e: IpcMainEvent, width: number, height: number): void => {
    if (this.window.isDestroyed() || e.sender !== this.window.webContents || this.text === null) return;
    this.size = { width, height };
    this.at = '';
  };

  private clicked = (e: IpcMainEvent): void => { if (!this.window.isDestroyed() && e.sender === this.window.webContents) this.onClick(); };

  get visible(): boolean { return !this.window.isDestroyed() && this.window.isVisible(); }

  /** Shows text beside Poco, or hides the bubble when there is none. Call on every step. */
  say(text: string | null, clickable: boolean, poco: Point & { size: number }, area: Area): void {
    if (this.window.isDestroyed() || this.window.webContents.isCrashed()) return;
    if (clickable !== this.clickable) { this.clickable = clickable; this.window.setIgnoreMouseEvents(!clickable); }
    if (text === null) { this.hide(); return; }
    if (text !== this.text) {
      this.text = text;
      void this.ready.then(() => { if (this.text === text) this.window.webContents.send('bubble:text', text); });
    }
    if (!this.size) return;
    const p = placeBubble(this.size, poco, area), at = `${p.x},${p.y},${p.tail},${p.below}`;
    if (at === this.at) return;
    this.at = at;
    this.window.setBounds({ x: p.x, y: p.y, ...this.size });
    this.window.webContents.send('bubble:tail', p.tail, p.below);
    if (!this.window.isVisible()) this.window.showInactive();
  }

  /** Takes the words away. The next ones are measured and placed anew. */
  hide(): void {
    if (this.text === null || this.window.isDestroyed()) return;
    this.text = this.size = null;
    this.window.hide();
  }

  setOverFullscreen(on: boolean): void {
    if (process.platform !== 'win32') this.window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: on, skipTransformProcessType: true });
  }

  close(): void {
    ipcMain.off('bubble:size', this.onSize);
    ipcMain.off('bubble:click', this.clicked);
    if (!this.window.isDestroyed()) this.window.destroy();
  }
}
