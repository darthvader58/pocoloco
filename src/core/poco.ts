import { INK as BLACK, inkLook, PAPER, toInk } from './ink.ts';
import { blend, brightness, eyeColorsOn, rgba, tailAngle, type Look } from './look.ts';
import { PixelBuffer, type Point, type RGBA } from './pixels.ts';
import type { Pose } from './pose.ts';

export const GRID = 96;
export const FLOOR = 84;
const MID = 48;
/** How many pixels a paw rises for a `stepL` or `stepR` of 1. */
export const STEP = 10;

export interface Circle extends Point { r: number }
export interface Anchors {
  head: Circle;
  nose: Circle;
  belly: Circle;
  paws: Point;
  mouth: Point;
  crown: Point;
  floor: Point;
}

interface Colors {
  body: RGBA; shade: RGBA; ears: RGBA; earShade: RGBA; belly: RGBA; line: RGBA; softLine: RGBA;
  collar: RGBA; socks: RGBA | null; pad: RGBA; mouth: RGBA; tongue: RGBA; tongueLine: RGBA | null; ink: boolean;
}

const INK = rgba('#2A1A1F');
const WHITE = rgba('#FFFFFF');
const NOSE = rgba('#33201F');
const TONGUE = rgba('#EF7F93');
const MOUTH = rgba('#7A2F3A');
const BLUSH = rgba('#F48A8A');
const PAD = rgba('#D98A8F');
const HOT = rgba('#FF5236');
const GOLD = rgba('#FFD24A');
const GOLD_LIGHT = rgba('#FFF3B0');
const GOLD_DARK = rgba('#B27714');

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function inkColors(look: Look): Colors {
  const ink = rgba(BLACK), paper = rgba(PAPER);
  const socks = look.marking === 'socks' ? ink : null;
  return {
    body: paper, shade: paper, belly: paper, ears: ink, earShade: ink, line: ink, softLine: ink, collar: ink,
    socks, pad: socks ? paper : ink, mouth: ink, tongue: paper, tongueLine: ink, ink: true,
  };
}

function colorsFor(look: Look, heat: number): Colors {
  if (look.ink !== 'off') return inkColors(look);
  const warm = (hex: string) => blend(rgba(hex), HOT, clamp01(heat) * 0.42);
  const dark = brightness(look.body) < 0.08;
  const body = warm(look.body), ears = warm(look.ears);
  const far = (hex: string) => Math.abs(brightness(hex) - brightness(look.body));
  return {
    body, ears,
    belly: warm(look.belly),
    shade: blend(body, INK, dark ? 0.35 : 0.13),
    earShade: blend(ears, INK, 0.2),
    line: dark ? blend(body, WHITE, 0.45) : blend(body, INK, 0.72),
    softLine: dark ? blend(body, WHITE, 0.25) : blend(body, INK, 0.38),
    collar: rgba(look.collar),
    socks: look.marking === 'socks' ? warm(far(look.ears) > far(look.belly) ? look.ears : look.belly) : null,
    pad: PAD, mouth: MOUTH, tongue: TONGUE, tongueLine: null, ink: false,
  };
}

const scratch = new PixelBuffer(GRID, GRID);
const stage = new PixelBuffer(GRID, GRID);

/** Paints one body part on its own layer so that it gets its own outline. */
function part(out: PixelBuffer, line: RGBA | null, paint: (b: PixelBuffer) => void): void {
  scratch.clear();
  scratch.inside = false;
  paint(scratch);
  scratch.inside = false;
  if (line) scratch.outline(line);
  out.draw(scratch);
}

function drawTail(out: PixelBuffer, c: Colors, look: Look, x: number, y: number, base: number, swing: number): void {
  const a = base + swing;
  const at = (d: number, bend: number): Point => ({ x: x + Math.cos(a + bend) * d, y: y - Math.sin(a + bend) * d });
  part(out, c.line, b => {
    if (look.tail.shape === 'stub') {
      const tip = at(9, 0);
      b.capsule(x, y, tip.x, tip.y, 3.2, c.body);
      b.ellipse(tip.x, tip.y, 3.4, 3.4, c.belly);
    } else if (look.tail.shape === 'long') {
      const middle = at(9, -0.25), tip = at(18, 0.2);
      b.capsule(x, y, middle.x, middle.y, 3, c.body);
      b.capsule(middle.x, middle.y, tip.x, tip.y, 2.8, c.body);
      b.ellipse(tip.x, tip.y, 3.2, 3.2, c.belly);
    } else {
      const center = at(10, 0);
      b.capsule(x, y, center.x, center.y, 3, c.body);
      b.ellipse(center.x, center.y, 6, 6, c.body);
      b.inside = true;
      for (let i = 0; i < 26; i++) {
        const turn = a + i * 0.26, r = 5 - i * 0.17;
        b.set(center.x + Math.cos(turn) * r, center.y - Math.sin(turn) * r, c.softLine);
      }
      b.ellipse(center.x, center.y, 1.6, 1.6, c.belly);
    }
  });
}

function drawCloud(out: PixelBuffer, size: number, t: number, line: RGBA): void {
  if (size <= 0.02) return;
  const drift = Math.sin(t * 1.6) * 0.6;
  part(out, line, b => {
    const puff = (dx: number, dy: number, rx: number, ry: number) =>
      b.ellipse(MID + dx * size + drift, FLOOR + 2 + dy, rx * size, ry * size, WHITE);
    puff(-19, 1, 8, 5); puff(-9, -1, 10, 6.5); puff(4, -1, 11, 7); puff(17, 1, 9, 5.5); puff(0, 3, 22, 4.5);
    b.inside = true;
    b.ellipse(MID + drift, FLOOR + 8, 26 * size, 3.6 * size, rgba('#CFDFF3'));
  });
}

function drawHalo(out: PixelBuffer, x: number, y: number, tilt: number): void {
  part(out, GOLD_DARK, b => {
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const px = Math.cos(a) * 11, py = Math.sin(a) * 3.4;
      const rx = x + px * Math.cos(tilt) - py * Math.sin(tilt), ry = y + px * Math.sin(tilt) + py * Math.cos(tilt);
      b.set(rx, ry, GOLD);
      b.set(rx, ry + 1, GOLD);
    }
    b.inside = true;
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * (1.1 + i * 0.025);
      b.set(x + Math.cos(a) * 11, y + Math.sin(a) * 3.4, GOLD_LIGHT);
    }
    b.inside = false;
  });
}

/** The point `dx` across and `dy` down from another one, on a head that leans by `tilt`. */
const leaning = (from: Point, dx: number, dy: number, tilt: number): Point =>
  ({ x: from.x + dx * Math.cos(tilt) - dy * Math.sin(tilt), y: from.y + dx * Math.sin(tilt) + dy * Math.cos(tilt) });

/** How much thin lines on the face slope. A slight tilt would only make them rough. */
const slopeOf = (tilt: number): number => Math.abs(tilt) < 0.15 ? 0 : Math.tan(tilt);

function drawEye(b: PixelBuffer, x: number, y: number, tilt: number, p: Pose, fur: string, narrow = 1): void {
  const { eye, rim } = eyeColorsOn(fur);
  const dark = rgba(eye), pale = rgba(rim);
  const line = rim === fur ? dark : pale;
  if (p.eyeOpen < 0.22) {
    const way = p.eyeOpen < -0.3 ? -1 : 1; // happy eyes arch up, sleepy eyes hang down
    const slope = slopeOf(tilt), middle = slope ? Math.round(y) : y;
    for (let i = -3; i <= 3; i++) {
      const drop = way * (2 - (i * i) / 4.5);
      b.set(x + i * narrow, middle + drop + i * slope, line);
      b.set(x + i * narrow, middle + drop + i * slope + 1, line);
    }
    return;
  }
  const rx = 3.3 * lerp(1, p.eyeSize, 0.7) * narrow, ry = 4 * p.eyeSize * Math.min(1, p.eyeOpen);
  const turn = ry < rx * 0.8 ? tilt : 0; // open eyes are nearly round, and turning them only makes them rough
  if (rim !== fur) b.ellipse(x, y, rx + 0.75, ry + 0.75, pale, turn);
  b.ellipse(x, y, rx, ry, dark, turn);
  const gx = x + p.lookX * 1.3, gy = y + p.lookY * 1.3;
  // The small glint stays inside the eye, however far Poco looks.
  const sx = gx + rx * 0.45 - x, sy = gy + ry * 0.4 - y, out = Math.max(1, Math.hypot(sx / rx, sy / ry) / 0.7);
  const small = { x: x + sx / out, y: y + sy / out };
  if (p.eyeOpen > 0.45) {
    const shine = Math.min(p.eyeSize > 1.2 ? 2 : 1.5, ry * 0.4); // smaller in a half-closed eye, or Poco looks sly
    b.ellipse(gx - rx * 0.35, gy - ry * 0.4, shine, shine, WHITE);
    b.set(small.x, small.y, WHITE);
    if (p.eyeSize > 1.2) {
      b.set(small.x - 1, small.y, WHITE);
      for (let i = -1; i <= 1; i++) b.set(x + i, y + ry - 1.5, rgba('#7FA9E0'));
    }
  }
}

interface HeadAt { x: number; y: number; quarter: boolean; size: number; back?: boolean }

/** Draws the head and returns where its parts ended up. */
function drawHead(out: PixelBuffer, p: Pose, c: Colors, look: Look, at: HeadAt): Pick<Anchors, 'head' | 'nose' | 'mouth' | 'crown'> {
  const tilt = p.headTilt * 0.42, s = at.size;
  const turn = at.quarter ? 1 : 0;
  const spot = (dx: number, dy: number): Point => leaning(at, dx * s, dy * s, tilt);

  const ear = (side: -1 | 1, lift: number) => {
    const root = spot(side * lerp(15.5, side < 0 ? 13.5 : 11.5, turn), -9.5);
    const down = Math.PI / 2 - side * (0.3 + Math.max(0, lift) * 1.5 + Math.min(0, lift) * 0.25) + tilt * 0.6;
    part(out, c.line, b => {
      for (let i = 0; i <= 12; i++) {
        const k = i / 12, r = (3.2 + Math.sin(k * 2.5) * 2.3) * s;
        const bend = down - side * (1 - k) * 0.7;
        b.ellipse(root.x + Math.cos(bend) * 15 * k * s, root.y + Math.sin(bend) * 15 * k * s, r, r * 1.05, c.ears);
      }
      b.inside = true;
      b.ellipse(root.x + Math.cos(down) * 17 * s, root.y + Math.sin(down) * 17 * s, 5 * s, 4 * s, c.earShade);
    });
  };

  const skull = spot(0, 0), cheeks = spot(turn * 1.5, 4.5), muzzle = spot(turn * 6.5, 8), nose = spot(turn * 7, 5);
  if (at.quarter) ear(1, p.earR);
  part(out, c.line, b => {
    b.ellipse(skull.x, skull.y, 18.5 * s, 15.5 * s, c.body, tilt);
    b.ellipse(cheeks.x, cheeks.y, 19.5 * s, 11.5 * s, c.body, tilt);
    b.inside = true;
    const chin = spot(0, 17);
    b.ellipse(chin.x, chin.y, 17 * s, 4.5 * s, c.shade, tilt);
    if (look.marking === 'patch') { const m = spot(8 + turn * 2, -1); b.ellipse(m.x, m.y, 8 * s, 8.5 * s, c.ears); }
    if (look.marking === 'spots') {
      for (const [dx, dy, r] of [[-7, -11, 4], [3, -13, 2.6], [12, -6, 3]] as const) { const m = spot(dx, dy); b.ellipse(m.x, m.y, r * s, r * 0.85 * s, c.ears); }
    }
    if (c.ink && p.heat > 0.05) { // no red to use, so heat fills the head from the top with dots
      const top = Math.round(skull.y - 16 * s), bottom = top + p.heat * 13 * s;
      for (let y = top; y < bottom; y++) for (let x = Math.round(skull.x - 20 * s); x < skull.x + 20 * s; x++) if ((x + y) % 2 === 0) b.set(x, y, c.line);
    }
    if (at.back) return;
    b.ellipse(muzzle.x, muzzle.y, 7.6 * s, 5.4 * s, c.belly, tilt);

    const glow = rgba('#F48A8A', Math.round(255 * clamp01(0.42 + p.blush * 0.5)));
    for (const side of [-1, 1] as const) {
      const m = spot(side * 12.5 + turn * 2.5, 6.8);
      if (at.quarter && side === 1) continue;
      if (!c.ink) b.ellipse(m.x, m.y, 3.2 * s, 1.9 * s, p.heat > 0.4 ? BLUSH : glow, tilt);
      else if (p.blush > 0.4) for (const dx of [-2, 0, 2]) b.capsule(m.x + dx + 0.6, m.y - 1, m.x + dx - 0.6, m.y + 1, 0.5, c.line);
    }

    const left = spot(-7.6 + turn * 5, 0), right = spot(7.6 + turn * 6.6, 0);
    drawEye(b, left.x, left.y, tilt, p, look.body);
    drawEye(b, right.x, right.y, tilt, p, look.marking === 'patch' ? look.ears : look.body, at.quarter ? 0.82 : 1);

    const lip = spot(turn * 6.8, 9), onLip = (dx: number, dy: number): Point => leaning(lip, dx, dy, tilt);
    const oval = (dy: number, rx: number, ry: number, color: RGBA) => { const m = onLip(0, dy); b.ellipse(m.x, m.y, rx, ry, color, tilt); };
    if (p.mouth > 0.12) {
      oval(p.mouth * 1.8, 3.6 * s, (1.2 + p.mouth * 3.2) * s, c.mouth);
      if (!c.ink || p.tongue <= 0.05) oval(p.mouth * 3.6, (c.ink ? 1.8 : 2.5) * s, (c.ink ? 0.4 : 0.8) * s + p.mouth * 1.6 * s, c.tongue);
    } else {
      // Its corners move by whole pixels. Turning such a small smile would tear it apart.
      const slope = slopeOf(tilt), corner = Math.sign(slope) * Math.max(1, Math.round(Math.abs(slope * 2)));
      for (const [dx, dy] of [[0, 0], [-1, 1], [-2, 1], [-3, 0], [1, 1], [2, 1], [3, 0]] as const) b.set(lip.x + dx, lip.y + dy + (Math.abs(dx) > 1 ? Math.sign(dx) * corner : 0), NOSE);
    }
    if (p.tongue > 0.05) {
      const lick = (from: number, r: number, color: RGBA) => { const a = onLip(1, from), e = onLip(1, 1 + p.tongue * 5); b.capsule(a.x, a.y, e.x, e.y, r, color); };
      if (c.tongueLine) lick(1, 2.9 * s, c.tongueLine);
      lick(c.ink ? 2.5 : 1, 1.9 * s, c.tongue);
    }
    b.ellipse(nose.x, nose.y, 2.9 * s, 2 * s, NOSE, tilt);
    const gleam = leaning(nose, -1, -1, tilt);
    b.set(gleam.x, gleam.y, rgba('#A98C88'));
  });
  if (!at.quarter) ear(1, p.earR);
  ear(-1, p.earL);

  const crown = spot(0, -16);
  if (look.halo) {
    const h = spot(2.5 + p.haloX, -23.5 + p.haloY);
    drawHalo(out, h.x, h.y, tilt + 0.2 + p.haloTilt * 0.6);
  }
  return {
    head: { x: skull.x, y: skull.y, r: 18 * s },
    nose: { x: nose.x, y: nose.y, r: 4.5 * s },
    mouth: spot(turn * 6.8, 10.5),
    crown,
  };
}

function leg(out: PixelBuffer, c: Colors, x0: number, y0: number, x1: number, y1: number, r: number, far = false): void {
  const fur = far ? c.shade : c.body;
  part(out, c.line, b => {
    b.capsule(x0, y0, x1, y1, r, fur);
    b.ellipse(x1 + 0.6, y1 + 0.6, r + 1, r - 0.4, c.socks ?? fur);
    if (c.socks) b.capsule(lerp(x0, x1, 0.65), lerp(y0, y1, 0.65), x1, y1, r, c.socks);
  });
  if (!far) out.ellipse(x0, y0 - 0.5, r + 1, r + 1, c.body); // hide the line where the leg meets the body
}

function bodySpots(b: PixelBuffer, look: Look, c: Colors, x: number, y: number): void {
  if (look.marking !== 'spots') return;
  b.ellipse(x - 8, y - 2, 3.6, 3.2, c.ears);
  b.ellipse(x + 9, y + 3, 2.8, 3, c.ears);
}

function front(out: PixelBuffer, p: Pose, c: Colors, look: Look, t: number, back = false): Anchors {
  const floor = FLOOR + p.bodyY, wide = 1 + p.squash * 0.22, tall = 1 - p.squash * 0.22;
  const sit = clamp01(p.sit), lie = clamp01(p.lie);
  const sway = p.lean * 6;
  const bodyY = floor - lerp(lerp(18, 12.5, sit), 8, lie) * tall;
  const rx = lerp(lerp(12, 13.5, sit), 17, lie) * wide, ry = lerp(lerp(10.5, 12, sit), 7.5, lie) * tall;
  const headX = MID + sway + p.headX, headY = floor - lerp(lerp(40, 35, sit), 19, lie) * tall + p.headY;

  if (!back) drawTail(out, c, look, MID + rx - 3, bodyY + 3, 0.75, tailAngle(t, look.tail, p.wag));
  for (const side of [-1, 1] as const) {
    const v = side < 0 ? p.hindL : p.hindR;
    const footX = MID + side * lerp(9, 12, sit), footY = floor - 2 - Math.max(0, v) * 9;
    if (sit > 0.5) part(out, c.line, b => b.capsule(footX - 2.6 * wide, footY, footX + 2.6 * wide, footY, 3, c.socks ?? c.body));
    else leg(out, c, MID + side * 7, bodyY + 4, footX, footY, 3.4, true);
  }
  part(out, c.line, b => {
    b.ellipse(MID + sway * 0.3, bodyY, rx, ry, c.body);
    b.inside = true;
    b.ellipse(MID + sway * 0.3, bodyY + ry, rx, ry * 0.45, c.shade);
    bodySpots(b, look, c, MID, bodyY);
    if (!back) b.ellipse(MID + sway * 0.3, bodyY + 1, rx * 0.58, ry * 0.78, c.belly);
  });
  const paw = (side: -1 | 1) => {
    const v = side < 0 ? p.pawL : p.pawR, up = Math.max(0, v);
    const shoulderY = bodyY + ry * 0.05;
    leg(out, c, MID + side * 6 + sway * 0.4, shoulderY,
      MID + side * (5.5 + up * 13 + lie * 5) + Math.min(0, v) * side * -3, floor - 2.5 - up * 22, 3.1);
    if (up > 0.4) {
      const x = MID + side * (5.5 + up * 13), y = floor - 3.5 - up * 22;
      part(out, c.line, b => {
        b.ellipse(x, y, 4.8, 4.6, c.socks ?? c.body);
        b.ellipse(x, y + 1.2, 1.9, 1.5, c.pad);
        for (const dx of [-2.4, 0, 2.4]) b.ellipse(x + dx, y - 2 + Math.abs(dx) * 0.3, 0.8, 0.8, c.pad);
      });
    }
  };
  if (!back && p.pawL <= 0.4) paw(-1);
  if (!back && p.pawR <= 0.4) paw(1);
  const collarY = headY + 17.5;
  if (lie < 0.6) part(out, c.line, b => {
    b.capsule(MID + sway * 0.7 - 7.5, collarY, MID + sway * 0.7 + 7.5, collarY, 1.5, c.collar);
    if (!back) b.ellipse(MID + sway * 0.7, collarY + 3.4, 2.2, 2.2, GOLD);
  });
  const face = drawHead(out, p, c, look, { x: headX, y: headY, quarter: false, size: 1, back });
  if (back) drawTail(out, c, look, MID, bodyY + 3, Math.PI / 2, tailAngle(t, look.tail, p.wag));
  else {
    if (p.pawL > 0.4) paw(-1);
    if (p.pawR > 0.4) paw(1);
  }
  return { ...face, belly: { x: MID, y: bodyY + 1, r: 10 }, paws: { x: MID, y: floor - 3 }, floor: { x: MID, y: FLOOR } };
}

function side(out: PixelBuffer, p: Pose, c: Colors, look: Look, t: number): Anchors {
  const floor = FLOOR + p.bodyY, sit = clamp01(p.sit), lie = clamp01(p.lie), tall = 1 - p.squash * 0.22;
  const hip: Point = { x: lerp(lerp(33, 37, sit), 31, lie), y: floor - lerp(lerp(16.5, 10, sit), 8, lie) * tall };
  const chest: Point = {
    x: lerp(lerp(50, 49, sit), 51, lie) + p.squash * 1.5,
    y: Math.min(floor - 7, floor - lerp(lerp(17.5, 19, sit), 8, lie) * tall + p.lean * 9),
  };
  const headX = chest.x + 9 + p.headX, headY = Math.min(floor - 13, chest.y - lerp(17, 12, lie) + p.lean * 2 + p.headY);

  drawTail(out, c, look, hip.x - 7, hip.y - 3, Math.PI * 0.72, -tailAngle(t, look.tail, p.wag));
  const hind = (v: number, dx: number, far: boolean) => {
    if (lie > 0.5) leg(out, c, hip.x - 2, hip.y + 3, hip.x - 13 + dx + v * 3, floor - 2.5 - Math.max(0, v) * 4, 3, far);
    else if (sit > 0.5) { if (!far) part(out, c.line, b => { b.ellipse(hip.x + 2, hip.y + 2, 7, 6.5, c.body); b.ellipse(hip.x + 8 + v * 3, floor - 2 - Math.max(0, v) * 14, 5.5, 2.8, c.socks ?? c.body); }); }
    else leg(out, c, hip.x + dx, hip.y + 4, hip.x + dx - 1 + v * 9, floor - 2.5 - Math.max(0, v) * 5, 3.2, far);
  };
  const fore = (v: number, step: number, dx: number, far: boolean) => {
    const reach = lie * 12 + Math.max(0, p.lean) * 9;
    if (far && p.apart > 0.5) { // reaches out, then straight down onto what it stands on
      const x = chest.x + dx + 1, y = floor - 2.5 - step * STEP;
      part(out, c.line, b => {
        b.capsule(chest.x + 5, chest.y + 5, x, y - 5, 3.2, c.shade);
        b.capsule(x, y - 5, x, y, 3.2, c.shade);
        b.ellipse(x + 0.6, y + 0.6, 4.2, 2.8, c.socks ?? c.shade);
      });
      return;
    }
    leg(out, c, chest.x + Math.min(dx, 5), chest.y + 4, chest.x + dx + 1 + reach + v * 9, floor - 2.5 - Math.max(0, v) * 9 - step * STEP, 3, far);
  };
  hind(p.hindR, 4, true);
  fore(p.pawR, p.stepR, 4 + p.apart * 17, true);
  if (sit <= 0.5) hind(p.hindL, -1, false);
  part(out, c.line, b => {
    b.capsule(hip.x, hip.y, chest.x, chest.y, 9 * tall, c.body);
    b.ellipse(hip.x, hip.y, 9.5, 9 * tall, c.body);
    b.inside = true;
    b.capsule(hip.x, hip.y + 9, chest.x, chest.y + 9, 3.5, c.belly);
    bodySpots(b, look, c, (hip.x + chest.x) / 2, (hip.y + chest.y) / 2 - 3);
  });
  // A leg lifted high, to scratch or to thump, comes out in front of the head.
  const lifted = sit > 0.5 && p.hindL > 0.5;
  if (sit > 0.5 && !lifted) hind(p.hindL, -1, false);
  fore(p.pawL, p.stepL, -1, false);
  part(out, c.line, b => {
    b.capsule(chest.x - 1, chest.y - 5.5, chest.x + 8.5, chest.y - 0.5, 1.6, c.collar);
    b.ellipse(chest.x + 8.5, chest.y + 3, 2.2, 2.2, GOLD);
  });
  const face = drawHead(out, p, c, look, { x: headX, y: headY, quarter: true, size: 0.88 });
  if (lifted) {
    part(out, c.line, b => b.ellipse(hip.x + 2, hip.y + 2, 7, 6.5, c.body));
    const x = hip.x + 9.5 - (p.hindL - 0.5) * 9, y = floor - 2 - p.hindL * 14 - (p.hindL - 0.5) * 24;
    part(out, c.line, b => { // in its darker shade, because it is fur on fur
      b.capsule(hip.x + 4, hip.y, x, y, 3.2, c.shade);
      b.ellipse(x + 1, y, 4.6, 3.6, c.socks ?? c.shade);
    });
  }
  return {
    ...face, belly: { x: (hip.x + chest.x) / 2, y: (hip.y + chest.y) / 2 + 4, r: 9 },
    paws: { x: chest.x + 4 + lie * 12, y: floor - 3 }, floor: { x: MID, y: FLOOR },
  };
}

function curl(out: PixelBuffer, p: Pose, c: Colors, look: Look, t: number): Anchors {
  const floor = FLOOR + p.bodyY, tall = 1 - p.squash * 0.2;
  const y = floor - 11 * tall;
  part(out, c.line, b => {
    b.ellipse(45, y, 21, 11.5 * tall, c.body);
    b.inside = true;
    b.ellipse(45, y + 10, 21, 5, c.shade);
    bodySpots(b, look, c, 42, y - 3);
  });
  const face = drawHead(out, p, c, look, { x: 59 + p.headX, y: floor - 12.5 + p.headY, quarter: false, size: 0.78 });
  const flick = Math.sin(t * 1.3) * 0.6 * look.tail.width * Math.min(1, p.wag);
  part(out, c.line, b => {
    b.capsule(29, floor - 5, 38, floor - 3.2, 3.2, c.body);
    b.capsule(38, floor - 3.2, 45 + flick, floor - 3.6, 3, c.body);
    b.ellipse(46 + flick, floor - 3.8, 3.2, 3, c.belly);
  });
  return { ...face, belly: { x: 42, y, r: 10 }, paws: { x: 48, y: floor - 3 }, floor: { x: MID, y: FLOOR } };
}

function belly(out: PixelBuffer, p: Pose, c: Colors, look: Look, t: number): Anchors {
  const floor = FLOOR + p.bodyY, y = floor - 10, wide = 1 + p.squash * 0.15;
  drawTail(out, c, look, 28, floor - 8, Math.PI * 0.82, tailAngle(t, look.tail, p.wag) * 0.7);
  const paw = (x: number, v: number, reach: number, far: boolean) =>
    leg(out, c, x, y - 4, x + v * 6, y - reach - v * 2, 3, far);
  paw(34, p.hindR, 13, true);
  paw(47, p.pawR, 15, true);
  part(out, c.line, b => {
    b.ellipse(40, y, 16 * wide, 10, c.body);
    b.inside = true;
    b.ellipse(40, y - 3.5, 12.5 * wide, 6.5, c.belly);
    bodySpots(b, look, c, 38, y + 5);
  });
  paw(30, p.hindL, 11, false);
  paw(43, p.pawL, 13, false);
  const face = drawHead(out, { ...p, headTilt: p.headTilt + 0.55 }, c, look, { x: 59 + p.headX, y: floor - 14 + p.headY, quarter: false, size: 0.76 });
  return { ...face, belly: { x: 40, y: y - 2, r: 12 }, paws: { x: 48, y: y - 14 }, floor: { x: MID, y: FLOOR } };
}

const VIEWS = {
  front, side, curl, belly,
  back: (out: PixelBuffer, p: Pose, c: Colors, look: Look, t: number): Anchors => front(out, p, c, look, t, true),
};

/** Draws Poco and reports where the clickable and decoratable parts are. */
export function drawPoco(buf: PixelBuffer, pose: Pose, look: Look, t: number): Anchors {
  stage.clear();
  const coat = look.ink === 'off' ? look : inkLook(look);
  drawCloud(stage, clamp01(pose.cloud), t, look.ink === 'off' ? rgba('#8FA6C6') : rgba(BLACK));
  const anchors = VIEWS[pose.view](stage, pose, colorsFor(coat, pose.heat), coat, t);
  if (look.ink !== 'off') toInk(stage, look.ink === 'inverted');
  const mirror = pose.facing === -1;
  buf.draw(stage, mirror);
  if (mirror) for (const a of Object.values(anchors) as Point[]) a.x = GRID - 1 - a.x;
  return anchors;
}
