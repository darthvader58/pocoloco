import { app, Menu, screen, session, Tray } from 'electron';
import { join } from 'node:path';
import { DEFAULT_LOOK } from '../core/look.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { GRID } from '../core/poco.ts';
import { drawClip } from '../core/scene.ts';
import { loadClips } from './clips.ts';
import { Companion } from './companion.ts';
import { goOffline } from './offline.ts';
import { Store } from './store.ts';
import { pawIcon } from './tray.ts';

const SMOKE = process.argv.includes('--smoke');
let errors = 0;
const report = (message: string): void => {
  errors++;
  console.error(`[poco] ${message}`);
};
process.on('uncaughtException', e => report(e.stack ?? e.message));
process.on('unhandledRejection', e => report(e instanceof Error ? e.stack ?? e.message : String(e)));

app.commandLine.appendSwitch('disable-background-networking');
// The start-up test uses its own empty folder, so it never touches real settings.
if (SMOKE) app.setPath('userData', join(app.getPath('temp'), `pocoloco-smoke-${process.pid}`));
if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start);
app.on('window-all-closed', () => { /* Poco stays until you quit */ });

const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

async function start(): Promise<void> {
  if (process.platform === 'darwin') app.dock?.hide();
  const network = goOffline(session.defaultSession);
  const clips = loadClips(join(import.meta.dirname, 'clips'), report);
  const store = new Store(app.getPath('userData'), report);
  const cursor: Point = { x: 5, y: 5 };
  const poco = new Companion({ store, clips, quit: () => app.quit(), ...(SMOKE ? { readCursor: () => ({ ...cursor }) } : {}) });
  poco.pet.window.webContents.on('console-message', e => { if (e.level === 'error') report(e.message); });
  poco.pet.window.webContents.on('render-process-gone', (_e, d) => report(`the window crashed: ${d.reason}`));
  await poco.pet.ready;

  if (SMOKE) {
    await smoke(poco, clips, cursor);
    console.log(JSON.stringify({ clips: clips.size, errors, blocked: network.blocked() }));
    app.exit(errors || network.blocked() ? 1 : 0);
    return;
  }

  poco.start();
  const tray = new Tray(pawIcon());
  tray.setToolTip('Poco');
  // Built on each click, so that its labels always match what Poco is doing.
  const open = (): void => tray.popUpContextMenu(poco.menu());
  if (process.platform === 'linux') {
    const refresh = (): void => tray.setContextMenu(Menu.buildFromTemplate(poco.menuItems()));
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
    void store.flush().finally(() => { saved = true; app.quit(); });
  });
}

/** Draws every animation and runs the real loop with each of them. Used by the automated start-up test. */
async function smoke(poco: Companion, clips: ReturnType<typeof loadClips>, cursor: Point): Promise<void> {
  const picture = new PixelBuffer(GRID, GRID);
  for (const clip of clips.values()) {
    for (let i = 0; i < 5; i++) {
      picture.clear();
      drawClip(picture, clip, (clip.seconds * i) / 5, DEFAULT_LOOK, i);
      poco.pet.show({ pixels: picture.data, text: null, clock: null, sound: null });
    }
    poco.brain.preview(clip.id, Date.now());
    for (let i = 0; i < 3; i++) { poco.tick(); await wait(8); }
  }
  for (const scale of [1, 3] as const) {
    poco.setSize(scale);
    await handle(poco, cursor);
  }
  poco.throwBall();
  for (let i = 0; i < 20; i++) { poco.tick(); await wait(10); }
  await wait(300);
  if (poco.pet.shown === 0) report('no frame was ever shown');
}

/** Picks Poco up with a pretend cursor and real clicks, carries it, throws it, and taps its nose. */
async function handle(poco: Companion, cursor: Point): Promise<void> {
  const contents = poco.pet.window.webContents;
  const size = GRID * poco.settings().scale;
  const click = (type: 'mouseDown' | 'mouseUp'): void => {
    const { x, y } = poco.pet.window.getBounds();
    contents.sendInputEvent({ type, x: Math.round(cursor.x - x), y: Math.round(cursor.y - y), button: 'left', clickCount: 1 });
  };
  const settle = async (ms: number): Promise<void> => { for (let t = 0; t < ms; t += 10) { poco.tick(); await wait(10); } };
  const glideTo = async (to: Point, ms: number): Promise<void> => {
    const from = { ...cursor }, began = Date.now();
    for (let k = 0; k < 1;) {
      k = Math.min(1, (Date.now() - began) / ms);
      cursor.x = from.x + (to.x - from.x) * k;
      cursor.y = from.y + (to.y - from.y) * k;
      poco.tick();
      await wait(8);
    }
  };
  const expectThat = (ok: boolean, what: string): void => { if (!ok) report(`handling at size ${size}: ${what}`); };
  const middle = (): Point => ({ x: poco.motion.home.x + size / 2, y: poco.motion.home.y + size * 0.62 });

  await settle(100);
  const first = { ...poco.motion.home };
  // Head for the side of the screen with more room.
  const { workArea } = screen.getPrimaryDisplay(), way = first.x + size / 2 > workArea.x + workArea.width / 2 ? -1 : 1;
  Object.assign(cursor, middle());
  await settle(60);
  click('mouseDown');
  await settle(60);
  await glideTo({ x: cursor.x + way * 300, y: cursor.y - 200 }, 400);
  expectThat(poco.motion.held, 'Poco should be in hand while dragged');
  await settle(200);
  click('mouseUp');
  await settle(120);
  const second = { ...poco.motion.home };
  expectThat(Math.abs(second.x - first.x - way * 300) < 12 && Math.abs(first.y - second.y - 200) < 12, `Poco should stay where it is dropped, moved ${first.x - second.x}, ${first.y - second.y}`);
  expectThat(poco.motion.onCloud, 'Poco should rest on the cloud in the air');

  click('mouseDown');
  await settle(60);
  await glideTo({ x: cursor.x + way * 260, y: cursor.y - 60 }, 130);
  click('mouseUp');
  await settle(40);
  expectThat(poco.motion.gliding, 'a fast release should be a throw');
  await settle(4500);
  expectThat(!poco.motion.gliding && !poco.motion.onCloud, 'a thrown Poco should land on the floor');

  Object.assign(cursor, { x: 5, y: 5 });
  await settle(100);
  Object.assign(cursor, poco.nose());
  await settle(60);
  click('mouseDown');
  await settle(40);
  click('mouseUp');
  await settle(40);
  expectThat(poco.playing() === 'boop', `a tap on the nose should be a boop, not ${poco.playing()}`);
}
