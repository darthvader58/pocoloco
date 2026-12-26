import type { Look } from './look.ts';
import type { PixelBuffer } from './pixels.ts';

export const INK = '#141414';
export const PAPER = '#FFFFFF';

/** The same look with its fur and collar swapped for ink and paper. */
export function inkLook(look: Look): Look {
  return { ...look, body: PAPER, belly: PAPER, ears: INK, collar: INK };
}

/** Turns every pixel into ink or paper, whichever is closer. */
export function toInk(buf: PixelBuffer, inverted: boolean): void {
  const d = buf.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const light = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]! > 127;
    const v = light !== inverted ? 255 : 0x14;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
}
