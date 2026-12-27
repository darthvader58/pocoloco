import { resize } from '../core/resize.ts';
import type { Frame } from '../main/petWindow.ts';
import type { PetBridge } from '../preload/pet.ts';
import { playSound } from './sounds.ts';

declare global { interface Window { pet: PetBridge } }

const canvas = document.querySelector<HTMLCanvasElement>('#poco')!;
const context = canvas.getContext('2d')!;

let grid = 0, scale = 1, last: Frame | null = null;

/** Draws the picture with exactly the pixels that this screen has, so that the system never has to stretch it. */
function draw(): void {
  if (!last || last.pixels.length !== grid * grid * 4) return;
  const size = Math.round(grid * scale * devicePixelRatio);
  if (canvas.width !== size) canvas.width = canvas.height = size;
  canvas.style.width = canvas.style.height = `${size / devicePixelRatio}px`;
  context.putImageData(new ImageData(resize(last.pixels, grid, size, last.line), size, size), 0, 0);
  window.pet.shown();
}

/** A window that moves to a sharper screen needs a new picture, also when Poco sits still. */
function watchSharpness(): void {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { draw(); watchSharpness(); }, { once: true });
}
watchSharpness();

window.pet.onSize((newGrid, newScale) => { [grid, scale] = [newGrid, newScale]; });
window.pet.onFrame(frame => {
  if (frame.sound) playSound(frame.sound.id, frame.sound.volume);
  last = frame;
  draw();
});

canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  window.pet.pointer('press');
});
for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, () => window.pet.pointer('release'));
canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  window.pet.pointer('menu');
});
