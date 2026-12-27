import { changed, resize, scaled } from '../core/resize.ts';
import type { Frame } from '../main/petWindow.ts';
import type { PetBridge } from '../preload/pet.ts';
import { playSound } from './sounds.ts';

declare global { interface Window { pet: PetBridge } }

const canvas = document.querySelector<HTMLCanvasElement>('#poco')!;
// Finished pictures are only copied in, so the graphics processor would be a detour.
const context = canvas.getContext('2d', { willReadFrequently: true })!;

let grid = 0, scale = 1, last: Frame | null = null;
/** What is on the screen now. */
let drawn: Frame | null = null, image = new ImageData(1, 1), told = -Infinity;

/** Draws the picture with exactly the pixels that this screen has, so that the system never has to stretch it. */
function draw(): void {
  if (!last || last.pixels.length !== grid * grid * 4) return;
  const size = Math.round(grid * scale * devicePixelRatio);
  if (image.width !== size) {
    canvas.width = canvas.height = size;
    image = new ImageData(size, size);
    drawn = null;
  }
  canvas.style.width = canvas.style.height = `${size / devicePixelRatio}px`;
  const part = drawn?.line === last.line ? changed(drawn.pixels, last.pixels, grid) : { x: 0, y: 0, w: grid, h: grid };
  drawn = last;
  if (part) {
    const { x, y, w, h } = scaled(part, grid, size);
    resize(last.pixels, grid, size, last.line, image.data, { x, y, w, h });
    context.putImageData(image, 0, 0, x, y, w, h);
  }
  // Poco only needs to know that the page is alive, not about every picture.
  if (performance.now() - told > 400) { told = performance.now(); window.pet.shown(); }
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
