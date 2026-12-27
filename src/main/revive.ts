import type { BrowserWindow } from 'electron';

const FIRST = 500, LONGEST = 60_000;

/** Loads a window's page again after it crashed, and waits longer each time it happens. */
export function reviveAfterCrash(window: BrowserWindow, load: () => void): void {
  let wait = FIRST;
  window.webContents.on('render-process-gone', (_e, { reason }) => {
    if (reason === 'clean-exit') return;
    setTimeout(() => { if (!window.isDestroyed()) load(); }, wait);
    wait = Math.min(LONGEST, wait * 2);
  });
}
