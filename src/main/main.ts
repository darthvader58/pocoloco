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

/** The start-up test. `--smoke` runs all of it, `--smoke=clips` and so on run one part. */
const SMOKE = process.argv.find(a => a === '--smoke' || a.startsWith('--smoke='));
const PARTS = SMOKE?.split('=')[1]?.split(',') ?? ['clips', 'small', 'large'];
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
  const poco = new Companion({ store, clips, quit: () => app.quit(), ...(SMOKE ? { readCursor: () => ({ ...cursor }), readIdle: () => (PARTS.includes('nap') ? 4000 : 0) } : {}) });
  poco.pet.window.webContents.on('console-message', e => { if (e.level === 'error') report(e.message); });
  poco.pet.window.webContents.on('render-process-gone', (_e, d) => report(`the window crashed: ${d.reason}`));
  await poco.pet.ready;

  if (SMOKE) {
    // Never leave a stuck copy behind.
    setTimeout(() => { report('the start-up test took too long'); app.exit(1); }, 90_000);
    const napCpu = await smoke(poco, clips, cursor).catch((e: Error) => { report(e.stack ?? e.message); return null; });
    console.log(JSON.stringify({ clips: clips.size, errors, blocked: network.blocked(), ...(napCpu === null ? {} : { napCpu }) }));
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

/** Returns how much of one processor core a napping Poco uses, in percent, if that was measured. */
async function smoke(poco: Companion, clips: ReturnType<typeof loadClips>, cursor: Point): Promise<number | null> {
  if (PARTS.includes('clips')) await playAll(poco, clips);
  if (PARTS.includes('small')) { await handle(poco, cursor, 1); await playFetch(poco, cursor); }
  if (PARTS.includes('large')) await handle(poco, cursor, 3);
  const napCpu = PARTS.includes('nap') ? await nap(poco) : null;
  if (poco.pet.shown === 0) report('no frame was ever shown');
  return napCpu;
}

const settle = async (poco: Companion, ms: number, until?: () => boolean): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    poco.tick();
    if (until?.()) return true;
    await wait(10);
  }
  return until === undefined;
};
const expectThat = (ok: boolean, what: string): void => { if (!ok) report(`start-up test: ${what}`); };
const click = (window: Companion['pet']['window'], cursor: Point, type: 'mouseDown' | 'mouseUp'): void => {
  const { x, y } = window.getBounds();
  window.webContents.sendInputEvent({ type, x: Math.round(cursor.x - x), y: Math.round(cursor.y - y), button: 'left', clickCount: 1 });
};
const glideTo = async (poco: Companion, cursor: Point, to: Point, ms: number): Promise<void> => {
  const from = { ...cursor }, began = Date.now();
  for (let k = 0; k < 1;) {
    k = Math.min(1, (Date.now() - began) / ms);
    cursor.x = from.x + (to.x - from.x) * k;
    cursor.y = from.y + (to.y - from.y) * k;
    poco.tick();
    await wait(8);
  }
};
const middleOf = (poco: Companion): Point => {
  const size = GRID * poco.settings().scale;
  return { x: poco.motion.home.x + size / 2, y: poco.motion.home.y + size * 0.75 };
};

/** Draws every animation and runs the real loop with each of them. */
async function playAll(poco: Companion, clips: ReturnType<typeof loadClips>): Promise<void> {
  const tricks = poco.menu().items.find(i => i.label === 'Do a trick')?.submenu?.items.flatMap(g => g.submenu?.items ?? []) ?? [];
  expectThat(tricks.length === clips.size, `the menu should offer all ${clips.size} tricks, not ${tricks.length}`);
  const picture = new PixelBuffer(GRID, GRID);
  for (const clip of clips.values()) {
    for (let i = 0; i < 5; i++) {
      picture.clear();
      drawClip(picture, clip, (clip.seconds * i) / 5, DEFAULT_LOOK, i);
      poco.pet.show({ pixels: picture.data, text: null, clock: null, sound: null });
    }
    poco.brain.preview(clip.id, Date.now());
    await settle(poco, 60);
    expectThat(poco.brain.current === clip.id, `${clip.id} should be playing, not ${poco.brain.current || 'nothing'}`);
  }
}

/** Picks Poco up with a pretend cursor and real clicks, carries it, throws it, taps its nose and gives it a high five. */
async function handle(poco: Companion, cursor: Point, scale: 1 | 3): Promise<void> {
  poco.setSize(scale);
  const size = GRID * scale, { window } = poco.pet;
  await settle(poco, 100);
  const first = { ...poco.motion.home };
  // Head for the side of the screen with more room.
  const { workArea } = screen.getPrimaryDisplay(), way = first.x + size / 2 > workArea.x + workArea.width / 2 ? -1 : 1;
  Object.assign(cursor, middleOf(poco));
  await settle(poco, 60);
  click(window, cursor, 'mouseDown');
  await settle(poco, 60);
  await glideTo(poco, cursor, { x: cursor.x + way * 300, y: cursor.y - 200 }, 400);
  expectThat(poco.motion.held, 'Poco should be in hand while dragged');
  expectThat(poco.brain.current === 'scruff-carry', 'Poco should dangle while carried');
  await settle(poco, 200);
  click(window, cursor, 'mouseUp');
  await settle(poco, 120);
  const second = { ...poco.motion.home };
  expectThat(Math.abs(second.x - first.x - way * 300) < 12 && Math.abs(first.y - second.y - 200) < 12, 'Poco should stay where it is dropped');
  expectThat(poco.motion.onCloud, 'Poco should rest on the cloud in the air');

  click(window, cursor, 'mouseDown');
  await settle(poco, 60);
  await glideTo(poco, cursor, { x: cursor.x + way * 260, y: cursor.y - 60 }, 130);
  click(window, cursor, 'mouseUp');
  await settle(poco, 40);
  expectThat(poco.motion.gliding && poco.brain.current === 'ear-glide', 'a fast release should be a throw');
  const landed = await settle(poco, 9000, () => !poco.motion.gliding);
  expectThat(landed && !poco.motion.onCloud, 'a thrown Poco should land on the floor');

  Object.assign(cursor, { x: 5, y: 5 });
  await settle(poco, 200);
  Object.assign(cursor, poco.nose());
  await settle(poco, 60);
  click(window, cursor, 'mouseDown');
  await settle(poco, 40);
  click(window, cursor, 'mouseUp');
  await settle(poco, 40);
  expectThat(poco.brain.current === 'boop', `a tap on the nose should be a boop, not ${poco.brain.current || 'nothing'}`);

  poco.brain.preview('high-five', Date.now());
  Object.assign(cursor, middleOf(poco));
  await settle(poco, 700);
  click(window, cursor, 'mouseDown');
  await settle(poco, 40);
  click(window, cursor, 'mouseUp');
  await settle(poco, 60);
  expectThat(poco.brain.current !== 'high-five', 'a click should complete the high five');
  Object.assign(cursor, { x: 5, y: 5 });
}

async function playFetch(poco: Companion, cursor: Point): Promise<void> {
  poco.throwBall();
  const start = poco.toy()!;
  await start.window.ready;
  await settle(poco, 300);
  Object.assign(cursor, poco.toy()!.at);
  await settle(poco, 60);
  const { window } = start.window;
  click(window, cursor, 'mouseDown');
  await settle(poco, 60);
  const { workArea } = screen.getPrimaryDisplay(), way = cursor.x > workArea.x + workArea.width / 2 ? -1 : 1;
  await glideTo(poco, cursor, { x: cursor.x + way * 120, y: cursor.y - 80 }, 150);
  click(window, cursor, 'mouseUp');
  Object.assign(cursor, { x: 5, y: 5 });
  expectThat(await settle(poco, 9000, () => poco.brain.current === 'fetch'), 'Poco should go after the ball');
  const ball = poco.toy()!.at;
  await settle(poco, 2400);
  const away = Math.abs(poco.motion.step(0).x + GRID / 2 - ball.x);
  expectThat(away < 60, `Poco should reach the ball, but was ${Math.round(away)} px away`);
  expectThat(await settle(poco, 5000, () => poco.brain.current !== 'fetch'), 'fetch should end');
  await settle(poco, 200);
  const gap = Math.abs(poco.toy()!.at.x - middleOf(poco).x);
  expectThat(gap < 80, `the ball should be back beside Poco, but was ${Math.round(gap)} px away`);
}

async function nap(poco: Companion): Promise<number | null> {
  poco.start();
  for (let i = 0; i < 90 && !poco.brain.asleep; i++) await wait(100);
  expectThat(poco.brain.asleep, 'Poco should fall asleep when nobody is there');
  await wait(1000);
  const used = (): number => app.getAppMetrics().reduce((sum, m) => sum + (m.cpu.cumulativeCPUUsage ?? NaN), 0);
  const before = used(), began = Date.now();
  await wait(12_000);
  const percent = ((used() - before) * 100_000) / (Date.now() - began);
  return Number.isFinite(percent) ? Math.round(percent * 100) / 100 : null;
}
