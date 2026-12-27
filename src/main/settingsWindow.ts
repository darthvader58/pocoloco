import { app, BrowserWindow, ipcMain, nativeTheme, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import type { Clip } from '../core/clip.ts';
import type { State } from '../preload/settings.ts';
import { SAFE_PAGE } from './petWindow.ts';

/** The only two addresses that can ever be opened, both in other apps. */
const PLACES: Record<string, string> = {
  permission: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  project: 'https://github.com/darthvader58/pocoloco',
};

/** The window where everything about Poco can be changed. */
export class SettingsWindow {
  private readonly o: { state: () => State; clips: () => Clip[]; change: (raw: unknown) => void; play: (id: string) => void; report: (problem: string) => void };
  window: BrowserWindow | null = null;

  constructor(o: SettingsWindow['o']) {
    this.o = o;
    const mine = (e: IpcMainEvent | IpcMainInvokeEvent) => this.window !== null && !this.window.isDestroyed() && e.sender === this.window.webContents;
    ipcMain.handle('settings:get', e => (mine(e) ? o.state() : null));
    ipcMain.handle('settings:clips', e => (mine(e) ? o.clips() : []));
    ipcMain.on('settings:patch', (e, raw: unknown) => { if (mine(e)) o.change(raw); });
    ipcMain.on('settings:play', (e, id: unknown) => { if (mine(e) && typeof id === 'string') o.play(id); });
    ipcMain.on('settings:open', (e, what: unknown) => {
      const place = typeof what === 'string' && Object.hasOwn(PLACES, what) ? PLACES[what] : undefined;
      if (mine(e) && place) void shell.openExternal(place);
    });
  }

  async open(show = true): Promise<void> {
    if (this.window) { this.window.show(); this.window.focus(); return; }
    const window = this.window = new BrowserWindow({
      width: 900, height: 660, minWidth: 740, minHeight: 480, show: false, title: 'Poco', fullscreenable: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#141a33' : '#ffffff', autoHideMenuBar: true,
      webPreferences: { ...SAFE_PAGE, preload: join(import.meta.dirname, 'settings-preload.cjs') },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', e => e.preventDefault());
    window.webContents.on('console-message', e => { if (e.level === 'error') this.o.report(e.message); });
    window.on('closed', () => { this.window = null; });
    await window.loadFile(join(import.meta.dirname, 'settings.html'));
    if (!show || window.isDestroyed()) return;
    window.show();
    app.focus({ steal: true });
  }

  /** Tells the window that something changed, wherever it was changed. */
  refresh(): void {
    if (this.window && !this.window.isDestroyed()) this.window.webContents.send('settings:changed', this.o.state());
  }

  close(): void { this.window?.destroy(); }
}
