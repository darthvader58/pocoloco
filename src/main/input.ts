import { shortcutFor, type KeyPress, type Shortcut } from '../core/shortcuts.ts';

interface Hook {
  on(name: 'keydown' | 'keyup', fn: (e: KeyPress) => void): unknown;
  on(name: 'wheel' | 'mousedown', fn: () => void): unknown;
  removeAllListeners?(): unknown;
  start(): void;
  stop(): void;
}
export interface Input { status: 'on' | 'needs-permission' | 'unavailable'; stop(): void }

/**
 * Listens alongside other apps, which still receive everything. Poco counts key presses, and
 * only looks at which key it was while the two shortcut keys are held.
 */
export async function startInput(o: {
  trusted: () => boolean;
  load: () => Promise<{ uIOhook: Hook; UiohookKey: Record<string, number> }>;
  mac: boolean;
  on: { key(): void; wheel(): void; click(): void; shortcut(s: Shortcut): void };
}): Promise<Input> {
  const off = (status: Input['status']): Input => ({ status, stop: () => {} });
  if (!o.trusted()) return off('needs-permission');
  try {
    const { uIOhook: hook, UiohookKey: codes } = await o.load();
    // Holding a key down repeats it. Two at once are allowed, because fast typing overlaps.
    let held = 0, used = false;
    hook.on('keydown', e => {
      const shortcut = shortcutFor(e, codes, o.mac);
      if (shortcut) { if (!used) o.on.shortcut(shortcut); used = true; return; }
      // Copying, switching apps and the like are not typing.
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (held++ < 2) o.on.key();
    });
    hook.on('keyup', () => { held = 0; used = false; });
    hook.on('wheel', () => o.on.wheel());
    hook.on('mousedown', () => o.on.click());
    hook.start();
    return { status: 'on', stop: () => { hook.removeAllListeners?.(); hook.stop(); } };
  } catch {
    return off('unavailable');
  }
}
