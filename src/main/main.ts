import { app, Menu, session, Tray } from 'electron';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import type { Point } from '../core/pixels.ts';
import { loadClips } from './clips.ts';
import { Companion } from './companion.ts';
import { startAtLogin } from './login.ts';
import { dockerSockets, DockerWatch } from './docker.ts';
import { kubectl, KubeWatch } from './kubernetes.ts';
import { goOffline } from './offline.ts';
import { processList } from './processes.ts';
import { SettingsWindow } from './settingsWindow.ts';
import { pretendPrograms, smoke } from './smoke.ts';
import { Store } from './store.ts';
import { defaultsFor } from '../core/settings.ts';
import { pawIcon } from './tray.ts';
import { Watching } from './watching.ts';
import { needsX11, RESTARTED, X11 } from './x11.ts';

/** The start-up test. `--smoke` runs all of it, `--smoke=clips` and so on run one part. */
const SMOKE = process.argv.find(a => a === '--smoke' || a.startsWith('--smoke='));
const PARTS = SMOKE?.split('=')[1]?.split(',') ?? ['clips', 'small', 'large', 'visit', 'touch', 'words', 'settings', 'time', 'recover'];
let errors = 0;
/** Faults that the start-up test causes on purpose. */
const forgiven: string[] = [];
const report = (message: string): void => {
  if (forgiven.some(f => message.includes(f))) return;
  errors++;
  console.error(`[poco] ${message}`);
};
process.on('uncaughtException', e => report(e.stack ?? e.message));
process.on('unhandledRejection', e => report(e instanceof Error ? e.stack ?? e.message : String(e)));

app.commandLine.appendSwitch('disable-background-networking');
// The start-up test uses its own empty folder, so it never touches real settings. Nobody can guess its name and put something there first.
if (SMOKE) app.setPath('userData', process.argv.find(a => a.startsWith('--folder='))?.slice(9) ?? mkdtempSync(join(app.getPath('temp'), 'pocoloco-smoke-')));
if (needsX11(process.platform, process.env, process.argv)) {
  // An AppImage has to be started as a whole, because its contents disappear when this copy ends.
  spawn(process.env['APPIMAGE'] ?? process.execPath, [...process.argv.slice(1), X11], { detached: true, stdio: 'inherit', env: { ...process.env, ...RESTARTED } }).unref();
  app.exit(0);
} else if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start);
app.on('window-all-closed', () => { /* Poco stays until you quit */ });

async function start(): Promise<void> {
  if (process.platform === 'darwin') app.dock?.hide();
  const network = goOffline(session.defaultSession);
  const clips = loadClips(join(import.meta.dirname, 'clips'), report);
  const store = new Store(app.getPath('userData'), report, defaultsFor(process.platform));
  const cursor: Point = { x: 5, y: 5 }, person = { idle: 0 };
  const login = (on: boolean): void => startAtLogin(on, {
    platform: process.platform, packaged: app.isPackaged && !SMOKE, config: process.env['XDG_CONFIG_HOME'] || join(app.getPath('home'), '.config'),
    program: process.env['APPIMAGE'] ?? process.execPath, system: openAtLogin => app.setLoginItemSettings({ openAtLogin }),
  });
  // The start-up test has a pretend home folder, so it never touches the real settings of your agents.
  const home = app.getPath(SMOKE ? 'userData' : 'home');
  const { platform } = process, docker = new DockerWatch(() => (SMOKE ? [] : dockerSockets(home, platform))), kubernetes = new KubeWatch(SMOKE ? { run: async () => null, changedAt: () => null } : kubectl(home, platform));
  const watching = new Watching({ home, platform, docker, kubernetes, processes: SMOKE ? { read: async () => structuredClone(pretendPrograms), stop() {}, every: 10_000 } : processList(platform) });
  const poco = new Companion({
    watching, report,
    store, clips, quit: () => app.quit(), login, openSettings: () => void settings.open(), changed: () => settings.refresh(),
    ...(SMOKE ? { pretend: true, readCursor: () => ({ ...cursor }), readIdle: () => person.idle } : {}),
  });
  const settings: SettingsWindow = new SettingsWindow({
    state: () => ({ settings: store.get(), listening: poco.keys.listening, problem: watching.problem, notes: watching.notes }), clips: () => [...clips.values()],
    change: raw => poco.change(raw), play: id => poco.trick(id), report,
  });
  for (const { webContents } of [poco.pet.window, poco.bubble.window]) {
    webContents.on('console-message', e => { if (e.level === 'error') report(e.message); });
    webContents.on('render-process-gone', (_e, d) => report(`a window crashed: ${d.reason}`));
  }
  await poco.pet.ready;

  if (SMOKE) {
    // Never leave a stuck copy behind.
    setTimeout(() => { report('the start-up test took too long'); app.exit(1); }, 90_000);
    const napCpu = await smoke({ poco, clips, cursor, person, settings, store, parts: PARTS, report, forgive: f => forgiven.push(f) }).catch((e: Error) => { report(e.stack ?? e.message); return null; });
    console.log(JSON.stringify({ clips: clips.size, errors, blocked: network.blocked(), display: app.commandLine.getSwitchValue('ozone-platform') || 'default', ...(napCpu === null ? {} : { napCpu }) }));
    app.exit(errors || network.blocked() ? 1 : 0);
    return;
  }

  poco.start();
  if (store.get().startAtLogin) login(true);
  const tray = new Tray(pawIcon());
  tray.setToolTip('Poco');
  // Built on each click, so that its labels always match what Poco is doing.
  const open = (): void => tray.popUpContextMenu(poco.menu());
  if (process.platform === 'linux') {
    let shown = '';
    const refresh = (): void => {
      // A new menu closes the one that you may be reading.
      const items = poco.menuItems(), now = JSON.stringify(items);
      if (now !== shown) { shown = now; tray.setContextMenu(Menu.buildFromTemplate(items)); }
    };
    refresh();
    setInterval(refresh, 5000);
  } else {
    tray.on('click', open);
    tray.on('right-click', open);
  }
  let saved = false;
  app.on('before-quit', e => {
    if (saved) return;
    e.preventDefault();
    poco.stop();
    settings.close();
    void store.flush().finally(() => { saved = true; app.quit(); });
  });
}
