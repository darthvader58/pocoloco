// Draws the app icon: node tools/icons.ts
import { DEFAULT_LOOK, rgba } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { REST } from '../src/core/pose.ts';
import { writePng } from './png.ts';

const SIZE = 128, EDGE = 12, ZOOM = 2;
const poco = new PixelBuffer(GRID, GRID), icon = new PixelBuffer(SIZE, SIZE);
drawPoco(poco, { ...REST, eyeOpen: 1, mouth: 0.5, tongue: 0.5 }, DEFAULT_LOOK, 0);

/** Rounded corners, like the other icons on a Mac. */
const inside = (x: number, y: number): boolean => {
  const half = SIZE / 2 - EDGE, u = Math.abs(x + 0.5 - SIZE / 2) / half, v = Math.abs(y + 0.5 - SIZE / 2) / half;
  return u ** 5 + v ** 5 <= 1;
};
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
  if (!inside(x, y)) continue;
  const hill = 88 + Math.sin(x / 21) * 5;
  icon.set(x, y, rgba(y > hill ? '#84BD6C' : y > 66 ? '#BFE3F6' : y > 38 ? '#A6D6F1' : '#8FCAEC'));
  const i = (Math.floor((y - EDGE - 4) / ZOOM + 19) * GRID + Math.floor((x - SIZE / 2) / ZOOM + 48)) * 4;
  if (poco.data[i + 3]) icon.set(x, y, [poco.data[i]!, poco.data[i + 1]!, poco.data[i + 2]!, 255]);
}
writePng('build/icon.png', icon, 8);
console.log('build/icon.png');
