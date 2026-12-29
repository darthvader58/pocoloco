import { app, globalShortcut, nativeTheme, screen } from 'electron';
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { AGENTS } from '../core/agents.ts';
import type { Clip } from '../core/clip.ts';
import type { Proc } from '../core/commands.ts';
import { DEFAULT_LOOK } from '../core/look.ts';
import { RUN_SPEED } from '../core/motion.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { BALL } from '../core/effects.ts';
import { GRID } from '../core/poco.ts';
import { drawClip } from '../core/scene.ts';
import { Reminders } from '../core/reminders.ts';
import { DEFAULTS, zoom } from '../core/settings.ts';
import { accelerator, SHORTCUTS } from '../core/shortcuts.ts';
import { placeOf } from './agentHooks.ts';
import type { Companion } from './companion.ts';
import type { SettingsWindow } from './settingsWindow.ts';
import { Store } from './store.ts';

/** Switches the alarm on, and tells how many cores are more than enough for it. */
function watchLoad(poco: Companion): { cores: number } {
  poco.change({ watch: { load: true, loadMinutes: 1 } });
  return { cores: availableParallelism() };
}
/** What seems to be running on the computer during the start-up test. */
export const pretendPrograms: Proc[] = [];
/** The start-up test: it runs the real app with a pretend person, in a folder of its own. */
interface Setup { poco: Companion; clips: Map<string, Clip>; cursor: Point; person: { idle: number }; settings: SettingsWindow; store: Store; parts: string[]; report: (problem: string) => void; forgive: (problem: string) => void }
let report: Setup['report'] = () => {};
const realNow = Date.now;
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/** Returns how much of one processor core a napping Poco uses, in percent, if that was measured. */
export async function smoke(o: Setup): Promise<number | null> {
  const { poco, clips, cursor, parts: PARTS } = o;
  report = o.report;
  // Not a fault, but good to know when something else goes wrong.
  screen.on('display-metrics-changed', (_e, display, what) => {
    if (display) console.error(`[screen] ${what.join(', ')} changed after ${process.uptime().toFixed(1)} s, now ${JSON.stringify(display.workArea)}`);
  });
  // On some computers the ground keeps moving by a pixel or two. Poco should not mind, whatever is going on.
  let lower = 0;
  const restless = PARTS.includes('nap') ? undefined : setInterval(() => { lower = 2 - lower; poco.lookAtScreens(lowerScreens(lower)); }, 700);
  if (PARTS.includes('clips')) await playAll(poco, clips);
  if (PARTS.includes('small')) { await handle(poco, cursor, 1); await playFetch(poco, cursor); }
  if (PARTS.includes('large')) await handle(poco, cursor, 3);
  if (PARTS.includes('visit')) await visit(poco, cursor);
  if (PARTS.includes('words')) { await words(poco, cursor); await sounds(poco); }
  if (PARTS.includes('settings')) await settings(o);
  if (PARTS.includes('touch')) await touch(o);
  if (PARTS.includes('time')) await time(o);
  if (PARTS.includes('recover')) await recover(o);
  const napCpu = PARTS.includes('nap') ? await nap(o) : null;
  if (!await settle(poco, 15_000, () => poco.pet.shown > 0)) report('no frame was ever shown');
  clearInterval(restless);
  return napCpu;
}

const settle = async (poco: Companion, ms: number, until?: () => boolean): Promise<boolean> => {
  for (const end = realNow() + ms; realNow() < end;) {
    poco.tick();
    if (until?.()) return true;
    await wait(10);
  }
  return until === undefined;
};
/** The longest that Poco may take to get somewhere, in seconds: the way across all screens at the usual pace, and time to spare. */
const longest = (): number => {
  const all = screen.getAllDisplays().map(d => d.workArea);
  const across = (from: 'x' | 'y', size: 'width' | 'height') => Math.max(...all.map(a => a[from] + a[size])) - Math.min(...all.map(a => a[from]));
  return Math.hypot(across('x', 'width'), across('y', 'height')) / RUN_SPEED + 10;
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
/**
 * Waits until the page has drawn the picture in its corner, at its full size and under the cursor.
 * On a slow computer the first time takes a while. Returns what is wrong, or nothing.
 */
const unpainted = async (poco: Companion, cursor: Point, window: Companion['pet']['window']): Promise<string> => {
  const { x, y, width, height } = window.getBounds(), size = (window === poco.pet.window ? GRID : BALL.grid) * zoom(poco.settings().scale), at = `${Math.round(cursor.x - x)}, ${Math.round(cursor.y - y)}`;
  let seen = 'nothing', asking = false;
  const good = await settle(poco, 15_000, () => {
    if (!asking) {
      asking = true;
      void (window.webContents.executeJavaScript(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
        const poco = document.querySelector('#poco'), r = poco.getBoundingClientRect(), under = document.elementFromPoint(${at}) === poco;
        done(under && r.x === 0 && r.y === 0 && Math.abs(r.width - ${size}) < 1 ? '' : JSON.stringify({ under, x: r.x, y: r.y, size: r.width, page: [innerWidth, innerHeight] }));
      })))`) as Promise<string>).then(answer => { seen = answer; asking = false; }, () => { asking = false; });
    }
    return seen === '';
  });
  return good ? '' : `${seen} at ${at} in a window of ${width}x${height}`;
};
/** Presses or lets go of the button on Poco, and waits until Poco has felt it. */
const hand = async (poco: Companion, cursor: Point, type: 'mouseDown' | 'mouseUp', on = { window: poco.pet.window, down: () => poco.pressed }): Promise<void> => {
  const wrong = type === 'mouseDown' ? await unpainted(poco, cursor, on.window) : '';
  expectThat(!wrong, `the picture should be under the cursor, at its full size, not ${wrong}`);
  click(on.window, cursor, type);
  const felt = await settle(poco, 3000, () => on.down() === (type === 'mouseDown'));
  expectThat(felt, `Poco should feel ${type}`);
};
/** Swings what is in the hand for some milliseconds and lets go. The hand keeps its speed, in pixels a second, whatever the computer does. */
const fling = async (poco: Companion, cursor: Point, speed: Point, ms: number, on = { window: poco.pet.window, down: () => poco.pressed }): Promise<void> => {
  const from = { ...cursor }, began = Date.now();
  let open = false;
  for (let t = 0; on.down() && t < ms + 3000; t = Date.now() - began) {
    Object.assign(cursor, { x: from.x + (speed.x * t) / 1000, y: from.y + (speed.y * t) / 1000 });
    poco.tick();
    if (t >= ms && !open) { open = true; click(on.window, cursor, 'mouseUp'); }
    await wait(8);
  }
  expectThat(!on.down(), 'Poco should feel that the hand opens');
};
const middleOf = (poco: Companion): Point => {
  const size = GRID * zoom(poco.settings().scale);
  return { x: poco.motion.home.x + size / 2, y: poco.motion.home.y + size * 0.75 };
};

/** Draws every animation and runs the real loop with each of them. */
async function playAll(poco: Companion, clips: Map<string, Clip>): Promise<void> {
  const tricks = poco.menu().items.find(i => i.label === 'Do a trick')?.submenu?.items.flatMap(g => g.submenu?.items ?? []) ?? [];
  expectThat(tricks.length === clips.size, `the menu should offer all ${clips.size} tricks, not ${tricks.length}`);
  const picture = new PixelBuffer(GRID, GRID);
  for (const clip of clips.values()) {
    for (let i = 0; i < 5; i++) {
      picture.clear();
      drawClip(picture, clip, (clip.seconds * i) / 5, DEFAULT_LOOK, i);
      poco.pet.show({ pixels: picture.data, line: null, sound: null });
    }
    poco.brain.preview(clip.id, Date.now());
    await settle(poco, 60);
    expectThat(poco.brain.current === clip.id, `${clip.id} should be playing, not ${poco.brain.current || 'nothing'}`);
  }
}

/** Picks Poco up with a pretend cursor and real clicks, carries it, throws it, taps its nose and gives it a high five. */
async function handle(poco: Companion, cursor: Point, scale: 1 | 3): Promise<void> {
  poco.change({ scale });
  const size = GRID * zoom(scale);
  await settle(poco, 100);
  const first = { ...poco.motion.home };
  // Head for the side of the screen with more room.
  const { workArea } = screen.getPrimaryDisplay(), way = first.x + size / 2 > workArea.x + workArea.width / 2 ? -1 : 1;
  Object.assign(cursor, middleOf(poco));
  await settle(poco, 60);
  await hand(poco, cursor, 'mouseDown');
  await settle(poco, 40);
  // A quick hand has already moved far by the first look.
  Object.assign(cursor, { x: cursor.x + way * 60, y: cursor.y - 40 });
  await glideTo(poco, cursor, { x: cursor.x + way * 240, y: cursor.y - 160 }, 400);
  expectThat(poco.motion.held, 'Poco should be in hand while dragged');
  expectThat(poco.brain.current === 'scruff-carry', 'Poco should dangle while carried');
  await settle(poco, 200);
  await hand(poco, cursor, 'mouseUp');
  await settle(poco, 60);
  const second = { ...poco.motion.home };
  expectThat(Math.abs(second.x - first.x - way * 300) < 12 && Math.abs(first.y - second.y - 200) < 12, `Poco should stay where it is dropped, but is off by ${Math.round(second.x - first.x - way * 300)}, ${Math.round(second.y - first.y + 200)} px`);
  expectThat(poco.motion.onCloud, 'Poco should rest on the cloud in the air');

  await hand(poco, cursor, 'mouseDown');
  await settle(poco, 40);
  await fling(poco, cursor, { x: way * 1800, y: -400 }, 130);
  await settle(poco, 40);
  expectThat(poco.motion.gliding && poco.brain.current === 'ear-glide', `a fast release should be a throw, not ${poco.brain.current || 'nothing'}`);
  const landed = await settle(poco, 9000, () => !poco.motion.gliding);
  expectThat(landed && !poco.motion.onCloud, 'a thrown Poco should land on the floor');

  Object.assign(cursor, { x: 5, y: 5 });
  await settle(poco, 200);
  // A slow computer can take longer over a tap than a person would. Then it was not a tap, so try again.
  for (let i = 0; i < 8 && poco.brain.current !== 'boop'; i++) {
    Object.assign(cursor, poco.nose());
    await settle(poco, 60);
    await hand(poco, cursor, 'mouseDown');
    await settle(poco, 40);
    await hand(poco, cursor, 'mouseUp');
    await settle(poco, 40);
  }
  expectThat(poco.brain.current === 'boop', `a tap on the nose should be a boop, not ${poco.brain.current || 'nothing'}`);

  poco.brain.preview('high-five', Date.now());
  // On the head: from the belly, the hand can end up on the paws when the ground moves, and that starts another high five.
  Object.assign(cursor, poco.onScreen({ x: 48, y: 45 }));
  await settle(poco, 700);
  await hand(poco, cursor, 'mouseDown');
  await settle(poco, 40);
  await hand(poco, cursor, 'mouseUp');
  await settle(poco, 40);
  expectThat(poco.brain.current !== 'high-five', 'a click should complete the high five');
  Object.assign(cursor, { x: 5, y: 5 });
}

/** The screens as they would be with a taller Dock or taskbar. */
const lowerScreens = (by: number) => screen.getAllDisplays().map(({ workArea: a }) => ({ ...a, height: a.height - by }));
const OTHER_SCREEN = [{ x: 9000, y: 0, width: 1000, height: 700 }];

async function playFetch(poco: Companion, cursor: Point): Promise<void> {
  poco.toy.throw();
  const start = { window: poco.toy.window!, at: poco.toy.at! };
  await start.window.ready;
  // Choosing "Throw a ball" is enough. Nobody has to touch it.
  let furthest = 0;
  const alone = await settle(poco, 9000, () => {
    furthest = Math.max(furthest, Math.abs((poco.toy.at?.x ?? start.at.x) - start.at.x));
    return poco.brain.current === 'fetch';
  });
  expectThat(alone, `Poco should fetch a ball thrown from the menu, which moved ${Math.round(furthest)} px`);
  await settle(poco, 600);
  poco.lookAtScreens(lowerScreens(40));
  await settle(poco, 60);
  expectThat(poco.brain.current === 'fetch', `Poco should run on when the Dock has grown, not ${poco.brain.current || 'nothing'}`);
  poco.lookAtScreens(OTHER_SCREEN);
  poco.lookAtScreens();
  await settle(poco, 60);
  expectThat(await settle(poco, 9000, () => poco.brain.current === 'fetch'), 'Poco should go after the ball again when the screen is back');
  await settle(poco, 6000, () => poco.brain.current !== 'fetch');
  expectThat(await settle(poco, 15_000, () => !poco.toy.busy), 'the ball should come to rest');
  // The system says this for many reasons, for example when the Dock or the taskbar changes.
  for (const look of [() => poco.lookAtScreens(), () => { screen.emit('display-metrics-changed'); }]) {
    look();
    expectThat(await settle(poco, 3000, () => poco.toy.out && !poco.toy.busy), 'the ball should still be there when something about the screen changes');
  }
  Object.assign(cursor, poco.toy.at!);
  await settle(poco, 60);
  const { window } = start.window;
  const ballHand = { window, down: () => poco.toy.held };
  await hand(poco, cursor, 'mouseDown', ballHand);
  await settle(poco, 40);
  const { workArea } = screen.getPrimaryDisplay(), way = cursor.x > workArea.x + workArea.width / 2 ? -1 : 1;
  await fling(poco, cursor, { x: way * 1000, y: -500 }, 150, ballHand);
  Object.assign(cursor, { x: 5, y: 5 });
  expectThat(await settle(poco, 9000, () => poco.brain.current === 'fetch'), 'Poco should go after the ball');
  const ball = poco.toy.at!;
  await settle(poco, 2400);
  const away = Math.abs(poco.motion.place.x + (GRID * zoom(poco.settings().scale)) / 2 - ball.x);
  expectThat(away < 60, `Poco should reach the ball, but was ${Math.round(away)} px away`);
  expectThat(await settle(poco, 5000, () => poco.brain.current !== 'fetch'), 'fetch should end');
  await settle(poco, 200);
  const gap = Math.abs(poco.toy.at!.x - middleOf(poco).x);
  expectThat(gap < 80, `the ball should be back beside Poco, but was ${Math.round(gap)} px away`);
}

/** Hovers over each part of Poco, then clicks Poco and points somewhere else. */
async function visit(poco: Companion, cursor: Point): Promise<void> {
  const away = { x: 5, y: 5 };
  await settle(poco, 300);
  for (const [x, y, clip] of [[50, 26, 'halo-slip'], [48, 45, 'puppy-eyes'], [48, 73, 'roll-over'], [48, 82, 'high-five'], [67, 68, 'tail-chase']] as const) {
    // The hand goes along when the ground moves. The paws of a small Poco are only 4 px high, so it would slip off them.
    const follow = () => { Object.assign(cursor, poco.onScreen({ x, y })); return poco.brain.current === clip; };
    follow();
    expectThat(await settle(poco, 1500, follow), `hovering there should start ${clip}, not ${poco.brain.current || 'nothing'}`);
    Object.assign(cursor, away);
    poco.brain.stop(clip);
    await settle(poco, 500);
  }
  Object.assign(cursor, middleOf(poco));
  await settle(poco, 60);
  await hand(poco, cursor, 'mouseDown');
  await settle(poco, 40);
  await hand(poco, cursor, 'mouseUp');
  await settle(poco, 40);
  const home = { ...poco.motion.home }, { workArea } = screen.getPrimaryDisplay();
  const spot = { x: workArea.x + Math.round(workArea.width * 0.4), y: workArea.y + Math.round(workArea.height * 0.4) };
  await glideTo(poco, cursor, spot, 300);
  expectThat(await settle(poco, 1500, () => poco.brain.current === 'run'), 'Poco should run to where you point');
  expectThat(await settle(poco, longest() * 1000, () => poco.motion.visiting === 'stay'), 'Poco should arrive');
  const at = poco.motion.step(0), gap = Math.abs(at.x + (GRID * zoom(poco.settings().scale)) / 2 - spot.x);
  expectThat(gap < 90, `Poco should stop beside the cursor, but was ${Math.round(gap)} px away`);
  Object.assign(cursor, away);
  const arrived = Date.now();
  await settle(poco, 500);
  // A menu bar comes and goes. That is no reason to leave.
  poco.lookAtScreens(screen.getAllDisplays().map(({ workArea: w }) => ({ ...w, y: w.y + 24, height: w.height - 24 })));
  await settle(poco, 500);
  poco.lookAtScreens();
  await settle(poco, 12_000, () => poco.motion.visiting !== 'stay');
  const stayed = (Date.now() - arrived) / 1000;
  expectThat(stayed > 4.8 && stayed < 10.3, `Poco should stay 5 to 10 seconds, not ${stayed.toFixed(1)} (then: ${poco.motion.visiting}, ${poco.brain.current || 'nothing'}, "${poco.words() ?? ''}")`);
  expectThat(await settle(poco, longest() * 1000, () => poco.motion.visiting === null), 'Poco should go home');
  const back = poco.motion.step(0);
  // The test moves the ground by 2 pixels, and GitHub's Mac by another one whenever a program starts.
  expectThat(back.x === home.x && Math.abs(back.y - home.y) <= 3, `home should be where it was, but is off by ${back.x - home.x}, ${back.y - home.y}`);
}

/** Counts how often the window really uses the sound device. The volume is far too low to hear. */
async function sounds(poco: Companion): Promise<void> {
  const page = poco.pet.window.webContents, count = () => page.executeJavaScript('[window.audioOpened, window.audioClosed]') as Promise<[number, number]>;
  await page.executeJavaScript(`(() => {
    const Real = AudioContext;
    window.audioOpened = window.audioClosed = 0;
    window.AudioContext = class extends Real {
      constructor() { super(); window.audioOpened++; }
      close() { window.audioClosed++; return super.close(); }
    };
  })()`);
  const pick = (label: string): void => {
    const menu = poco.menuItems().find(i => i.label === 'Sound')?.submenu as Electron.MenuItemConstructorOptions[] | undefined;
    (menu?.find(i => i.label === label)?.click as (() => void) | undefined)?.();
  };
  poco.brain.preview('hiccups', Date.now());
  await settle(poco, 900);
  expectThat((await count())[0] === 0, 'Poco should be silent until you turn the sound on');
  pick('Quiet');
  expectThat(poco.settings().volume > 0, 'the menu should turn the sound on');
  poco.brain.stop(poco.brain.current);
  await settle(poco, 60);
  poco.change({ volume: 0.0005 });
  poco.brain.preview('hiccups', Date.now());
  await settle(poco, 900);
  let [opened, closed] = await count();
  for (let i = 0; i < 50 && !(opened && closed); i++) { await settle(poco, 100); [opened, closed] = await count(); }
  expectThat(opened === 1 && closed === 1, `one sound should play and let go of the sound device, not ${opened} and ${closed}`);
  pick('Off');
  expectThat(poco.settings().volume === 0, 'the menu should turn the sound off');
}

/** Makes Poco talk, remind and relax, with some awkward words. */
async function words(poco: Companion, cursor: Point): Promise<void> {
  const { workArea: a } = screen.getPrimaryDisplay(), { bubble } = poco;
  await bubble.ready;
  for (const text of ['Hi', '<img src=x onerror=alert(1)>', 'नमस्ते '.repeat(20), `While you were away: ${'call the dentist '.repeat(8)}`, '🐶'.repeat(140), 'W'.repeat(140)]) {
    poco.say(text, 5);
    expectThat(await settle(poco, 2000, () => bubble.visible), 'the bubble should show');
    const look = () => bubble.window.webContents.executeJavaScript(`(() => {
      const t = document.querySelector('#text'), b = document.querySelector('#bubble');
      return [t.children.length, b.offsetWidth <= innerWidth && b.offsetHeight <= innerHeight, t.textContent, t.scrollHeight <= t.clientHeight + 1];
    })()`) as Promise<[number, boolean, string, boolean]>;
    let [inside, fits, same, whole] = await look();
    for (let i = 0; i < 30 && !(fits && same === text); i++) { await settle(poco, 100); [inside, fits, same, whole] = await look(); }
    expectThat(whole, `all of the words should be readable: ${text.slice(0, 12)}`);
    expectThat(inside === 0 && same === text, 'words should stay plain text');
    expectThat(fits, `the bubble should fit its window: ${text.slice(0, 12)}`);
    const w = bubble.window.getBounds();
    expectThat(w.x >= a.x && w.y >= a.y && w.x + w.width <= a.x + a.width && w.y + w.height <= a.y + a.height, 'the bubble should be on the screen');
  }
  expectThat(bubble.clickable, 'you should be able to click away what Poco says');
  const clickWords = async (): Promise<void> => {
    await settle(poco, 300, () => bubble.visible);
    const { width, height } = bubble.window.getBounds();
    bubble.window.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(width / 2), y: Math.round(height / 2), button: 'left', clickCount: 1 });
  };
  poco.trick('high-five');
  await clickWords();
  expectThat(await settle(poco, 2000, () => !bubble.visible), 'the bubble should go away when you click it, whatever Poco is doing');
  poco.remind({ kind: 'relax', text: 'Shall we slow down?' });
  await clickWords();
  expectThat(await settle(poco, 2000, () => poco.words() === null), `a click on the words should only take them away, but Poco says "${poco.words()}"`);
  expectThat(await settle(poco, longest() * 1000, () => poco.motion.visiting === null), 'Poco should go home once you have read the reminder');
  poco.change({ note: 'Buy milk' });
  expectThat(await settle(poco, 2000, () => bubble.visible), 'a pinned note should show');
  expectThat(!bubble.clickable, 'a pinned note should not catch clicks that are meant for the app below');
  poco.change({ note: '' });

  poco.stroll('anywhere', 'Just checking on you.');
  await settle(poco, 1500, () => poco.brain.current === 'run');
  poco.sense(['near']);
  await settle(poco, 60);
  expectThat(poco.motion.visiting !== 'go' || poco.brain.current === 'run', `Poco should keep running past the cursor, not ${poco.brain.current}`);
  expectThat(await settle(poco, longest() * 1000, () => poco.words() === 'Just checking on you.'), 'Poco should stroll over and say something');
  poco.motion.endVisit();
  await settle(poco, longest() * 1000, () => poco.motion.visiting === null);

  Object.assign(cursor, { x: a.x + 500, y: a.y + 300 });
  poco.remind({ kind: 'relax', text: 'Time for a little break.' });
  expectThat(await settle(poco, longest() * 1000, () => poco.brain.current === 'sign-holder'), 'Poco should come over with a sign');
  expectThat(bubble.visible, 'the reminder should be readable');
  Object.assign(cursor, poco.nose());
  await settle(poco, 60);
  await hand(poco, cursor, 'mouseDown');
  await settle(poco, 40);
  await hand(poco, cursor, 'mouseUp');
  await settle(poco, 200);
  Object.assign(cursor, { x: 5, y: 5 });
  expectThat(poco.brain.current === 'breathe' && (poco.words() ?? '').startsWith('Breathe in'), `a click should start breathing, not ${poco.brain.current || 'nothing'}`);
  poco.act(SHORTCUTS.find(s => s.action === 'relax')!);
  expectThat(await settle(poco, longest() * 1000, () => poco.motion.visiting === null), 'Poco should go home after relaxing');
  for (const s of SHORTCUTS) if (s.trick) {
    poco.act(s);
    await settle(poco, 60);
    expectThat(poco.brain.current === s.trick || (s.trick === 'dig' && poco.brain.current === 'treasure'), `${s.letter} should start ${s.trick}`);
  }
}

async function nap({ poco, person }: Setup): Promise<number | null> {
  person.idle = 4000;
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

let ahead = 0;
/**
 * Takes over the clock, which then stands still on its own, so that a busy computer changes nothing.
 * The result moves it on in small steps, and stops early when `until` is true.
 */
function clockwork(poco: Companion): (seconds: number, until?: () => boolean, step?: number) => Promise<boolean> {
  const began = realNow();
  if (Date.now === realNow) Date.now = () => began + ahead;
  return async (seconds, until, step = 40) => {
    for (let t = 0, i = 0; t < seconds * 1000; t += step) {
      ahead += step;
      poco.tick();
      if (until?.()) return true;
      if (++i % 25 === 0) await wait(0);
    }
    return until === undefined;
  };
}

/** Flings, balls, visits and strokes that get in each other's way. */
async function touch({ poco, cursor }: Setup): Promise<void> {
  const pass = clockwork(poco), { workArea: a } = screen.getPrimaryDisplay(), away = { x: a.x + 5, y: a.y + 5 };
  const plays = (id: string) => (): boolean => poco.brain.current === id, scale = () => zoom(poco.settings().scale);
  const place = (): Point => { const at = poco.motion.step(0); return { x: at.x + (GRID * scale()) / 2, y: at.y + GRID * scale() * 0.6 }; };
  const rest = async (): Promise<void> => {
    Object.assign(cursor, away);
    poco.senses.stopListening();
    poco.toy.putAway();
    poco.setPeek(false);
    poco.motion.endVisit();
    poco.brain.stop(poco.brain.current);
    await pass(longest(), () => poco.motion.visiting === null && !poco.motion.away && !poco.motion.gliding && !poco.brain.current);
  };
  /** Drags Poco along the floor, or up into the air, and lets go fast. */
  const throwAway = async (up: number): Promise<void> => {
    const way = place().x > a.x + a.width / 2 ? -1 : 1;
    Object.assign(cursor, place());
    await pass(0.1);
    poco.take();
    for (let i = 0; i < 8; i++) { cursor.x += way * 45; cursor.y -= up / 8; await pass(0.03, undefined, 30); }
    poco.letGo();
  };
  poco.change({ talk: false, stretchEvery: 0, waterEvery: 0, relax: { everyMinutes: 0, minutes: 1 } });
  expectThat(!SHORTCUTS.some(s => globalShortcut.isRegistered(accelerator(s.letter, process.platform === 'darwin'))), "the start-up test should leave the person's shortcuts alone");

  // Flights
  poco.change({ scale: 2 });
  await throwAway(0);
  await pass(0.1);
  expectThat(poco.motion.gliding && plays('ear-glide')(), 'Poco should fly when thrown along the floor');
  await pass(8, () => !poco.motion.gliding);
  await pass(0.2);
  expectThat(!plays('ear-glide')(), 'Poco should fold the ears after a throw along the floor');
  await rest();
  for (const [what, disturb] of [['the size changes', () => poco.change({ scale: 1 })], ['Poco is told to peek', () => poco.setPeek(true)]] as const) {
    await throwAway(300);
    await pass(0.1);
    expectThat(poco.motion.gliding, 'Poco should fly');
    disturb();
    await pass(3);
    expectThat(!plays('ear-glide')(), `Poco should fold the ears when ${what} in mid-flight`);
    await rest();
    poco.change({ scale: 2 });
  }

  // The ball
  const fetching = async (): Promise<void> => {
    poco.toy.throw();
    await poco.toy.window!.ready;
    await wait(20);
    expectThat(await pass(12, plays('fetch')), 'Poco should fetch');
  };
  await fetching();
  await pass(0.8);
  poco.toy.throw();
  await pass(0.1);
  expectThat(await pass(12, plays('fetch')), 'Poco should also fetch a ball that is thrown again');
  const ball = poco.toy.at!;
  await pass(2.3);
  expectThat(Math.abs(place().x - ball.x) < GRID * scale() * 0.5, `Poco should run to the new ball, but is ${Math.round(place().x - ball.x)} px away`);
  poco.toy.putAway();
  await pass(0.1);
  expectThat(!plays('fetch')(), 'Poco should not carry a ball that was put away');
  await rest();
  for (const [when, seconds] of [['before', 1], ['after', 3.2]] as const) {
    await fetching();
    await pass(seconds);
    const lies = poco.toy.at!, mouth = place();
    poco.sense(['boop']);
    await pass(4.5);
    const now = poco.toy.at, was = when === 'before' ? lies : mouth;
    expectThat(now !== null && Math.abs(now.x - was.x) < GRID * scale(), `a ball that Poco lets go of ${when} picking it up should stay there, not ${Math.round((now?.x ?? 0) - was.x)} px away`);
    await rest();
  }
  poco.toy.throw();
  await poco.toy.window!.ready;
  await wait(20);
  Object.assign(cursor, place());
  await pass(0.1);
  poco.take();
  cursor.y -= 30;
  await pass(8);
  expectThat(poco.motion.held && plays('scruff-carry')(), `Poco should not fetch while being carried, but does ${poco.brain.current || 'nothing'}`);
  poco.letGo();
  expectThat(await pass(3, plays('fetch')), 'Poco should fetch once put down');
  await rest();

  // Visits
  const visit = async (): Promise<void> => {
    Object.assign(cursor, { x: a.x + Math.round(a.width * 0.3), y: a.y + Math.round(a.height * 0.5) });
    poco.act(SHORTCUTS.find(s => s.action === 'come')!);
    expectThat(await pass(longest(), () => poco.motion.visiting === 'stay'), 'Poco should arrive');
  };
  await visit();
  await pass(0.1);
  const greeting = poco.brain.current;
  await pass(1.9);
  expectThat(plays(greeting)(), `the greeting ${greeting} should play to its end, not turn into ${poco.brain.current || 'nothing'}`);
  poco.toy.throw();
  await poco.toy.window!.ready;
  await wait(20);
  expectThat(Math.abs(poco.toy.at!.x - place().x) < GRID * scale(), 'a ball thrown during a visit should start beside Poco');
  await rest();
  await visit();
  const head = { x: place().x, y: place().y - GRID * scale() * 0.15 };
  for (let i = 0; i < 18 * 25; i++) { Object.assign(cursor, { x: head.x + Math.sin(i / 25 * Math.PI * 4) * 22, y: head.y }); await pass(0.04); }
  expectThat(poco.motion.visiting === 'stay', 'Poco should not leave while being petted');
  Object.assign(cursor, away);
  expectThat(await pass(6, () => poco.motion.visiting !== 'stay'), 'Poco should go home after the petting');
  await rest();

  // The speed and the way of running from the settings count from the next trip on.
  const trip = async (speed: number): Promise<number> => {
    poco.change({ running: { style: 'prance', speed } });
    await rest();
    const from = Date.now();
    await visit();
    return Date.now() - from;
  };
  const quick = await trip(2), slow = await trip(1);
  expectThat(slow > quick * 1.5, `a slower Poco should take longer, not ${slow} instead of ${quick} ms`);
  await rest();
  poco.act(SHORTCUTS.find(s => s.action === 'come')!);
  await pass(0.1);
  expectThat(poco.brain.tick(Date.now(), { hour: 12, idleSeconds: 0, canRoam: false }).clip?.name === 'Proud prance', 'Poco should run the way you chose');
  poco.change({ running: { style: 'gallop' } });
  poco.act(SHORTCUTS.find(s => s.action === 'come')!);
  await pass(0.1);
  expectThat(poco.brain.tick(Date.now(), { hour: 12, idleSeconds: 0, canRoam: false }).clip?.name === 'Puppy gallop', 'a new way of running should count when you call Poco again on the way');
  poco.change({ running: DEFAULTS.running });
  await rest();
}

/** Breaks things on purpose, to see whether Poco carries on. */
async function recover({ poco, cursor, forgive }: Setup): Promise<void> {
  const until = async (ms: number, ok: () => boolean): Promise<boolean> => { for (const end = realNow() + ms; realNow() < end;) { if (ok()) return true; await wait(50); } return ok(); };
  const alive = async (): Promise<boolean> => { const before = poco.pet.shown; return await until(15_000, () => poco.pet.shown > before + 1); };
  Object.assign(cursor, middleOf(poco));
  poco.start();
  expectThat(await alive(), 'Poco should move');
  const { tick } = poco;
  let faults = 0;
  forgive('a pretend fault');
  poco.tick = () => { if (faults++ < 2) throw new Error('a pretend fault'); return tick.call(poco); };
  await until(4000, () => faults > 2);
  expectThat(await alive(), 'Poco should carry on after a fault');
  poco.toy.throw();
  const from = poco.toy.at!;
  expectThat(await until(5000, () => Math.abs(poco.toy.at!.x - from.x) > 5), 'the ball should fly');
  poco.say('Somebody is here', 20);
  expectThat(await until(3000, () => poco.bubble.visible), 'the words should show before the screen is locked');
  poco.lock(true);
  await wait(1200);
  expectThat(!poco.bubble.visible, 'the words should go away when the screen is locked');
  // A new trick with a sound and new words would show at once, if anybody were there.
  const { shown, show } = poco.pet, waiting = poco.toy.at!, howled: boolean[] = [];
  poco.pet.show = p => { howled.push(p.sound !== null); show.call(poco.pet, { ...p, sound: null }); };
  poco.change({ volume: 0.5 });
  expectThat(poco.brain.play('howl', 5, Date.now()), 'Poco should howl');
  poco.say('Nobody is here', 20);
  await wait(2600);
  expectThat(howled.length === 0 && poco.pet.shown === shown, `Poco should not draw while the screen is locked, but drew ${howled.length} pictures, ${howled.filter(Boolean).length} of them with a sound`);
  expectThat(!poco.bubble.visible, 'Poco should not talk while the screen is locked');
  const at = poco.toy.at;
  expectThat(at?.x === waiting.x && at.y === waiting.y, `the ball should wait while the screen is locked, but went from ${Math.round(waiting.x)} to ${at && Math.round(at.x)}`);
  cursor.x += 3;
  expectThat(await alive(), 'Poco should move again when somebody is back');
  expectThat(await until(3000, () => poco.bubble.visible), 'the words should show when somebody is back');
  expectThat(!howled.includes(true), 'a sound that nobody heard should not come later');
  poco.toy.putAway();
  poco.pet.show = show;
  poco.change({ volume: DEFAULTS.volume });
  poco.lock(true);
  expectThat(await until(3000, () => !poco.bubble.visible), 'the words should go away when the screen is locked again');
  cursor.x += 3;
  expectThat(await until(3000, () => poco.bubble.visible), 'the same words should come back after a locked screen');
  forgive('a window crashed');
  poco.pet.window.webContents.forcefullyCrashRenderer();
  await wait(300);
  expectThat(await alive(), 'Poco should come back when the page crashes');
  poco.say('Still here', 20);
  await until(3000, () => poco.bubble.visible);
  poco.bubble.window.webContents.forcefullyCrashRenderer();
  await wait(300);
  const words = async (): Promise<string> => await Promise.race([poco.bubble.window.webContents.executeJavaScript(`document.querySelector('#text')?.textContent ?? ''`) as Promise<string>, wait(500).then(() => '')]).catch(() => '');
  let said = '';
  for (let i = 0; i < 40 && said !== 'Still here'; i++) { await wait(300); said = await words(); }
  expectThat(said === 'Still here' && poco.bubble.visible, 'the words should come back when their page crashes');
}

/** Lives through hours of reminders, naps and focus rounds in a few seconds, by moving the clock ahead. */
async function time({ poco, person, store, cursor }: Setup): Promise<void> {
  const key = (letter: string): void => poco.act(SHORTCUTS.find(s => s.letter === letter)!);
  const pass = clockwork(poco);
  const says = (text: string) => (): boolean => (poco.words() ?? '').startsWith(text), plays = (id: string) => (): boolean => poco.brain.current === id;
  /** Leaves a message for about a minute from now. */
  const leave = (text: string): void => {
    const d = new Date(Date.now() + 60_000), at = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    poco.change({ messages: [...store.get().messages, { id: text.replace(/\W/g, '-'), text, at, daily: false }] });
  };
  const click = (): void => poco.sense(['click']);
  /** Ends whatever is going on, so that every check starts from rest. */
  const calmDown = async (): Promise<void> => {
    person.idle = 0;
    poco.setPeek(false);
    poco.reminders.stopFocus();
    for (let i = 0; i < 6 && !(poco.words() === null && poco.motion.visiting === null); i++) { if (poco.words() !== null) click(); await pass(4); }
    poco.brain.stop(poco.brain.current);
    await pass(0.2);
    expectThat(poco.words() === null && poco.motion.visiting === null, `Poco should be at rest, not saying "${poco.words()}"`);
  };
  Object.assign(cursor, { x: 700, y: 400 });
  poco.change({ talk: false, stretchEvery: 0, waterEvery: 0, relax: { everyMinutes: 0, minutes: 1 } });

  // Reminders and relaxing
  leave('first');
  expectThat(await pass(125, says('first')), 'a message should arrive on time');
  await pass(3);
  key('R');
  expectThat(await pass(longest(), says('Breathe')), 'relaxing should start during a reminder');
  key('R');
  leave('second');
  expectThat(await pass(125, says('second')), 'relaxing during a reminder should not hold up the next one');
  await pass(3);
  key('T');
  await pass(8);
  expectThat(says('second')(), `asking Poco to talk should not throw a reminder away, but Poco says "${poco.words()}"`);
  Object.assign(cursor, { x: 300, y: 500 });
  key('C');
  await pass(0.2);
  expectThat(poco.motion.visiting === 'go' && plays('run')(), `Poco should run when called during a reminder, not ${poco.brain.current}`);
  expectThat(await pass(longest(), plays('sign-holder')) && says('second')(), 'Poco should still have the message after running over');
  click();
  await pass(1);
  expectThat(store.get().messages.length === 0, 'a message that was read should be gone');
  await calmDown();

  person.idle = 300;
  leave('alone');
  expectThat(await pass(125, says('alone')), 'a message should also show while the mouse rests');
  await pass(130);
  expectThat(!says('alone')() && store.get().messages.length === 1, 'a message that nobody saw should be kept');
  const restarted = (): string[] => new Reminders({ settings: () => store.get(), now: Date.now(), since: store.get().lastSeen }).tick(Date.now() + 1000).map(d => d.text);
  expectThat(restarted().join() === 'While you were away: alone', `a message that nobody saw should survive a restart, not "${restarted().join()}"`);
  person.idle = 0;
  expectThat(await pass(5, says('alone')), 'a message that nobody saw should come back when you do');
  click();
  await pass(1);
  expectThat(store.get().messages.length === 0, 'a message that was read after all should be gone');
  await calmDown();
  poco.change({ messages: [{ id: 'daily', text: 'daily', at: '00:01', daily: true }] });
  await pass(3);
  expectThat(restarted().length === 0 && store.get().lastSeen !== null, 'a restart should not repeat what was seen');
  poco.change({ messages: [] });

  key('R');
  await pass(longest(), says('Breathe'));
  poco.trick('howl');
  await pass(9);
  expectThat(plays('breathe')(), `Poco should breathe again after a trick, not ${poco.brain.current || 'nothing'}`);
  Object.assign(cursor, { x: 800, y: 400 });
  key('C');
  await pass(0.2);
  expectThat(poco.motion.visiting === 'go' && plays('run')(), `Poco should run when called while relaxing, not ${poco.brain.current}`);
  await calmDown();
  key('R');
  await pass(longest(), says('Breathe'));
  leave('later');
  const zero = await pass(70, () => (poco.words() ?? '').endsWith(' 0:00') || says('That was lovely')());
  expectThat(zero && says('That was lovely')(), `Poco should end with a kind word, not "${poco.words()}"`);
  expectThat(await pass(70, says('later')), 'a message should wait until the kind word is over');
  click();
  await calmDown();
  for (const [what, disturb] of [['the screen changes', () => { poco.lookAtScreens(OTHER_SCREEN); poco.lookAtScreens(); }], ['Poco is picked up', () => { poco.motion.grab(cursor); poco.motion.drop(); }]] as const) {
    Object.assign(cursor, { x: 200, y: 200 });
    key('R');
    await pass(0.3);
    disturb();
    expectThat(await pass(longest(), says('Breathe')), `relaxing should still start when ${what} on the way`);
    await calmDown();
  }

  // Tricks
  poco.trick('guard-dog');
  await pass(5);
  expectThat(plays('guard-dog')(), 'the guard dog trick should play to its end');
  await calmDown();
  poco.trick('key-stomp');
  poco.sense(['type-end']);
  await pass(0.5);
  expectThat(plays('key-stomp')(), 'a trick you asked for should not stop when you stop typing');
  await calmDown();
  Object.assign(cursor, { x: 200, y: 200 });
  poco.stroll('you', 'Hello.');
  await pass(0.2);
  poco.trick('howl');
  await pass(0.1);
  expectThat(poco.motion.visiting !== 'go' || plays('run')(), 'Poco should not slide along while doing a trick');
  expectThat(await pass(longest(), plays('howl')), 'the trick should follow on arrival');
  await pass(4);
  expectThat(plays('howl')(), `the trick should play to its end, not ${poco.brain.current || 'nothing'}`);
  await calmDown();

  // Typing goes on after an interruption
  const type = async (seconds: number): Promise<void> => { for (let i = 0; i < seconds * 5; i++) { poco.sense(poco.senses.key(Date.now())); await pass(0.2); } };
  await type(1);
  poco.trick('howl');
  await type(7.5);
  expectThat(['key-stomp', 'paw-typing'].includes(poco.brain.current), `Poco should type along again after a trick, not ${poco.brain.current || 'nothing'}`);
  await pass(2);
  await calmDown();

  // Words stay for as long as you like
  for (const wordsStay of [5, 60]) {
    poco.change({ wordsStay });
    key('T');
    expectThat(!await pass(wordsStay - 1, () => poco.words() === null), `words should stay for ${wordsStay} seconds`);
    expectThat(await pass(2, () => poco.words() === null), `words should be gone after ${wordsStay} seconds, not still say "${poco.words()}"`);
    Object.assign(cursor, { x: 200, y: 200 });
    poco.remind({ kind: 'water', text: 'Time for some water.' });
    expectThat(await pass(longest(), plays('raincloud')), 'a reminder should wait until Poco has come to you, however short the time');
    expectThat(!await pass(wordsStay - 1, () => poco.words() === null), `a reminder should stay for ${wordsStay} seconds`);
    expectThat(await pass(2, () => poco.words() === null), `a reminder should be gone after ${wordsStay} seconds`);
    expectThat(await pass(longest(), () => poco.motion.visiting === null), 'Poco should go home after a reminder that nobody answered');
    await calmDown();
  }
  poco.change({ wordsStay: DEFAULTS.wordsStay });

  // Naps
  person.idle = 4000;
  expectThat(await pass(30, () => poco.brain.asleep), 'Poco should fall asleep');
  poco.remind({ kind: 'water', text: 'Time for some water.' });
  await pass(0.3);
  const busy = poco.tick();
  expectThat(busy === 'moving' || busy === 'active', `a reminder during a nap should run smoothly, not ${busy}`);
  person.idle = 0;
  await calmDown();

  // Peeking and screens
  poco.setPeek(true);
  await pass(1);
  poco.lookAtScreens(lowerScreens(40));
  expectThat(poco.menuItems().some(i => i.label === 'Come back out'), 'Poco should go on peeking when the Dock has grown');
  poco.lookAtScreens(OTHER_SCREEN);
  poco.lookAtScreens();
  expectThat(poco.menuItems().some(i => i.label === 'Peek from the edge'), 'the menu should know that Poco is home after a screen change');
  await calmDown();

  // News from agents and commands
  const home = app.getPath('userData'), agents = join(home, '.pocoloco', 'agents');
  for (const dir of ['.claude', '.codex']) mkdirSync(join(home, dir), { recursive: true });
  poco.change({ watch: { agents: { claude: true, codex: true }, commands: true } });
  expectThat(await settle(poco, 5000, () => existsSync(agents) && existsSync(join(home, '.codex', 'hooks.json'))), 'agents should be connected');
  await pass(1.2);
  const note = (session: string, state: string): void => {
    const file = join(agents, session);
    writeFileSync(file, `${state}\n`);
    utimesSync(file, Date.now() / 1000, Date.now() / 1000);
  };
  const agent = async (session: string, state: string, until: () => boolean, what: string): Promise<void> => {
    note(session, state);
    expectThat(await pass(3, until), `${what}, not ${poco.brain.current || 'nothing'} and "${poco.words()}"`);
  };
  await agent('claude.1', 'working', plays('thinking-tilt'), 'Poco should think along');
  await pass(2);
  expectThat(poco.tick() === 'resting', 'thinking along can take hours, so it should cost little');
  await agent('claude.1', 'needs-you', () => plays('paw-on-glass')() && says('Claude is asking')(), 'Poco should call you');
  await agent('claude.1', 'working', () => !plays('paw-on-glass')() && poco.words() === null, 'Poco should stop calling once you have answered');
  await agent('claude.1', 'needs-you', () => plays('paw-on-glass')() && says('Claude is asking')(), 'Poco should call you again');
  click();
  await agent('claude.1', 'done', () => plays('done-dance')() && says('Claude is done')(), 'Poco should cheer');
  await pass(20);
  expectThat(says('Claude is done')(), 'there should be time to read good news');
  await agent('claude.1', 'working', plays('thinking-tilt'), 'Poco should think along again');
  await agent('claude.1', 'done', plays('done-dance'), 'Poco should cheer again, even if the last words are still there');
  await pass(20);
  expectThat(says('Claude is done')(), 'the time should start again with new words');
  await agent('claude.1', 'working', plays('thinking-tilt'), 'Poco should think along once more');
  await agent('claude.1', 'needs-you', says('Claude is asking'), 'a question should not wait until other words are gone');
  expectThat(!await pass(26, () => poco.words() === null), 'a question should stay for 30 seconds too');
  expectThat(await pass(6, () => poco.words() === null), 'words should go away on their own after 30 seconds');

  // Somebody who is away finds all of it when they are back.
  person.idle = 200;
  await agent('codex.1', 'done', says('Codex is done!'), 'Poco should say it while you are away');
  await pass(30);
  expectThat(says('Codex is done!')(), 'news should wait until you are back');
  await agent('claude.1', 'failed', () => poco.words() === 'Claude ran into a problem. Codex is done!', 'more news should join it');
  person.idle = 0;
  await pass(3);
  expectThat(says('Claude ran into a problem.')(), 'there should be time to read it');
  expectThat(await pass(35, () => poco.words() === null), 'then it should go');
  await calmDown();

  // Whoever clicks it away right after coming back does not want to hear it again.
  person.idle = 200;
  await agent('codex.1', 'done', says('Codex is done!'), 'Poco should say it while you are away');
  await pass(3);
  person.idle = 0;
  click();
  await pass(5);
  expectThat(poco.words() === null, `news that was clicked away should not come back, but Poco says "${poco.words()}"`);
  await calmDown();

  // A long command
  const terminal: Proc[] = [{ pid: 10, parent: 1, group: 10, tty: 's1', name: '-zsh', age: 9000, cpu: 1 }], make: Proc = { pid: 20, parent: 10, group: 20, tty: 's1', name: 'make', age: 725, cpu: 700 };
  pretendPrograms.splice(0, Infinity, ...terminal, make);
  await pass(12);
  expectThat(poco.words() === null, 'nothing should be said while a command runs');
  pretendPrograms.pop();
  expectThat(await pass(15, says('make finished after 12 minutes.')), `Poco should tell you when a long command ends, not "${poco.words()}"`);
  await calmDown();

  // A busy program
  const { cores } = watchLoad(poco), blender: Proc = { pid: 30, parent: 1, group: 30, tty: null, name: 'Blender', age: 500, cpu: 100 };
  const work = async (seconds: number, load: number, until: () => boolean): Promise<boolean> => {
    for (let i = 0; i < seconds; i++) { blender.age++; blender.cpu += load; if (await pass(1, until)) return true; }
    return false;
  };
  pretendPrograms.push(blender);
  expectThat(await work(100, cores, says('Blender has kept')), `Poco should warn about a busy program, not say "${poco.words()}"`);
  expectThat(plays('overheat')(), `Poco should pant, not ${poco.brain.current || 'nothing'}`);
  const leaveOut = poco.menuItems().find(i => i.label === 'Don’t warn about Blender');
  expectThat(leaveOut !== undefined, 'the menu should offer to leave Blender out');
  click();
  expectThat(await pass(3, () => !plays('overheat')() && poco.words() === null), 'a click should end the warning');
  expectThat(await work(120, 0, says('Blender has calmed down.')), `Poco should say that it calmed down, not "${poco.words()}"`);
  (leaveOut?.click as (() => void) | undefined)?.();
  expectThat(poco.settings().watch.ignored.includes('Blender') && !poco.menuItems().some(i => i.label === leaveOut?.label), 'Blender should be left out');
  pretendPrograms.pop();
  poco.change({ watch: { load: false, ignored: [] } });
  await calmDown();

  // Nothing of this disturbs you while you focus.
  poco.reminders.startFocus(Date.now());
  await pass(3);
  note('claude.1', 'done');
  await pass(6);
  expectThat(!says('Claude')() && plays('guard-dog')(), 'news should wait while you focus');
  poco.reminders.stopFocus();
  expectThat(await pass(12, says('Claude is done!')), `news should come after that, not "${poco.words()}"`);
  poco.change({ watch: { agents: { claude: false, codex: false }, commands: false } });
  await calmDown();

  // Focus
  poco.change({ focus: { work: 5, rest: 1, rounds: 2 }, note: '   ' });
  expectThat(poco.words() === null, 'an empty note should show nothing');
  const start = (label: string): void => (poco.menuItems().find(i => i.label === label)?.click as () => void)();
  start('Start a focus timer');
  await pass(3);
  expectThat(says('Focus')() && plays('guard-dog')(), 'Poco should stand guard while you focus');
  await pass(2);
  expectThat(poco.tick() === 'resting', 'standing guard should cost little');
  expectThat(await pass(300, says('Break time'), 200), 'Poco should say when it is time for a break');
  expectThat(await pass(70, says('Back to it'), 200), 'Poco should say when the break is over');
  expectThat(await pass(400, says('All done'), 200), 'Poco should celebrate after the last round');
  await calmDown();
  start('Start a focus timer');
  await pass(3);
  start('Stop the focus timer');
  await pass(2);
  expectThat(poco.words() === null && !plays('guard-dog')(), 'stopping the focus timer should be quiet');
  Date.now = realNow;
}

/** Uses every control in the settings window, and checks that each one is saved and still there after a restart. */
async function settings({ poco, settings, store }: Setup): Promise<void> {
  poco.pet.window.webContents.setAudioMuted(true);
  await settings.open(false);
  const window = settings.window!, page = <T>(code: string) => window.webContents.executeJavaScript(code) as Promise<T>;
  /** Waits until the page answers `want`, because a slow computer takes its time. */
  const answers = async (code: string, want: unknown): Promise<boolean> => {
    for (let i = 0; i < 60; i++) { if (await page<unknown>(code) === want) return true; await settle(poco, 80); }
    return false;
  };
  // Hidden pages do not draw, so the window is shown, but it cannot be seen or clicked.
  window.setOpacity(0);
  window.setIgnoreMouseEvents(true);
  window.showInactive();
  for (let i = 0; i < 100 && await page<number>(`document.querySelectorAll('[role=tabpanel]').length`) < 6; i++) await settle(poco, 30);

  // Without an agent the switch goes back and says why.
  const home = app.getPath('userData'), file = join(home, '.codex', 'hooks.json');
  expectThat(!home.endsWith(`-${process.pid}`) && (process.platform === 'win32' || (statSync(home).mode & 0o077) === 0), 'the start-up test should have a private folder that nobody can guess');
  poco.change({ watch: { agents: { codex: true } } });
  expectThat(await settle(poco, 5000, () => !poco.settings().watch.agents.codex), 'connecting should fail without Codex');
  expectThat(await answers(`document.querySelector('[role=status]').textContent`, 'Codex was not found on this computer.'), 'the window should say why');
  for (const { id } of AGENTS) mkdirSync(placeOf(id, home, process.platform)!.folder, { recursive: true });

  // Sharing keys is left out, because it asks the person at the computer for permission.
  const controls = await page<string[]>(`(() => {
    const all = [...document.querySelectorAll('#panels input:not(.add input), #panels select')];
    window.controls = all.map(el => ({ el, name: el.getAttribute('aria-label') ?? [...el.labels ?? []].map(l => l.firstChild.textContent || l.textContent).join() }));
    return window.controls.map(c => c.name);
  })()`);
  expectThat(controls.length > 120, `there should be a control for everything, not ${controls.length}`);
  expectThat(controls.every(name => name.trim()), 'every control should have a name');
  const use = (i: number, on: boolean): Promise<void> => page(`(() => {
    const { el } = window.controls[${i}], tell = kind => el.dispatchEvent(new Event(kind, { bubbles: true }));
    if (el.type === 'checkbox') el.click();
    else if (el.type === 'radio') { if (${on}) el.click(); }
    else {
      el.value = el.type === 'range' ? (el.value === el.max ? el.min : el.max) : el.type === 'number' ? 35 : el.type === 'color' ? '#123456' : el.tagName === 'SELECT' ? (el.value === 'often' ? 'rare' : 'often') : 'Mina';
      tell('input'); tell('change');
    }
  })()`);
  const now = () => JSON.stringify(poco.settings());
  for (const [i, name] of controls.entries()) {
    if (name.startsWith('React to typing')) continue;
    const [checked, kind, shown] = await page<[boolean, string, boolean]>(`(({ el }) => [el.checked, el.type, !el.closest('[hidden]:not([role=tabpanel])') && !el.disabled])(window.controls[${i}])`);
    if (kind === 'radio' && checked) continue;
    const before = now();
    await use(i, true);
    const saved = await settle(poco, shown ? 5000 : 300, () => now() !== before);
    expectThat(saved || !shown, `the control "${name}" should change something`);
  }

  await page(`(() => { const [text, time] = document.querySelectorAll('.add input'); text.value = 'Tea time'; time.value = '16:30'; document.querySelector('.add button').click(); })()`);
  expectThat(await settle(poco, 5000, () => poco.settings().messages.some(m => m.text === 'Tea time' && m.at === '16:30')), 'a new message should be saved');
  const connected = () => AGENTS.every(({ id }) => { const at = placeOf(id, home, process.platform)!.file; return poco.settings().watch.agents[id] && existsSync(at) && readFileSync(at, 'utf8').includes('.pocoloco'); });
  expectThat(await settle(poco, 5000, connected), 'every agent should be connected');
  expectThat(existsSync(file), 'Codex should have its hooks');
  await store.flush();
  expectThat(JSON.stringify(new Store(store.dir).get()) === JSON.stringify(store.get()), 'everything should still be there after a restart');
  await page(`document.querySelector('.messages button').click()`);
  expectThat(await settle(poco, 5000, () => poco.settings().messages.length === 0), 'a message can be removed');

  // The window follows changes that are made in the menu.
  const calm = `window.controls.find(c => c.name === 'Calm mode').el.checked`, was = await page<boolean>(calm);
  poco.change({ calm: !was });
  expectThat(await answers(calm, !was), 'the window should follow the menu');
  poco.change({ calm: false, animations: { howl: { on: true, often: 'normal' } } });
  await page(`document.querySelector('[aria-label="Play Howl"]').click()`);
  expectThat(await settle(poco, 5000, () => poco.brain.current === 'howl'), 'playing a trick should play it on the desktop too');

  // Clicking an ear on the big Poco leads to the ear color.
  poco.change({ look: DEFAULTS.look, animations: Object.fromEntries(Object.keys(poco.settings().animations).map(id => [id, { on: true, often: 'normal' }])) });
  await page(`document.querySelectorAll('[role=tab]')[0].click()`);
  let picked = 'no ear';
  for (let i = 0; i < 30 && picked === 'no ear'; i++) {
    await settle(poco, 300);
    picked = await page<string>(`(() => {
      HTMLInputElement.prototype.showPicker = () => {};
      const poco = document.querySelector('#poco'), box = poco.getBoundingClientRect(), { data } = poco.getContext('2d').getImageData(0, 0, 96, 96);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] !== 0xc9 || data[i + 1] !== 0x8a || data[i + 2] !== 0x4b) continue;
        const at = { clientX: box.x + (i / 4 % 96 + 0.5) * 3, clientY: box.y + (Math.floor(i / 4 / 96) + 0.5) * 3, bubbles: true };
        poco.dispatchEvent(new MouseEvent('click', at));
        return document.activeElement.labels?.[0]?.textContent ?? 'nothing';
      }
      return 'no ear';
    })()`);
  }
  expectThat(picked === 'Ears and markings', `clicking an ear should lead to its color, not to ${picked}`);
  await pictures(poco, window);
}

/** Saves a picture of every tab when POCO_SHOTS names a folder, by day and by night. */
async function pictures(poco: Companion, window: NonNullable<SettingsWindow['window']>): Promise<void> {
  const folder = process.env['POCO_SHOTS'];
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  poco.change({ ...DEFAULTS, animations: {}, watch: { agents: { claude: true, other: true } } });
  for (const theme of ['light', 'dark'] as const) {
    nativeTheme.themeSource = theme;
    for (let tab = 0; tab < 6; tab++) {
      await window.webContents.executeJavaScript(`document.querySelectorAll('[role=tab]')[${tab}].click()`);
      await settle(poco, 500);
      for (const part of ['top', 'end']) {
        await window.webContents.executeJavaScript(`document.querySelector('#panels').scrollTop = ${part === 'top' ? 0 : 1e6}`);
        await settle(poco, 300);
        writeFileSync(join(folder, `${theme}-${tab}-${part}.png`), (await window.webContents.capturePage()).toPNG());
      }
    }
  }
}
