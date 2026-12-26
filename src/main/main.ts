import { app, Menu, screen, session, Tray } from 'electron';
import { join } from 'node:path';
import { DEFAULT_LOOK } from '../core/look.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { FLOOR, GRID } from '../core/poco.ts';
import { REST } from '../core/pose.ts';
import { drawClip, drawScene } from '../core/scene.ts';
import { loadClips } from './clips.ts';
import { goOffline } from './offline.ts';
import { PetWindow } from './petWindow.ts';
import { pawIcon } from './tray.ts';

const SMOKE = process.argv.includes('--smoke');
const SCALE = 3;
let errors = 0;
const report = (message: string): void => {
  errors++;
  console.error(`[poco] ${message}`);
};
process.on('uncaughtException', e => report(e.stack ?? e.message));
process.on('unhandledRejection', e => report(String(e)));

app.commandLine.appendSwitch('disable-background-networking');
if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start);
app.on('window-all-closed', () => { /* Poco stays until you quit */ });

async function start(): Promise<void> {
  if (process.platform === 'darwin') app.dock?.hide();
  const network = goOffline(session.defaultSession);
  const clips = loadClips(join(import.meta.dirname, 'clips'), report);
  const pet = new PetWindow({ scale: SCALE, overFullscreen: true });
  pet.window.webContents.on('console-message', e => { if (e.level === 'error') report(e.message); });
  pet.window.webContents.on('render-process-gone', (_e, d) => report(`the window crashed: ${d.reason}`));
  await pet.ready;

  const area = screen.getPrimaryDisplay().workArea;
  const origin: Point = { x: area.x + area.width - GRID * SCALE, y: area.y + area.height - (FLOOR + 1) * SCALE };
  pet.moveTo(origin);
  const picture = new PixelBuffer(GRID, GRID);
  const show = (): void => pet.show({ pixels: picture.data, text: null, clock: null, sound: null });

  if (SMOKE) {
    for (const clip of clips.values()) for (let i = 0; i < 5; i++) {
      picture.clear();
      drawClip(picture, clip, (clip.seconds * i) / 5, DEFAULT_LOOK, i);
      show();
      await new Promise(done => setTimeout(done, 10));
    }
    await new Promise(done => setTimeout(done, 300));
    if (pet.shown === 0) report('no frame was ever shown');
    console.log(JSON.stringify({ clips: clips.size, errors, blocked: network.blocked() }));
    app.exit(errors || network.blocked() ? 1 : 0);
    return;
  }

  const tray = new Tray(pawIcon());
  tray.setToolTip('Poco');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Quit Pocoloco', click: () => app.quit() }]));

  const began = Date.now();
  setInterval(() => {
    const seconds = (Date.now() - began) / 1000;
    picture.clear();
    drawScene(picture, { ...REST, squash: Math.sin(seconds * 2.2) * 0.12 }, [], DEFAULT_LOOK, seconds, 1);
    show();
    const c = screen.getCursorScreenPoint();
    pet.setClickable(picture.alphaAt((c.x - origin.x) / SCALE - 0.5, (c.y - origin.y) / SCALE - 0.5) > 0);
  }, 1000 / 30);
}
