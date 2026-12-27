import type { PetBridge } from '../preload/pet.ts';
import { playSound } from './sounds.ts';

declare global { interface Window { pet: PetBridge } }

const canvas = document.querySelector<HTMLCanvasElement>('#poco')!;
const context = canvas.getContext('2d')!;

window.pet.onSize((grid, scale) => {
  canvas.width = canvas.height = grid;
  canvas.style.width = canvas.style.height = `${canvas.width * scale}px`;
});
window.pet.onFrame(frame => {
  if (frame.sound) playSound(frame.sound.id, frame.sound.volume);
  if (frame.pixels.length !== canvas.width * canvas.height * 4) return;
  context.putImageData(new ImageData(new Uint8ClampedArray(frame.pixels), canvas.width, canvas.height), 0, 0);
  window.pet.shown();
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
