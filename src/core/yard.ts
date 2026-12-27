import { rgba } from './look.ts';
import type { PixelBuffer, RGBA } from './pixels.ts';

/** The same scattered numbers every time, from 0 to 1. */
const scatter = (i: number): number => { const v = Math.sin(i * 127.1 + 3.7) * 43_758.5; return v - Math.floor(v); };

/**
 * Paints the place where Poco stands: a meadow by day, the same meadow at night. The house is
 * `house` pixels from the left. A howling Poco brings a moon along, so it can be left out. Returns the row Poco's feet belong on.
 */
export function drawYard(b: PixelBuffer, dark: boolean, house: number, moon = true): number {
  const { w, h } = b;
  const c = (light: string, night: string): RGBA => rgba(dark ? night : light);
  const ground = Math.round(h * 0.62);
  const sky = [c('#8fcaec', '#141938'), c('#a6d6f1', '#1a2149'), c('#bfe3f6', '#232c5e'), c('#d8effa', '#303b75')];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.set(x, y, sky[Math.min(3, Math.floor((y / ground) * 4))]!);

  if (dark) {
    for (let i = 0; i < w * 0.46; i++) b.set(Math.floor(scatter(i) * w), Math.floor(scatter(i + 99) * ground * 0.8), i % 5 ? rgba('#8f9ad0') : rgba('#ffffff'));
    if (moon) { b.ellipse(77, 22, 8, 8, rgba('#fff1b8')); b.ellipse(80.5, 19.5, 7, 7, sky[1]!); }
  } else {
    for (let i = 0; i < w / 33; i++) {
      const x = 20 + i * 54 - (i % 3 === 2 ? 82 : 0) + Math.floor(i / 3) * -62, [y, s] = ([[18, 1], [34, 0.75], [52, 0.5]] as const)[i % 3]!;
      b.ellipse(x - 8 * s, y, 7 * s, 4 * s, rgba('#ffffff'));
      b.ellipse(x, y - 3 * s, 8 * s, 6 * s, rgba('#ffffff'));
      b.ellipse(x + 9 * s, y, 7 * s, 4 * s, rgba('#ffffff'));
    }
  }
  const far = c('#a5d08d', '#2c4d55'), near = c('#84bd6c', '#22403f'), blade = c('#5f9c4e', '#36605a');
  for (let x = 16; x < w + 50; x += 150) { b.ellipse(x, ground + 14, 58, 26, far); b.ellipse(x + 76, ground + 18, 48, 26, far); }

  // Poco's house, with a halo of its own.
  const wall = c('#f3dfb8', '#8a7f8c'), roof = c('#d9483b', '#8e3440'), door = c('#5a381c', '#1b1730'), gold = c('#ffd24a', '#e8bd4a');
  const hx = house, hy = ground - 5;
  for (let y = 0; y < 14; y++) for (let x = -9; x <= 9; x++) b.set(hx + x, hy - y, wall);
  for (let y = 0; y < 9; y++) for (let x = -12 + y * 1.35; x <= 12 - y * 1.35; x++) b.set(hx + x, hy - 14 - y, roof);
  b.ellipse(hx, hy - 5, 4.4, 5, door);
  for (let x = -4; x <= 4; x++) for (let y = 0; y < 5; y++) b.set(hx + x, hy - y, door);
  for (let i = 0; i < 40; i++) b.set(hx + Math.cos(i * 0.157) * 6, hy - 27 + Math.sin(i * 0.157) * 1.8, gold);

  for (let x = 0; x < w; x++) for (let y = ground + Math.round(Math.sin(x / 17) * 2.4); y < h; y++) b.set(x, y, near);
  for (let i = 0; i < w * 0.4; i++) {
    const x = Math.floor(scatter(i) * w), y = ground + 7 + Math.floor(scatter(i + 99) * Math.max(24, h - ground - 40));
    b.set(x, y, blade); b.set(x, y - 1, blade); b.set(x + 1, y, blade);
    if (i % 6 === 0) { b.set(x + 4, y, c('#ffffff', '#93a7c4')); b.set(x + 4, y - 1, c('#ffd24a', '#c9ad5c')); }
  }
  return ground + 12;
}
