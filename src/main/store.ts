import { mkdirSync, readFileSync, renameSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cleanPatch, DEFAULTS, parseSettings, type Settings } from '../core/settings.ts';

const WAIT = 300;

/** Keeps the settings in one file and saves changes shortly after they happen. */
export class Store {
  readonly dir: string;
  private readonly file: string;
  private readonly report: (problem: string) => void;
  private settings: Settings;
  private readonly defaults: Settings;
  private unsaved = false;
  /** True when there is a file that cannot be read right now. It is left alone until the next start. */
  private locked = false;
  private timer: NodeJS.Timeout | undefined;
  private saving: Promise<void> = Promise.resolve();

  constructor(dir: string, report: (problem: string) => void = () => {}, defaults = DEFAULTS) {
    this.dir = dir;
    this.file = join(dir, 'settings.json');
    this.report = report;
    this.defaults = defaults;
    this.settings = this.load();
  }

  private load(): Settings {
    let saved: string;
    try {
      saved = readFileSync(this.file, 'utf8');
    } catch (e) {
      // Without a file this is the first run.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.locked = true;
        this.report(`could not read the settings, so changes will not be saved: ${String(e)}`);
      }
      return parseSettings({}, this.defaults);
    }
    try {
      return parseSettings(JSON.parse(saved), this.defaults);
    } catch {
      try {
        mkdirSync(this.dir, { recursive: true });
        renameSync(this.file, join(this.dir, 'settings.broken.json'));
      } catch (e) {
        this.report(`could not set aside the broken settings file: ${String(e)}`);
      }
      return parseSettings({}, this.defaults);
    }
  }

  get(): Settings {
    return this.settings;
  }

  patch(change: unknown): Settings {
    this.settings = cleanPatch(change, this.settings);
    this.unsaved = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), WAIT);
    return this.settings;
  }

  /** Saves now. Writing a second file and swapping it in means a crash cannot leave half a file. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.saving = this.saving.then(async () => {
      if (!this.unsaved || this.locked) return;
      this.unsaved = false;
      try {
        await mkdir(this.dir, { recursive: true });
        // What an earlier crash left behind goes first, so that a link in its place is never followed.
        await rm(`${this.file}.tmp`, { force: true });
        await writeFile(`${this.file}.tmp`, JSON.stringify(this.settings, null, 2), { flag: 'wx' });
        await rename(`${this.file}.tmp`, this.file);
      } catch (e) {
        this.report(`could not save settings: ${String(e)}`);
      }
    });
    return this.saving;
  }
}
