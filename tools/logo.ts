// Draws the logo for the README, for light and dark pages: node tools/logo.ts
import { DEFAULT_LOOK, rgba } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { REST } from '../src/core/pose.ts';
import { writePng } from './png.ts';

/** Where Poco is in their own picture, the round part of a letter, how thick its lines are, and where the word stands. */
const LEFT = 15, TOP = 11, WIDE = 70, HIGH = 77;
const ROUND = 14, THICK = 8, STEM = 14, GAP = 4, MIDDLE = 44, START = WIDE + 10;
const poco = new PixelBuffer(GRID, GRID);
drawPoco(poco, { ...REST, eyeOpen: 1, mouth: 0.5, tongue: 0.5 }, DEFAULT_LOOK, 0);

/** Whether a letter covers a point. `x` counts from its left edge, and `y` from the middle of its round part. */
const LETTERS: Record<string, { width: number; covers: (x: number, y: number) => boolean }> = {
  o: { width: ROUND * 2, covers: (x, y) => ring(x, y) },
  c: { width: ROUND * 2 - 2, covers: (x, y) => ring(x, y) && !(x > ROUND && Math.abs(y) < (x - ROUND) * 0.75) },
  p: { width: ROUND * 2, covers: (x, y) => ring(x, y) || bar(x, y, -ROUND, ROUND + STEM) },
  l: { width: THICK, covers: (x, y) => bar(x, y, -ROUND - STEM, ROUND) },
};
const ring = (x: number, y: number): boolean => { const r = Math.hypot(x - ROUND, y); return r <= ROUND && r > ROUND - THICK; };
const bar = (x: number, y: number, from: number, to: number): boolean =>
  x >= 0 && x < THICK && y >= from && y < to && !((x < 1 || x >= THICK - 1) && (y < from + 1 || y >= to - 1));

function logo(path: string, color: string): void {
  const word = [...'pocoloco'].map(l => LETTERS[l]!), width = START + word.reduce((sum, l) => sum + l.width + GAP, -GAP);
  const page = new PixelBuffer(width, HIGH);
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    const i = ((y + TOP) * GRID + x + LEFT) * 4;
    if (poco.data[i + 3]) page.set(x, y, [poco.data[i]!, poco.data[i + 1]!, poco.data[i + 2]!, 255]);
  }
  let left = START;
  for (const { width: w, covers } of word) {
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < w; x++) if (covers(x + 0.5, y + 0.5 - MIDDLE)) page.set(left + x, y, rgba(color));
    left += w + GAP;
  }
  writePng(path, page, 4);
  console.log(`${path}, ${width} by ${HIGH} pixels of Poco`);
}
logo('docs/logo-light.png', '#574A3F');
logo('docs/logo-dark.png', '#F6E3C0');
