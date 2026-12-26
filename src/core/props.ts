import { rgba } from './look.ts';
import type { PixelBuffer, Point, RGBA } from './pixels.ts';

export const PROPS = ['bone', 'sock', 'key', 'crown', 'slipper', 'stick', 'rope', 'ball', 'keyboard', 'clock', 'sign', 'treasure', 'bigkeys'] as const;
export type PropId = typeof PROPS[number];

export interface CueContext {
  /** Picks random details, so the same seed always draws the same thing. */
  seed: number;
  facing: 1 | -1;
  ink: 'off' | 'on' | 'inverted';
  seconds: number;
  /** How high Poco's front paws stand, near one first. Things that get stepped on go down with them. */
  steps?: readonly [number, number];
}
/** `k` runs from 0 to 1 while the cue is on screen. */
export type DrawCue = (out: Stamp, at: Point, k: number, c: CueContext) => void;
/** Paints on a fresh layer, outlines it, and lays it on the picture. */
export type Stamp = (line: RGBA, paint: (b: PixelBuffer) => void) => void;

export const FLOOR_Y = 84;
export const GOLD = rgba('#FFD24A');
export const GOLD_LIGHT = rgba('#FFF3B0');
export const GOLD_DARK = rgba('#B27714');
export const WHITE = rgba('#FFFFFF');
export const RED = rgba('#DD4B37');
const DARK = rgba('#3B3440');
const WOOD = rgba('#8A5A34');
const WOOD_LIGHT = rgba('#D9AE72');
const WOOD_DARK = rgba('#5A381C');

const BONE = ['.w.......w.', 'www.....www', 'wwwwwwwwwww', 'www.....www', '.w.......w.'];
const SOCK = ['rrrr...', 'wwww...', 'rrrr...', 'wwww...', 'rrrrrr.', 'wwwwwww', '.rrrrr.'];
const KEY = ['.ggg.......', 'gg.gg......', 'g...ggggggg', 'gg.gg..g.g.', '.ggg.......'];
const CROWN = ['g...g...g', 'gg.ggg.gg', 'ggggggggg', 'grggbggrg', 'ggggggggg'];
const SLIPPER = ['......ppp...', '..pppppppp..', '.ppppwwpppp.', 'pppppwwppppp', 'dddddddddddd'];

/** Draws a sprite centered on a point. */
export function centered(b: PixelBuffer, rows: string[], key: Record<string, RGBA>, x: number, y: number, flip = false): void {
  b.sprite(rows, key, Math.round(x - rows[0]!.length / 2), Math.round(y - rows.length / 2), flip);
}

export function drawBone(out: Stamp, x: number, y: number): void {
  out(rgba('#574A3F'), b => centered(b, BONE, { w: WHITE }, x, y));
}

/** The ball's radius, where it sits from the mouth, and the size of the picture it needs on its own. */
export const BALL = { r: 8, dx: 3, dy: 4, grid: 24 } as const;

const TREASURES = ['bone', 'sock', 'key', 'crown'] as const;

export const DRAW_PROP: Record<PropId, DrawCue> = {
  bone: (out, at, _k, c) => drawBone(out, at.x + c.facing * 2, at.y),
  sock: (out, at, _k, c) => out(rgba('#6E221A'), b => centered(b, SOCK, { r: RED, w: WHITE }, at.x + c.facing * 2, at.y + 3, c.facing < 0)),
  key: (out, at, _k, c) => out(GOLD_DARK, b => centered(b, KEY, { g: GOLD }, at.x + c.facing * 3, at.y, c.facing < 0)),
  crown: (out, at) => out(GOLD_DARK, b => centered(b, CROWN, { g: GOLD, r: RED, b: rgba('#2F63B8') }, at.x, at.y)),
  treasure: (out, at, k, c) => DRAW_PROP[TREASURES[Math.abs(Math.floor(c.seed)) % 4]!](out, at, k, c),
  slipper: (out, at, _k, c) => out(rgba('#2F4470'), b =>
    centered(b, SLIPPER, { p: rgba('#8DB1E3'), w: WHITE, d: DARK }, at.x + c.facing * 4, at.y + 1, c.facing < 0)),
  stick: (out, at) => out(WOOD_DARK, b => {
    b.capsule(at.x - 30, at.y + 1, at.x + 24, at.y, 1.5, WOOD);
    b.capsule(at.x - 20, at.y, at.x - 25, at.y - 6, 1, WOOD);
    b.capsule(at.x + 14, at.y, at.x + 18, at.y - 5, 1, WOOD);
  }),
  rope: (out, at, k, c) => out(rgba('#6B4A22'), b => {
    for (let y = 1; y <= at.y + 1; y++) {
      // Slants away from the face, and swings a whole number of times so that it can loop.
      const x = at.x + c.facing * (3 + (at.y - y) * 0.3) + Math.sin(y * 0.22 + k * Math.PI * 6) * 2.5 * (1 - y / (at.y + 1));
      for (let dx = -1; dx <= 1; dx++) b.set(x + dx, y, (y + dx) % 4 === 0 ? WOOD_DARK : WOOD_LIGHT);
    }
  }),
  ball: (out, at, _k, c) => out(rgba('#6E1D14'), b => {
    const x = at.x + c.facing * BALL.dx, y = at.y + BALL.dy, r = BALL.r;
    b.ellipse(x, y, r, r, RED);
    b.inside = true;
    b.capsule(x - r, y + 2, x + r, y - 2, 1.4, WHITE);
    b.ellipse(x - 3, y - 4.5, 1.6, 1.2, WHITE);
  }),
  keyboard: (out, at, k) => out(rgba('#4B5262'), b => {
    const x0 = Math.round(at.x) - 18, y0 = FLOOR_Y - 2, line = rgba('#6B7280');
    for (let y = y0; y < y0 + 8; y++) for (let x = x0; x <= x0 + 36; x++) {
      const gap = (y - y0) % 3 === 0 || (x - x0) % 4 === 0;
      const pressed = Math.floor((x - x0) / 4) === Math.floor(k * 40) % 9 && Math.floor((y - y0) / 3) === Math.floor(k * 13) % 2;
      b.set(x, y, gap || pressed ? line : rgba('#EEF1F6'));
    }
  }),
  bigkeys: (out, at, _k, c) => {
    [2, 24].forEach((dx, i) => {
      // As high as the paw on it, but a key neither follows a paw into the air nor sinks into the floor.
      const x = at.x + c.facing * dx, top = FLOOR_Y - 10 * Math.min(0.95, Math.max(0.35, c.steps?.[i] ?? 1));
      out(rgba('#3F4450'), b => {
        for (let y = top; y <= FLOOR_Y + 3; y++) b.capsule(x - 6, y, x + 6, y, 3, rgba('#7C828D'));
        b.capsule(x - 6, top, x + 6, top, 3, rgba('#E4E7EC'));
        b.capsule(x - 5, top, x + 5, top, 1.8, rgba('#C3C8D0'));
      });
    });
  },
  clock: (out, at, k, c) => out(rgba('#6E221A'), b => {
    const x = at.x + c.facing * 29, y = FLOOR_Y - 8;
    b.ellipse(x - 5, y - 7, 2.4, 2, RED);
    b.ellipse(x + 5, y - 7, 2.4, 2, RED);
    b.capsule(x - 4, y + 6, x - 5, y + 8, 1, RED);
    b.capsule(x + 4, y + 6, x + 5, y + 8, 1, RED);
    b.ellipse(x, y, 7.5, 7.5, RED);
    b.ellipse(x, y, 5.6, 5.6, WHITE);
    const turn = k * Math.PI * 2 - Math.PI / 2;
    b.capsule(x, y, x + Math.cos(turn) * 4, y + Math.sin(turn) * 4, 0.6, DARK);
    b.capsule(x, y, x, y - 2.5, 0.6, DARK);
  }),
  sign: (out, at, _k, c) => {
    const x = Math.round(at.x + c.facing * 25), top = Math.round(at.y) - 40;
    out(WOOD_DARK, b => b.capsule(x, top + 8, x, at.y + 3, 1.2, WOOD));
    out(WOOD_DARK, b => {
      for (let y = top; y < top + 15; y++) for (let dx = -9; dx <= 9; dx++) b.set(x + dx, y, WOOD_LIGHT);
      b.capsule(x, top + 3, x, top + 8, 1, WOOD_DARK);
      b.ellipse(x, top + 11.5, 1.1, 1.1, WOOD_DARK);
    });
  },
};
