import { globalShortcut, systemPreferences } from 'electron';
import { accelerator, SHORTCUTS, type Shortcut } from '../core/shortcuts.ts';
import type { Settings } from '../core/settings.ts';
import { startInput, type Input } from './input.ts';

const MAC = process.platform === 'darwin';

/**
 * Keyboard shortcuts that work in every app. Normally the system hands them to Poco alone. When
 * listening alongside other apps is on, and allowed, those apps receive the keys as well.
 */
export class Keys {
  private readonly o: { settings: () => Settings; /** Leaves the real keyboard alone. */ pretend?: boolean; run: (s: Shortcut) => void; key: () => void; wheel: () => void; click: () => void; changed: (listening: boolean) => void };
  private input: Input | null = null;
  private working = false;
  private again = false;
  private registered = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(o: Keys['o']) { this.o = o; }

  get listening(): boolean { return this.input !== null; }

  /** Brings everything in line with the settings. Tries again every few seconds while permission is missing. */
  async update(): Promise<void> {
    // A change that comes while listening is starting must not get lost.
    if (this.o.pretend) return;
    if (this.working) { this.again = true; return; }
    this.working = true;
    clearTimeout(this.timer);
    const { typing, shortcuts } = this.o.settings();
    if (!typing && this.input) { this.input.stop(); this.input = null; }
    if (typing && !this.input) {
      const input = await startInput({
        mac: MAC,
        trusted: () => !MAC || systemPreferences.isTrustedAccessibilityClient(false),
        load: async () => await import('uiohook-napi') as never,
        on: { key: this.o.key, wheel: this.o.wheel, click: this.o.click, shortcut: s => { if (this.o.settings().shortcuts) this.o.run(s); } },
      });
      if (input.status === 'on') this.input = input;
      else if (input.status === 'needs-permission') this.timer = setTimeout(() => void this.update(), 3000);
    }
    const register = shortcuts && !this.input;
    if (register !== this.registered) {
      this.registered = register;
      globalShortcut.unregisterAll();
      // One that another app already owns is left to that app.
      if (register) for (const s of SHORTCUTS) globalShortcut.register(accelerator(s.letter, MAC), () => this.o.run(s));
    }
    this.o.changed(this.listening);
    this.working = false;
    if (this.again) { this.again = false; await this.update(); }
  }

  /** Lets the system ask for permission. Only call this when the user asked for it. */
  askPermission(): void {
    if (MAC && !this.o.pretend) systemPreferences.isTrustedAccessibilityClient(true);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.input?.stop();
    this.input = null;
    globalShortcut.unregisterAll();
  }
}
