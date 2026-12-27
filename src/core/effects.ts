import type { Cue } from './clip.ts';
import { toInk } from './ink.ts';
import { rgba, type Look } from './look.ts';
import { PixelBuffer, type RGBA } from './pixels.ts';
import { GRID, type Anchors } from './poco.ts';
import { BALL, centered, DRAW_PROP, drawBone, FLOOR_Y, GOLD, GOLD_DARK, GOLD_LIGHT, WHITE, type CueContext, type DrawCue, type PropId, type Stamp } from './props.ts';

export { BALL, PROPS, type CueContext, type PropId } from './props.ts';
export const EFFECTS = ['hearts', 'bolt', 'stars', 'storm', 'dirt', 'hole', 'trail', 'hic', 'dust', 'moon', 'dream', 'butterfly', 'sparkle', 'pawprint', 'rain', 'sweat', 'zzz', 'thought'] as const;
export type EffectId = typeof EFFECTS[number];

const HEART = ['.rr.rr.', 'rwrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'];
const HEART_SMALL = ['r.r', 'rrr', '.r.'];
const STAR = ['..g..', 'ggggg', '.ggg.', '.g.g.'];
const BIG_BOLT = ['.....ggg', '....ggg.', '...ggg..', '..gggggg', '.....gg.', '....gg..', '...gg...', '..g.....'];
const BOLT = ['...gg', '..gg.', '.gggg', '...g.', '..g..', '.g...'];
const Z = ['wwwww', '...w.', '..w..', '.w...', 'wwwww'];
const Z_SMALL = ['www', '.w.', 'www'];
const WINGS = [['ww...ww', 'wwwdwww', '.wwdww.', '.ww.ww.'], ['.w...w.', '.wwdww.', '..wdw..', '..w.w..']];

const EARTH = rgba('#8A5A34');
const EARTH_DARK = rgba('#5A381C');
const CLEAR: RGBA = [0, 0, 0, 0];
const PRINT = ['.d.d.', 'd...d', '.ddd.', '.ddd.'];
const HIC = ['w...w......w', 'w..........w', 'ww..w..ww..w', 'w.w.w.w.....', 'w.w.w..ww..w'];
const EARTH_LIGHT = rgba('#B07A4C');

/** A steady "random" number from 0 to 1. */
const dice = (seed: number, i: number) => {
  const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const loop = (v: number) => v - Math.floor(v);
/** Grows in, stays, then shrinks away. Used instead of fading, which two colors cannot do. */
const grow = (k: number, edge = 0.15) => Math.max(0, Math.min(1, k / edge, (1 - k) / edge));

function puff(out: Stamp, line: RGBA, fill: RGBA, x: number, y: number, s: number): void {
  out(line, b => {
    b.ellipse(x - 9 * s, y + 1, 6 * s, 4 * s, fill);
    b.ellipse(x, y - 2 * s, 8 * s, 6 * s, fill);
    b.ellipse(x + 9 * s, y + 1, 6.5 * s, 4.4 * s, fill);
    b.ellipse(x, y + 2 * s, 13 * s, 3.4 * s, fill);
  });
}

const DRAW_EFFECT: Record<EffectId, DrawCue> = {
  hearts: (out, at, k, c) => {
    for (let i = 0; i < 3; i++) {
      const p = loop(k * 2 + i / 3);
      const x = at.x + (i - 1) * 14 + Math.sin(p * 6 + i + c.seed) * 2, y = Math.max(5, at.y - 1 - p * 20);
      out(rgba('#8E2B45'), b => centered(b, p < 0.2 || p > 0.8 ? HEART_SMALL : HEART, { r: rgba('#FF7A93'), w: WHITE }, x, y));
    }
  },
  bolt: (out, at, k, c) => {
    if (k > 0.95) return;
    out(GOLD_DARK, b => centered(b, BIG_BOLT, { g: GOLD }, at.x + c.facing * (9 + k * 26), at.y + 6 + k * 12, c.facing < 0));
    for (const s of [-1, 1]) out(rgba('#6F7F99'), b => b.ellipse(at.x + c.facing * (6 + k * 9), at.y + 3 + s * (3 + k * 5), 2.2 * (1 - k) + 0.4, 1.8 * (1 - k) + 0.4, WHITE));
  },
  stars: (out, at, k) => {
    for (let i = 0; i < 4; i++) {
      const a = (k * 2 + i / 4) * Math.PI * 2;
      out(GOLD_DARK, b => centered(b, STAR, { g: GOLD }, at.x + Math.cos(a) * 25, at.y + 7 + Math.sin(a) * 4));
    }
  },
  storm: (out, at, k) => {
    const y = at.y - 14 + Math.sin(k * Math.PI * 2) * 1;
    if (Math.floor(k * 12) % 4 === 1) out(GOLD_DARK, b => centered(b, BOLT, { g: GOLD }, at.x - 20, y + 9));
    if (Math.floor(k * 12) % 4 === 3) out(GOLD_DARK, b => centered(b, BOLT, { g: GOLD }, at.x + 23, y + 9));
    puff(out, rgba('#2E3344'), rgba('#6A7084'), at.x, y, 1);
  },
  hole: (out, at, k, c) => {
    const s = grow(k, 0.07), heap = Math.min(1, k / 0.4) * s;
    if (s <= 0) return;
    const x = at.x + c.facing * 19;
    out(EARTH_DARK, b => {
      b.ellipse(x, FLOOR_Y, 16 * s, 4.6 * s, EARTH_LIGHT);
      b.ellipse(x, FLOOR_Y + 0.5, 12.5 * s, 3 * s, rgba('#2E1A0E'));
    });
    out(EARTH_DARK, b => {
      // A mound: rows that get wider towards the ground.
      const x0 = at.x - c.facing * 34, high = 2 + 9 * heap;
      for (let i = 0; i <= high; i++) b.capsule(x0 - (i / high) ** 0.7 * (3 + 9 * heap), FLOOR_Y + 3 - high + i, x0 + (i / high) ** 0.7 * (3 + 9 * heap), FLOOR_Y + 3 - high + i, 0.6, EARTH);
      b.inside = true;
      for (const [dx, dy] of [[-1, 0.3], [-4, 0.6], [3, 0.55], [6, 0.8], [-7, 0.85]] as const) b.ellipse(x0 + dx * heap, FLOOR_Y + 3 - high * (1 - dy), 1.6 * heap, 0.8 * heap, EARTH_LIGHT);
    });
  },
  dirt: (out, at, k, c) => {
    for (let i = 0; i < 10; i++) {
      const p = loop(k * 7 + i / 10), far = 0.7 + dice(c.seed, i) * 0.4;
      out(EARTH_DARK, b => b.ellipse(at.x - c.facing * (14 + p * 28 * far), FLOOR_Y - 5 - Math.sin(p * Math.PI) * 38 * far, 1.6 + dice(c.seed, i + 9), 1.7, EARTH));
    }
  },
  dust: (out, at, k, c) => {
    for (let i = 0; i < 3; i++) {
      const p = loop(k * 3 + i / 3), r = 4.2 * (1 - p) + 0.5;
      out(rgba('#80776A'), b => b.ellipse(at.x - c.facing * (12 + p * 20), FLOOR_Y - 2 - p * 5 - i, r, r * 0.8, rgba('#F1EADF')));
    }
  },
  moon: (out, _at, k, c) => {
    const s = grow(k, 0.12), x = c.facing > 0 ? 79 : 16, y = 17 + (1 - Math.min(1, k / 0.25)) * 18;
    out(rgba('#8C7428'), b => {
      b.ellipse(x, y, 10.5 * s, 10.5 * s, rgba('#FFF1B8'));
      b.inside = true;
      const crater = rgba('#8F7C3A');
      b.ellipse(x - 4 * s, y - 3 * s, 2.2 * s, 2 * s, crater);
      b.ellipse(x + 3 * s, y + 3 * s, 2.8 * s, 2.4 * s, crater);
      b.ellipse(x + 4 * s, y - 5 * s, 1.3 * s, 1.2 * s, crater);
    });
  },
  dream: (out, at, k, c) => {
    const s = grow(k), line = rgba('#5B5566'), x = at.x + c.facing * 4, bob = Math.sin(k * Math.PI * 4);
    if (s <= 0) return;
    out(line, b => b.ellipse(x - c.facing * 2, at.y - 17, 1.6 * s, 1.5 * s, WHITE));
    out(line, b => b.ellipse(x, at.y - 23, 2.6 * s, 2.3 * s, WHITE));
    out(line, b => b.ellipse(x, at.y - 36 + bob, 14 * s, 9 * s, WHITE));
    if (s > 0.9) drawBone(out, x, at.y - 36 + bob);
  },
  butterfly: (out, at, k, c) => {
    const landed = k > 0.6 && k < 0.85, near = Math.min(1, k / 0.6), away = Math.max(0, (k - 0.85) / 0.15);
    const x = at.x + c.facing * ((1 - near) * 22 + away * 14) + (landed ? 0 : Math.sin(k * 26) * 5 * (1 - near * 0.8));
    const y = at.y - 4 - (1 - near) * 22 - away * 26 + (landed ? 0 : Math.cos(k * 34) * 4 * (1 - near * 0.8));
    const flap = Math.floor(c.seconds * (landed ? 2 : 9)) % 2;
    out(rgba('#2F4F86'), b => centered(b, WINGS[flap]!, { w: rgba('#9CC4F7'), d: rgba('#2A2233') }, x, y));
  },
  sparkle: (out, at, k, c) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6 + dice(c.seed, i) * 0.12) * Math.PI * 2, s = Math.abs(Math.sin((k * 3 + i / 6) * Math.PI));
      const x = at.x + Math.cos(a) * 36, y = at.y + 2 + Math.sin(a) * 27;
      if (s > 0.25) out(GOLD_DARK, b => {
        b.capsule(x - 3 * s, y, x + 3 * s, y, 0.5, GOLD);
        b.capsule(x, y - 3 * s, x, y + 3 * s, 0.5, GOLD);
        b.set(x, y, GOLD_LIGHT);
      });
    }
  },
  pawprint: (out, at, k) => {
    const s = grow(k, 0.18);
    const pad = (dx: number, dy: number, rx: number, ry: number) => out(GOLD_DARK, b => {
      b.ellipse(at.x + dx * s, at.y + dy * s, rx * s, ry * s, GOLD);
      b.ellipse(at.x + dx * s, at.y + dy * s, rx * s * 0.5, ry * s * 0.5, GOLD_LIGHT);
    });
    pad(0, 3, 7.5, 6); pad(-9, -4, 2.8, 3.4); pad(-3.4, -8, 2.8, 3.6); pad(3.4, -8, 2.8, 3.6); pad(9, -4, 2.8, 3.4);
  },
  rain: (out, at, k, c) => {
    const s = grow(k, 0.1), y = at.y - 15, drop = rgba('#3F78C4');
    out(CLEAR, b => {
      for (let i = 0; i < 12; i++) {
        const p = loop(k * 10 + i / 12 + dice(c.seed, i) * 0.5), x = Math.round(at.x - 18 + i * 3.3);
        for (let d = 0; d < 4; d++) b.set(x, y + 5 + p * (FLOOR_Y - y - 5) + d, drop);
      }
    });
    puff(out, rgba('#4E678C'), rgba('#B7C8E0'), at.x, y, 0.5 + s * 0.7);
  },
  trail: (out, at, k, c) => {
    // Paw prints on the ground that Poco walks along.
    for (let i = 0; i < 3; i++) {
      const p = loop(k * 7 + i / 3);
      out(CLEAR, b => centered(b, PRINT, { d: EARTH_DARK }, at.x + c.facing * (40 - p * 44), FLOOR_Y + 3 + (i % 2) * 4, c.facing < 0));
    }
  },
  hic: (out, at, k, c) => {
    const x = Math.round(at.x + c.facing * 30), y = Math.round(at.y - 12 - k * 5);
    if (k > 0.92) return;
    const line = rgba('#2B2233');
    out(line, b => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -8; dx <= 8; dx++) if (Math.abs(dy) < 4 || Math.abs(dx) < 7) b.set(x + dx, y + dy, WHITE);
      b.set(x - c.facing * 7, y + 5, WHITE);
      centered(b, HIC, { w: line }, x + 0.5, y + 0.5);
    });
  },
  sweat: (out, at, k) => {
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
      const p = loop(k * 3 + i / 2);
      out(rgba('#3A6EA8'), b => {
        const x = at.x + side * (25 + p * 7), y = at.y - 9 - Math.sin(p * Math.PI) * 5 + p * 16;
        b.capsule(x, y - 2, x, y, 0.6, rgba('#A5D3F8'));
        b.ellipse(x, y + 1, 1.5, 1.6, rgba('#A5D3F8'));
      });
    }
  },
  zzz: (out, at, k, c) => {
    for (let i = 0; i < 3; i++) {
      const p = loop(k * 2 + i / 3);
      out(rgba('#4A5A86'), b => centered(b, p < 0.35 ? Z_SMALL : Z, { w: WHITE }, at.x + c.facing * (6 + p * 14) + Math.sin(p * 7) * 2, at.y - 12 - p * 30));
    }
  },
  thought: (out, at, k, c) => {
    const s = grow(k, 0.08), line = rgba('#5B5566'), x = at.x + c.facing * 24, y = at.y - 24;
    if (s <= 0.1) return;
    out(line, b => b.ellipse(at.x + c.facing * 15, y + 13, 1.6 * s, 1.5 * s, WHITE));
    out(line, b => b.ellipse(at.x + c.facing * 18, y + 9, 2.4 * s, 2.2 * s, WHITE));
    out(line, b => {
      b.ellipse(x, y, 12 * s, 7.5 * s, WHITE);
      b.inside = true;
      for (let i = 0; i < Math.floor(k * 12) % 4; i++) b.ellipse(x - 5 + i * 5, y, 1.3, 1.3, line);
    });
  },
};

const DRAW: Record<EffectId | PropId, DrawCue> = { ...DRAW_EFFECT, ...DRAW_PROP };
const layer = new PixelBuffer(GRID, GRID);
const page = new PixelBuffer(GRID, GRID);

/** Paints one effect or held object onto the shared page. */
function paint(kind: Cue['kind'], at: Anchors[keyof Anchors], progress: number, c: CueContext): void {
  page.clear();
  const stamp: Stamp = (line, fill) => {
    layer.clear();
    layer.inside = false;
    fill(layer);
    layer.inside = false;
    layer.outline(line);
    page.draw(layer);
  };
  DRAW[kind](stamp, at, progress, c);
  if (c.ink !== 'off') toInk(page, c.ink === 'inverted');
}

/** Draws one effect or held object at `progress` (0 to 1) through its time on screen. */
export function drawCue(buf: PixelBuffer, cue: Cue, progress: number, anchors: Anchors, c: CueContext): void {
  paint(cue.kind, anchors[cue.anchor], progress, c);
  buf.draw(page);
}

/** Draws the ball alone, in the middle of a `BALL.grid` picture. */
export function drawBall(buf: PixelBuffer, ink: Look['ink']): void {
  const middle = (BALL.grid - 1) / 2;
  paint('ball', { x: middle - BALL.dx, y: middle - BALL.dy }, 0, { seed: 1, facing: 1, ink, seconds: 0 });
  for (let y = 0; y < BALL.grid; y++) for (let x = 0; x < BALL.grid; x++) {
    const i = (y * GRID + x) * 4, d = page.data;
    if (d[i + 3]) buf.set(x, y, [d[i]!, d[i + 1]!, d[i + 2]!, 255]);
  }
}
