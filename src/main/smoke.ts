import { app, nativeTheme, screen } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Clip } from '../core/clip.ts';
import { DEFAULT_LOOK } from '../core/look.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { GRID } from '../core/poco.ts';
import { drawClip } from '../core/scene.ts';
import { DEFAULTS } from '../core/settings.ts';
import { SHORTCUTS } from '../core/shortcuts.ts';
import type { Companion } from './companion.ts';
import type { SettingsWindow } from './settingsWindow.ts';
import { Store } from './store.ts';

/** The start-up test: it runs the real app with a pretend person, in a folder of its own. */
interface Setup { poco: Companion; clips: Map<string, Clip>; cursor: Point; settings: SettingsWindow; store: Store; parts: string[]; report: (problem: string) => void }
let report: Setup['report'] = () => {};
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/** Returns how much of one processor core a napping Poco uses, in percent, if that was measured. */
export async function smoke(o: Setup): Promise<number | null> {
  const { poco, clips, cursor, parts: PARTS } = o;
  report = o.report;
  if (PARTS.includes('clips')) await playAll(poco, clips);
  if (PARTS.includes('small')) { await handle(poco, cursor, 1); await playFetch(poco, cursor); }
  if (PARTS.includes('large')) await handle(poco, cursor, 3);
  if (PARTS.includes('visit')) await visit(poco, cursor);
  if (PARTS.includes('words')) { await words(poco, cursor); await sounds(poco); }
  if (PARTS.includes('settings')) await settings(o);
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
/** Presses or lets go of the button on Poco, and waits until Poco has felt it. */
const hand = async (poco: Companion, cursor: Point, type: 'mouseDown' | 'mouseUp', drift = 0, on = { window: poco.pet.window, down: () => poco.pressed }): Promise<void> => {
  click(on.window, cursor, type);
  const felt = await settle(poco, 3000, () => { cursor.x += drift; return on.down() === (type === 'mouseDown'); });
  expectThat(felt, `Poco should feel ${type}`);
};
const middleOf = (poco: Companion): Point => {
  const size = GRID * poco.settings().scale;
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
      poco.pet.show({ pixels: picture.data, sound: null });
    }
    poco.brain.preview(clip.id, Date.now());
    await settle(poco, 60);
    expectThat(poco.brain.current === clip.id, `${clip.id} should be playing, not ${poco.brain.current || 'nothing'}`);
  }
}

/** Picks Poco up with a pretend cursor and real clicks, carries it, throws it, taps its nose and gives it a high five. */
async function handle(poco: Companion, cursor: Point, scale: 1 | 3): Promise<void> {
  poco.change({ scale });
  const size = GRID * scale;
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
  await glideTo(poco, cursor, { x: cursor.x + way * 260, y: cursor.y - 60 }, 130);
  await hand(poco, cursor, 'mouseUp', way * 14);
  await settle(poco, 40);
  expectThat(poco.motion.gliding && poco.brain.current === 'ear-glide', 'a fast release should be a throw');
  const landed = await settle(poco, 9000, () => !poco.motion.gliding);
  expectThat(landed && !poco.motion.onCloud, 'a thrown Poco should land on the floor');

  Object.assign(cursor, { x: 5, y: 5 });
  await settle(poco, 200);
  Object.assign(cursor, poco.nose());
  await settle(poco, 60);
  await hand(poco, cursor, 'mouseDown');
  await settle(poco, 40);
  await hand(poco, cursor, 'mouseUp');
  await settle(poco, 40);
  expectThat(poco.brain.current === 'boop', `a tap on the nose should be a boop, not ${poco.brain.current || 'nothing'}`);

  poco.brain.preview('high-five', Date.now());
  Object.assign(cursor, middleOf(poco));
  await settle(poco, 700);
  await hand(poco, cursor, 'mouseDown');
  await settle(poco, 40);
  await hand(poco, cursor, 'mouseUp');
  await settle(poco, 40);
  expectThat(poco.brain.current !== 'high-five', 'a click should complete the high five');
  Object.assign(cursor, { x: 5, y: 5 });
}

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
  await settle(poco, 6000, () => poco.brain.current !== 'fetch');
  await settle(poco, 1500);
  Object.assign(cursor, poco.toy.at!);
  await settle(poco, 60);
  const { window } = start.window;
  const ballHand = { window, down: () => poco.toy.held };
  await hand(poco, cursor, 'mouseDown', 0, ballHand);
  await settle(poco, 40);
  const { workArea } = screen.getPrimaryDisplay(), way = cursor.x > workArea.x + workArea.width / 2 ? -1 : 1;
  await glideTo(poco, cursor, { x: cursor.x + way * 120, y: cursor.y - 80 }, 150);
  await hand(poco, cursor, 'mouseUp', way * 12, ballHand);
  Object.assign(cursor, { x: 5, y: 5 });
  expectThat(await settle(poco, 9000, () => poco.brain.current === 'fetch'), 'Poco should go after the ball');
  const ball = poco.toy.at!;
  await settle(poco, 2400);
  const away = Math.abs(poco.motion.step(0).x + GRID / 2 - ball.x);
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
    Object.assign(cursor, poco.onScreen({ x, y }));
    expectThat(await settle(poco, 1500, () => poco.brain.current === clip), `hovering there should start ${clip}, not ${poco.brain.current || 'nothing'}`);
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
  expectThat(await settle(poco, 4000, () => poco.motion.visiting === 'stay'), 'Poco should arrive');
  const at = poco.motion.step(0), gap = Math.abs(at.x + GRID / 2 - spot.x);
  expectThat(gap < 90, `Poco should stop beside the cursor, but was ${Math.round(gap)} px away`);
  Object.assign(cursor, away);
  const arrived = Date.now();
  await settle(poco, 12_000, () => poco.motion.visiting !== 'stay');
  const stayed = (Date.now() - arrived) / 1000;
  expectThat(stayed > 4.8 && stayed < 10.3, `Poco should stay 5 to 10 seconds, not ${stayed.toFixed(1)}`);
  expectThat(await settle(poco, 4000, () => poco.motion.visiting === null), 'Poco should go home');
  expectThat(poco.motion.step(0).x === home.x && poco.motion.step(0).y === home.y, 'home should be where it was');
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
  await settle(poco, 1200);
  const [opened, closed] = await count();
  expectThat(opened === 1 && closed === 1, `one sound should play and let go of the sound device, not ${opened} and ${closed}`);
  pick('Off');
  expectThat(poco.settings().volume === 0, 'the menu should turn the sound off');
}

/** Makes Poco talk, remind and relax, with some awkward words. */
async function words(poco: Companion, cursor: Point): Promise<void> {
  const { workArea: a } = screen.getPrimaryDisplay(), { bubble } = poco;
  await bubble.ready;
  for (const text of ['Hi', '<img src=x onerror=alert(1)>', 'नमस्ते '.repeat(20), '🐶'.repeat(140), 'W'.repeat(140)]) {
    poco.say(text, 5);
    expectThat(await settle(poco, 2000, () => bubble.visible), 'the bubble should show');
    await settle(poco, 250);
    const [inside, fits, same] = await bubble.window.webContents.executeJavaScript(`(() => {
      const t = document.querySelector('#text'), b = document.querySelector('#bubble');
      return [t.children.length, b.offsetWidth <= innerWidth && b.offsetHeight <= innerHeight, t.textContent];
    })()`) as [number, boolean, string];
    const w = bubble.window.getBounds();
    expectThat(inside === 0 && same === text, 'words should stay plain text');
    expectThat(fits, `the bubble should fit its window: ${text.slice(0, 12)}`);
    expectThat(w.x >= a.x && w.y >= a.y && w.x + w.width <= a.x + a.width && w.y + w.height <= a.y + a.height, 'the bubble should be on the screen');
  }
  poco.say('', 0);
  await settle(poco, 100);
  expectThat(!bubble.visible, 'the bubble should go away');

  poco.stroll('anywhere', 'Just checking on you.');
  await settle(poco, 1500, () => poco.brain.current === 'run');
  poco.sense(['near']);
  await settle(poco, 60);
  expectThat(poco.motion.visiting !== 'go' || poco.brain.current === 'run', `Poco should keep running past the cursor, not ${poco.brain.current}`);
  expectThat(await settle(poco, 5000, () => poco.words() === 'Just checking on you.'), 'Poco should stroll over and say something');
  poco.motion.endVisit();
  await settle(poco, 4000, () => poco.motion.visiting === null);

  Object.assign(cursor, { x: a.x + 500, y: a.y + 300 });
  poco.remind({ kind: 'relax', text: 'Time for a little break.' });
  expectThat(await settle(poco, 5000, () => poco.brain.current === 'sign-holder'), 'Poco should come over with a sign');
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
  expectThat(await settle(poco, 4000, () => poco.motion.visiting === null), 'Poco should go home after relaxing');
  for (const s of SHORTCUTS) if (s.trick) {
    poco.act(s);
    await settle(poco, 60);
    expectThat(poco.brain.current === s.trick || (s.trick === 'dig' && poco.brain.current === 'treasure'), `${s.letter} should start ${s.trick}`);
  }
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

/** Uses every control in the settings window, and checks that each one is saved and still there after a restart. */
async function settings({ poco, settings, store }: Setup): Promise<void> {
  poco.pet.window.webContents.setAudioMuted(true);
  await settings.open(false);
  const window = settings.window!, page = <T>(code: string) => window.webContents.executeJavaScript(code) as Promise<T>;
  // Hidden pages do not draw, so the window is shown, but it cannot be seen or clicked.
  window.setOpacity(0);
  window.setIgnoreMouseEvents(true);
  window.showInactive();
  for (let i = 0; i < 100 && await page<number>(`document.querySelectorAll('[role=tabpanel]').length`) < 5; i++) await settle(poco, 30);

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
    const saved = await settle(poco, 1000, () => now() !== before);
    expectThat(saved || !shown, `the control "${name}" should change something`);
  }

  await page(`(() => { const [text, time] = document.querySelectorAll('.add input'); text.value = 'Tea time'; time.value = '16:30'; document.querySelector('.add button').click(); })()`);
  expectThat(await settle(poco, 1000, () => poco.settings().messages.some(m => m.text === 'Tea time' && m.at === '16:30')), 'a new message should be saved');
  await store.flush();
  expectThat(JSON.stringify(new Store(store.dir).get()) === JSON.stringify(store.get()), 'everything should still be there after a restart');
  await page(`document.querySelector('.messages button').click()`);
  expectThat(await settle(poco, 1000, () => poco.settings().messages.length === 0), 'a message can be removed');

  // The window follows changes that are made in the menu.
  const calm = `window.controls.find(c => c.name === 'Calm mode').el.checked`, was = await page<boolean>(calm);
  poco.change({ calm: !was });
  await settle(poco, 200);
  expectThat(await page<boolean>(calm) === !was, 'the window should follow the menu');
  poco.change({ calm: false, animations: { howl: { on: true, often: 'normal' } } });
  await page(`document.querySelector('[aria-label="Play Howl"]').click()`);
  expectThat(await settle(poco, 1000, () => poco.brain.current === 'howl'), 'playing a trick should play it on the desktop too');

  // Clicking an ear on the big Poco leads to the ear color.
  poco.change({ look: DEFAULTS.look, animations: Object.fromEntries(Object.keys(poco.settings().animations).map(id => [id, { on: true, often: 'normal' }])) });
  await page(`document.querySelectorAll('[role=tab]')[0].click()`);
  await settle(poco, 300);
  const picked = await page<string>(`(() => {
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
  expectThat(picked === 'Ears and markings', `clicking an ear should lead to its color, not to ${picked}`);
  await pictures(poco, window);
}

/** Saves a picture of every tab when POCO_SHOTS names a folder, by day and by night. */
async function pictures(poco: Companion, window: NonNullable<SettingsWindow['window']>): Promise<void> {
  const folder = process.env['POCO_SHOTS'];
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  poco.change({ ...DEFAULTS, animations: {} });
  for (const theme of ['light', 'dark'] as const) {
    nativeTheme.themeSource = theme;
    for (let tab = 0; tab < 5; tab++) {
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
