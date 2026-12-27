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
const SLIPPER = ['.......pppp...', '......pppppp..', '.....pppwwppp.', 'llllllppwwpppp', 'llllllpppppppp', 'dddddddddddddd'];
// What Poco digs up. Bigger than what Poco carries around, because it is the star of its story.
const BONE_BIG = ['.ww.........ww.', 'wwww.......wwww', 'wwwwwwwwwwwwwww', '.wwwwwwwwwwwww.', 'wwwwwwwwwwwwwww', 'wwww.......wwww', '.ww.........ww.'];
const SOCK_BIG = ['rrrrr.....', 'wwwww.....', 'rrrrr.....', 'wwwww.....', 'rrrrr.....', 'wwwwww....', 'rrrrrrrr..', 'wwwwwwwwww', 'rrrrrrrrrr', '.wwwwwwww.'];
const KEY_BIG = ['.gggg..........', 'gg..gg.........', 'g....gggggggggg', 'g....gggggggggg', 'gg..gg...gg.gg.', '.gggg....gg.gg.'];
const CROWN_BIG = ['g.....g.....g', 'gg...ggg...gg', 'ggg.ggggg.ggg', 'ggggggggggggg', 'ggrggbbbggrgg', 'ggggggggggggg', 'ggggggggggggg'];

/** Draws a sprite centered on a point. */
export function centered(b: PixelBuffer, rows: string[], key: Record<string, RGBA>, x: number, y: number, flip = false): void {
  b.sprite(rows, key, Math.round(x - rows[0]!.length / 2), Math.round(y - rows.length / 2), flip);
}

export function drawBone(out: Stamp, x: number, y: number): void {
  out(rgba('#574A3F'), b => centered(b, BONE, { w: WHITE }, x, y));
}

/**
 * The ball's radius, where it sits from the mouth, and the size of its own picture. That one has a wide empty edge,
 * because a small ball is hard to grab.
 */
export const BALL = { r: 8, dx: 3, dy: 4, grid: 36 } as const;

const LETTERS = [['###', '#.#', '###', '#..', '#..'], ['###', '#.#', '#.#', '#.#', '###']];
const TREASURES: { rows: string[]; line: RGBA; colors: Record<string, RGBA> }[] = [
  { rows: BONE_BIG, line: rgba('#574A3F'), colors: { w: WHITE } },
  { rows: SOCK_BIG, line: rgba('#6E221A'), colors: { r: RED, w: WHITE } },
  { rows: KEY_BIG, line: GOLD_DARK, colors: { g: GOLD } },
  { rows: CROWN_BIG, line: GOLD_DARK, colors: { g: GOLD, r: RED, b: rgba('#2F63B8') } },
];

export const DRAW_PROP: Record<PropId, DrawCue> = {
  bone: (out, at, _k, c) => drawBone(out, at.x + c.facing * 2, at.y),
  sock: (out, at, _k, c) => out(rgba('#6E221A'), b => centered(b, SOCK, { r: RED, w: WHITE }, at.x + c.facing * 2, at.y + 3, c.facing < 0)),
  key: (out, at, _k, c) => out(GOLD_DARK, b => centered(b, KEY, { g: GOLD }, at.x + c.facing * 3, at.y, c.facing < 0)),
  crown: (out, at) => out(GOLD_DARK, b => centered(b, CROWN, { g: GOLD, r: RED, b: rgba('#2F63B8') }, at.x, at.y)),
  treasure: (out, at, _k, c) => {
    const { rows, line, colors } = TREASURES[Math.abs(Math.floor(c.seed)) % 4]!;
    out(line, b => centered(b, rows, colors, at.x + c.facing * 3, at.y + 4, c.facing < 0));
  },
  slipper: (out, at, _k, c) => out(rgba('#2F4470'), b =>
    centered(b, SLIPPER, { p: rgba('#8DB1E3'), w: WHITE, l: rgba('#F3D9C9'), d: DARK }, at.x + c.facing * 5, at.y + 2, c.facing < 0)),
  stick: (out, at, _k, c) => out(WOOD_DARK, b => {
    const f = c.facing;
    b.capsule(at.x - f * 30, at.y + 1, at.x + f * 24, at.y, 1.5, WOOD);
    b.capsule(at.x - f * 20, at.y, at.x - f * 25, at.y - 6, 1, WOOD);
    b.capsule(at.x + f * 14, at.y, at.x + f * 18, at.y - 5, 1, WOOD);
  }),
  rope: (out, at, _k, c) => out(rgba('#6B4A22'), b => {
    // Pulled tight, from the mouth to a knot that something out there will not let go of.
    const end = c.facing > 0 ? 93 : 2, y1 = 62;
    for (let i = 0, n = Math.abs(end - at.x) - 7; i <= n; i++) {
      const x = at.x + c.facing * i, y = at.y + 1 + (y1 - at.y - 1) * (i / n);
      for (let d = -1; d <= 1; d++) b.set(x, y + d, (Math.round(x) + d + 96) % 4 === 0 ? WOOD_DARK : WOOD_LIGHT);
    }
    b.ellipse(end - c.facing * 7, y1, 2.6, 3, WOOD_LIGHT);
    b.set(end - c.facing * 7, y1, WOOD_DARK);
    for (const d of [-3, 0, 3]) b.capsule(end - c.facing * 4, y1, end, y1 + d, 0.5, WOOD_LIGHT);
  }),
  ball: (out, at, _k, c) => out(rgba('#6E1D14'), b => {
    const x = at.x + c.facing * BALL.dx, y = at.y + BALL.dy, r = BALL.r;
    // Red would turn black next to a black nose, so without colors the ball is white.
    const [skin, band] = c.ink === 'off' ? [RED, WHITE] : [WHITE, DARK];
    b.ellipse(x, y, r, r, skin);
    b.inside = true;
    b.capsule(x - r, y + 2, x + r, y - 2, 1.4, band);
    b.ellipse(x - 3, y - 4.5, 1.6, 1.2, band);
  }),
  keyboard: (out, at, k, c) => out(rgba('#4B5262'), b => {
    const x0 = Math.round(at.x) - 18, y0 = FLOOR_Y - 3, line = rgba('#6B7280');
    for (let y = y0; y < y0 + 10; y++) for (let x = x0; x <= x0 + 36; x++) {
      const gap = (y - y0) % 3 === 0 || (x - x0) % 4 === 0;
      // The keys under a paw that is down, somewhere new each time.
      const pressed = [-1, 1].some((side, i) => (c.steps?.[i] ?? 0) < 0.12 && Math.floor((x - x0) / 4) === 4 + side * 3 + (Math.floor(k * 8 + i) % 3) - 1 && Math.floor((y - y0) / 3) === 2 - (Math.floor(k * 8) % 2));
      b.set(x, y, gap || pressed ? line : rgba('#EEF1F6'));
    }
  }),
  bigkeys: (out, at, _k, c) => {
    [2, 24].forEach((dx, i) => {
      // As high as the paw on it, but a key neither follows a paw into the air nor sinks into the floor.
      const x = Math.round(at.x + c.facing * dx), top = Math.round(FLOOR_Y - 10 * Math.min(0.95, Math.max(0.35, c.steps?.[i] ?? 1)));
      const box = (b: PixelBuffer, y0: number, y1: number, half: number, color: RGBA) => {
        for (let y = y0; y <= y1; y++) for (let d = -half; d <= half; d++) b.set(x + d, y, color);
      };
      out(rgba('#3F4450'), b => {
        box(b, top + 2, FLOOR_Y + 5, 9, rgba('#6B7280'));
        box(b, top - 3, top + 1, 8, rgba('#E4E7EC'));
        box(b, top - 2, top, 6, rgba('#C9CED6'));
        // A letter on the front, which goes down with the key. P and O, for Poco.
        LETTERS[i]!.forEach((row, dy) => [...row].forEach((dot, d) => {
          if (dot === '#' && top + 4 + dy <= FLOOR_Y + 4) b.set(x - 1 + d, top + 4 + dy, WHITE);
        }));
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
    // Held up high in the raised paw, clear of the ears.
    const x = Math.round(at.x + c.facing * 24), top = Math.round(at.y) - 63;
    out(WOOD_DARK, b => b.capsule(x, top + 8, x, at.y - 14, 1.2, WOOD));
    out(WOOD_DARK, b => {
      for (let y = top; y < top + 15; y++) for (let dx = -9; dx <= 9; dx++) b.set(x + dx, y, WOOD_LIGHT);
      b.capsule(x, top + 3, x, top + 8, 1, WOOD_DARK);
      b.ellipse(x, top + 11.5, 1.1, 1.1, WOOD_DARK);
    });
  },
};
