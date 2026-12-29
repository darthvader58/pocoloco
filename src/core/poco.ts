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
    if (Math.abs(tilt) > 0.75) { // a head on its side: turn the whole line
      for (let i = -3; i <= 3; i += 0.5) for (const thick of [0, 1]) { const at = leaning({ x, y }, i * narrow, way * (2 - (i * i) / 4.5) + thick, tilt); b.set(at.x, at.y, line); }
      return;
    }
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

// A round Poco, seen from any side. The spine is a curve on the floor; everything else hangs on it.

interface Spot3 { x: number; y: number; d: number } // x to the right, y up, d towards you
const mod = (v: number, m: number): number => ((v % m) + m) % m;
const smooth = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };

/** The head from any side. `ways` turns a place on the head (sideways, up, forwards) into one on the screen (right, up, towards you). */
function drawBall(out: PixelBuffer, p: Pose, c: Colors, look: Look, spotAt: { x: number; y: number; size: number; ways: (side: number, up: number, ahead: number) => Spot3 }): Pick<Anchors, 'head' | 'nose' | 'mouth' | 'crown'> {
  const { ways, size: s } = spotAt, RAD = Math.PI / 180, ground = FLOOR + 1;
  const L = ways(1, 0, 0), U = ways(0, 1, 0), F = ways(0, 0, 1), facing = F.d, aside = Math.hypot(F.x, F.y), wide = Math.abs(facing);
  const tilt = Math.atan2(U.x - L.y, L.x + U.y); // the turn on the screen that comes closest
  /** The outline of an egg with these half sizes, as it looks from here. */
  const egg = (side: number, up: number, ahead: number): { rx: number; ry: number; turn: number; high: number } => {
    let xx = 0, xy = 0, yy = 0;
    for (const [r, v] of [[side, L], [up, U], [ahead, F]] as const) { xx += (r * v.x) ** 2; xy -= r * r * v.x * v.y; yy += (r * v.y) ** 2; }
    const m = (xx + yy) / 2, k = Math.hypot((xx - yy) / 2, xy);
    return { rx: Math.sqrt(m + k) * s, ry: Math.sqrt(Math.max(1, m - k)) * s, turn: k < 0.01 ? 0 : Math.atan2(2 * xy, xx - yy) / 2, high: Math.sqrt(yy) * s };
  };
  /** A place on the head: `lon` degrees to its side, `dy` pixels below the middle. */
  const from = (lon: number, dy: number, r: number): Spot3 => ways(Math.sin(lon * RAD) * r, -dy, Math.cos(lon * RAD) * r);
  const skull = egg(18.5, 15.5, 18.5), reach = 18.3 + aside * 2.2, far = 19.4 + aside * 4.5, nose3 = from(0, 5, far), lip3 = from(0, 8, reach);
  const at = { x: spotAt.x, y: Math.min(spotAt.y, ground - Math.max(skull.high, (2.2 - nose3.y) * s, (4.6 - lip3.y) * s)) };
  const put = (q: Spot3): Point => ({ x: at.x + q.x * s, y: at.y - q.y * s });
  const on = (lon: number, dy: number, r = 18.3) => { const q = from(lon, dy, r); return { ...put(q), near: q.d / r }; };
  const blob = (b: PixelBuffer, q: Point, side: number, up: number, ahead: number, color: RGBA) => { const e = egg(side, up, ahead); b.ellipse(q.x, q.y, e.rx, e.ry, color, e.turn); };

  const ear = (side: -1 | 1, lift: number) => {
    const q = from(side * 72, -9.5, 16.2), flat = ways(Math.sin(side * 72 * RAD), 0, Math.cos(side * 72 * RAD));
    const o = Math.max(-1, Math.min(1, (Math.cos(tilt) * flat.x - Math.sin(tilt) * flat.y) * 1.08)), hidden = facing > 0 ? clamp01((-flat.d + 0.05) * 3) : 0;
    const root = put({ x: q.x * (1 - hidden * 0.25), y: q.y, d: q.d });
    const hang = Math.PI / 2 - o * (0.3 + Math.max(0, lift) * 1.5 + Math.min(0, lift) * 0.25) + tilt * 0.35 * Math.cos(tilt / 2); // ears always hang down, whichever way up the head is
    const back = q.y > 8 ? clamp01((Math.abs(Math.sin(tilt)) - 0.42) * 6) * clamp01(facing * 2) : 0; // with the head on its side, the upper ear falls back and leaves the eyes free
    const down = lerp(hang, Math.PI / 2 - Math.sin(tilt) * 1.15, back);
    part(out, c.line, b => {
      const y = (v: number, r: number) => Math.min(v, ground - r);
      for (let i = 0; i <= 12; i++) {
        const k = i / 12, r = (3.2 + Math.sin(k * 2.5) * 2.3) * s, curl = down - o * (1 - k) * 0.7;
        b.ellipse(root.x + Math.cos(curl) * 15 * k * s, y(root.y + Math.sin(curl) * 15 * k * s, r), r, r * 1.05, c.ears);
      }
      b.inside = true;
      b.ellipse(root.x + Math.cos(down) * 17 * s, y(root.y + Math.sin(down) * 17 * s, 4 * s), 5 * s, 4 * s, c.earShade);
    });
  };
  const inFront = (side: -1 | 1): boolean => from(side * 72, -9.5, 16.2).d / 16.2 > -0.05 - 0.45 * Math.max(0, -facing);
  for (const side of [1, -1] as const) if (!inFront(side)) ear(side, side < 0 ? p.earL : p.earR);

  const muzzle = put(lip3), nose = put(nose3), lip = put(from(0, 9, reach)), muzzleShows = facing > 0.1;
  const snout = (b: PixelBuffer) => blob(b, muzzle, 7.6, 5.4, 6.4, c.belly);
  const tip = (b: PixelBuffer) => { blob(b, nose, 2.9, 2, 2.2, NOSE); const g = leaning(nose, -1, -1, tilt); b.set(g.x, g.y, rgba('#A98C88')); };
  part(out, c.line, b => {
    if (!muzzleShows && facing > -0.75) { snout(b); tip(b); } // behind the cheek
    b.ellipse(at.x, at.y, skull.rx, skull.ry, c.body, skull.turn);
    blob(b, put(ways(0, -4.5, 4)), 19.2, 11.5, 19.2, c.body);
    if (muzzleShows) snout(b);
    b.inside = true;
    const chin = ways(0, -17, 0);
    if (chin.d > -5) blob(b, put(chin), 17, 4.5, 17, c.shade);
    if (look.marking === 'patch') { const m = on(26, -1, 18); if (m.near > 0) b.ellipse(m.x, m.y, 8 * s * Math.max(0.4, m.near), 8.5 * s, c.ears); }
    if (look.marking === 'spots') for (const [lon, dy, r] of [[-22, -11, 4], [10, -13, 2.6], [41, -6, 3], [160, -4, 4.5], [205, -9, 3]] as const) { const m = on(lon, dy); if (m.near > 0) b.ellipse(m.x, m.y, r * s * Math.max(0.4, m.near), r * 0.85 * s, c.ears); }
    if (muzzleShows) snout(b);
    const glow = rgba('#F48A8A', Math.round(255 * clamp01(0.42 + p.blush * 0.5)));
    for (const side of [-1, 1] as const) {
      const m = on(side * 43, 6.8);
      if (m.near < 0.25) continue;
      if (!c.ink) b.ellipse(m.x, m.y, 3.2 * s * Math.min(1, m.near * 1.3), 1.9 * s, glow, tilt);
      else if (p.blush > 0.4) for (const dx of [-2, 0, 2]) b.capsule(m.x + dx + 0.6, m.y - 1, m.x + dx - 0.6, m.y + 1, 0.5, c.line);
    }
    for (const side of [-1, 1] as const) {
      const m = on(side * 24.5, 0);
      if (m.near < 0.2) continue;
      drawEye(b, m.x, m.y, tilt, p, look.marking === 'patch' && side === 1 ? look.ears : look.body, Math.min(1, 0.45 + m.near * 0.62));
    }
    if (!muzzleShows) return;
    const onLip = (dx: number, dy: number): Point => leaning(lip, dx, dy, tilt);
    const oval = (dy: number, rx: number, ry: number, color: RGBA) => { const m = onLip(0, dy); b.ellipse(m.x, m.y, rx * lerp(0.7, 1, wide), ry, color, tilt); };
    if (p.mouth > 0.12) {
      oval(p.mouth * 1.8, 3.6 * s, (1.2 + p.mouth * 3.2) * s, c.mouth);
      if (!c.ink || p.tongue <= 0.05) oval(p.mouth * 3.6, (c.ink ? 1.8 : 2.5) * s, (c.ink ? 0.4 : 0.8) * s + p.mouth * 1.6 * s, c.tongue);
    } else if (p.nod < 0.35) for (const [dx, dy] of [[0, 0], [-1, 1], [-2, 1], [-3, 0], [1, 1], [2, 1], [3, 0]] as const) { const m = onLip(dx, dy); b.set(m.x, m.y, NOSE); }
    if (p.tongue > 0.05) {
      // The tongue follows the ground, not the head, so upside down it flops towards the nose.
      const a = onLip(1, 1), drop = Math.cos(tilt) < -0.2 ? { x: a.x + Math.sign(Math.sin(tilt) || 1) * p.tongue * 3, y: a.y + p.tongue * 4 } : onLip(1, 1 + p.tongue * 5);
      if (c.tongueLine) b.capsule(a.x, a.y, drop.x, drop.y, 2.9 * s, c.tongueLine);
      b.capsule(a.x, a.y, drop.x, drop.y, 1.9 * s, c.tongue);
    }
    tip(b);
  });
  for (const side of [1, -1] as const) if (inFront(side)) ear(side, side < 0 ? p.earL : p.earR);
  if (look.halo) { // floats above the head, whichever way up that is
    const lean = p.headTilt * 0.42 + Math.sin(tilt - p.headTilt * 0.42) * 0.3;
    const h = leaning(at, (2.5 * Math.sign(facing || 1) + p.haloX + p.nod * F.x * 5) * s, (-23.5 + p.haloY) * s, lean);
    drawHalo(out, h.x, h.y, lean + 0.2 + p.haloTilt * 0.6);
  }
  return { head: { x: at.x, y: at.y, r: 18 * s }, nose: { x: nose.x, y: nose.y, r: 4.5 * s }, mouth: lip, crown: put(ways(0, 16, 0)) };
}

function round(out: PixelBuffer, p: Pose, c: Colors, look: Look, t: number): Anchors {
  const PITCH = 0.24 + p.above * 0.34; // you look down on Poco a little, so what is nearer stands lower
  const TAU = Math.PI * 2, th = p.turn * TAU, lie = clamp01(p.lie), sit = clamp01(p.sit), tall = 1 - p.squash * 0.22, HALF = 8.7;
  const headingAt = (s: number): number => th + p.bend * 0.95 * s;
  const fwd = (a: number): Spot3 => ({ x: Math.cos(a), y: 0, d: Math.sin(a) }), left = (a: number): Spot3 => ({ x: -Math.sin(a), y: 0, d: Math.cos(a) });
  const add = (a: Spot3, b: Spot3, k: number): Spot3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, d: a.d + b.d * k });
  const rollAt = (s: number): number => (p.roll + p.twist * s * 0.5) * TAU;
  // Along the spine: from the hips (-1) to the shoulders (1).
  const N = 8, spine: Spot3[] = [];
  const inward = left(th), ahead = fwd(th), middle: Spot3 = { x: -inward.x * p.bend * 5.5 - ahead.x * 5, y: 0, d: -inward.d * p.bend * 5.5 - ahead.d * 1.5 };
  const place = (s: number): Spot3 => {
    let q = middle; const steps = 6;
    for (let i = 0; i < steps; i++) q = add(q, fwd(headingAt((s * (i + 0.5)) / steps)), (s / steps) * HALF);
    const over = (1 - Math.cos(rollAt(s))) / 2, stand = lerp(lerp(17, s < 0 ? lerp(17, 10, -s) : lerp(17, 19, s), sit), 8.5, Math.max(lie, over));
    const banana = over * lie * p.fold * s * s * 3.5; // on the back, both ends curl up
    return { ...q, y: stand * tall + (s > 0 ? -p.lean * 9 * s : 0) + banana - p.bodyY };
  };
  for (let i = 0; i <= N; i++) spine.push(place((i / N) * 2 - 1));
  const front3 = Math.max(0, Math.sin(headingAt(1)));
  const cx = MID + p.shiftX, S = (q: Spot3): Point => ({ x: cx + q.x, y: FLOOR - q.y + (q.d - 5.8 - p.above * 5) * PITCH });
  /** The directions "up" and "left" of the body at a place along the spine, rolled. */
  const upAt = (s: number): Spot3 => { const r = rollAt(s), l = left(headingAt(s)); return { x: -l.x * Math.sin(r), y: Math.cos(r), d: -l.d * Math.sin(r) }; };
  const leftAt = (s: number): Spot3 => { const r = rollAt(s), l = left(headingAt(s)); return { x: l.x * Math.cos(r), y: Math.sin(r), d: l.d * Math.cos(r) }; };

  const items: { d: number; draw: () => void }[] = [];
  const R = 9 + Math.abs(Math.sin(th)) * 1.8;

  items.push({ d: spine[N / 2]!.d, draw: () => part(out, c.line, b => {
    spine.forEach((q, i) => { const m = S(q), k = i / N; b.ellipse(m.x, m.y, R + (k < 0.3 ? 0.5 : 0), R * tall, c.body); });
    b.inside = true;
    spine.forEach((q, i) => {
      const s = (i / N) * 2 - 1, u = upAt(s), seen = clamp01(-u.d), away = clamp01(u.d), r = lerp(lerp(3.5, 6.2, seen), 5.6, clamp01(-u.y)) * (1 - away);
      if (r < 0.6) return;
      const m = S(add(q, u, -R * lerp(1, 0.35, Math.max(seen, clamp01(-u.y) * 0.75))));
      b.ellipse(m.x, m.y, r, r, c.belly);
    });
    if (look.marking === 'spots') for (const [s, z] of [[-0.6, 1], [0.35, 0.8], [-0.1, -0.9]] as const) { const l = leftAt(s), u = upAt(s), side = add({ x: 0, y: 0, d: 0 }, l, z), n = { x: side.x, y: side.y + u.y * 0.4, d: side.d + u.d * 0.4 }; if (n.d > 0) { const m = S(add(place(s), n, R * 0.8)); b.ellipse(m.x, m.y, 3.4 * Math.max(0.4, n.d), 3, c.ears); } }
    const chest = Math.sin(headingAt(1)) * Math.max(0, Math.cos(rollAt(1)));
    if (chest > 0.25) { const m = S(spine[N]!); b.ellipse(m.x, m.y + 1.5, R * 0.62 * chest, R * 0.78, c.belly); }
  }) });

  const limb = (s: number, side: -1 | 1, v: number, front: boolean) => {
    const h = fwd(headingAt(s)), l = left(headingAt(s)), over = smooth((1 - Math.cos(rollAt(s))) * 0.9), at = place(s);
    const joint = add(add(at, leftAt(s), side * 5), upAt(s), -3);
    const swing = v * 9, lift = Math.max(0, Math.min(v, 1.7 - v)) * (front ? 9 : 5); // a paw that reaches far lands low
    const reach = lie * (front ? 10 : -8) * (1 - over);
    const haunch = front ? 0 : sit; // sitting, the hind feet stand beside the front ones
    const ground = { ...add(add(at, l, side * (5.8 + haunch * 6)), h, swing + reach + haunch * 9), y: 2.5 + lift - p.bodyY };
    const u = upAt(s), l2 = leftAt(s), towards = Math.abs(Math.sin(th)), long = (front ? 13 : 12.5) + towards * 7;
    let air = add(add(add(joint, u, -long - v * 2), h, v * 10 + (front ? -2 : -3)), l2, side * towards * 9);
    air = { ...air, y: Math.max(2.5, air.y) };
    const foot: Spot3 = { x: lerp(ground.x, air.x, over), y: lerp(ground.y, air.y, over), d: lerp(ground.d, air.d, over) };
    const shear = -0.42 * (foot.d - at.d) * Math.cos(headingAt(s)) * (1 - over);
    const a = S(joint), e = S(foot); a.x += shear * 0.6; e.x += shear + (over > 0 ? over * -side * 2.6 * Math.cos(headingAt(s)) : 0); e.y = Math.min(e.y, FLOOR - 2);
    const depth = (joint.d + foot.d) / 2, behind = clamp01((at.d - depth) / 5), fur = c.ink ? c.body : blend(c.body, c.shade, behind);
    const fold = front ? p.fold * over : 0, beans = over * clamp01(upAt(s).d * -1.4 + clamp01(-upAt(s).y) * 0.35);
    items.push({ d: depth, draw: () => {
      const tall2 = lerp(2.7, 3.9, over), tipX = e.x + h.x * fold * 5, tipY = Math.min(e.y + fold * 3, FLOOR + 1.3 - tall2);
      part(out, c.line, b => {
        b.capsule(a.x, a.y, e.x, e.y, 3.1, fur);
        if (fold > 0.05) b.capsule(e.x, e.y, tipX, tipY, 3.1, c.socks ?? fur);
        b.ellipse(tipX + 0.6 * Math.cos(headingAt(s)), tipY + 0.6 * (1 - over), 4.1, tall2, c.socks ?? fur);
        if (c.socks) b.capsule(lerp(a.x, e.x, 0.65), lerp(a.y, e.y, 0.65), e.x, e.y, 3.1, c.socks);
        if (beans > 0.45) { b.inside = true; b.ellipse(tipX, tipY + 1, 1.7, 1.3, c.pad); for (const dx of [-2.2, 0, 2.2]) b.ellipse(tipX + dx, tipY - 1.6 + Math.abs(dx) * 0.3, 0.7, 0.7, c.pad); }
      });
      if (depth >= at.d - 0.5) out.ellipse(a.x, a.y - 0.6, 4.7, 4.4, c.body);
    } });
  };
  limb(0.95, 1, p.pawL, true); limb(0.95, -1, p.pawR, true); limb(-0.85, 1, p.hindL, false); limb(-0.85, -1, p.hindR, false);

  // The tail goes on with the curve of the spine.
  const back = fwd(headingAt(-1) - p.bend * 1.25), u0 = upAt(-1), root3 = add(add(place(-1), back, -7), u0, 3), root = S(root3), peek = sit * smooth((Math.sin(th) - 0.7) / 0.3) * (1 - lie); root.x += peek * 10.5; root.y = lerp(root.y, FLOOR - 9.5 + p.bodyY, peek);
  const pull = add({ x: -back.x * 0.66, y: 0, d: -back.d * 0.66 }, u0, 0.75 - Math.min(0.2, Math.abs(p.bend) * 0.3)), base = Math.atan2(Math.max(-0.1, pull.y) - pull.d * PITCH, pull.x);
  items.push({ d: root3.d + back.d * (Math.abs(p.bend) > 0.95 ? 14 : -2), draw: () => drawTail(out, c, look, root.x, Math.min(root.y, FLOOR - 4), lerp(base, 0.75, peek), tailAngle(t, look.tail, p.wag) * (Math.cos(headingAt(-1)) >= 0 ? -1 : 1)) });

  // The neck and the head.
  const over1 = (1 - Math.cos(rollAt(1))) / 2, ha = headingAt(1.75), h1 = fwd(ha), chest = place(1);
  const high = lerp(lerp(17, lerp(25.4, 18.4, sit), front3), 12, lie) + (Math.sin(ha) < 0 ? -Math.sin(ha) * 3 : 0);
  const size = lerp(0.88, 1, front3) - Math.max(0, -Math.sin(ha)) * 0.02;
  const around = add(add(chest, h1, lerp(9, 7, front3) + p.headX), upAt(1), lerp(high, 9, over1)), head3: Spot3 = { ...around, y: Math.max(12.5, around.y - p.headY) };
  const hs = S(head3), true1 = mod(Math.PI / 2 - ha - p.headTurn * TAU + Math.PI, TAU) - Math.PI;
  // The face keeps towards you for as long as it can, and then whips around.
  const eased = Math.sign(true1) * Math.PI * (Math.abs(true1) / Math.PI) ** 2.75;
  const away = lerp(eased, true1, clamp01(p.ahead)), tilt = p.headTilt * 0.42 + p.headRoll * TAU, over = p.headOver * TAU, nod = p.nod * Math.PI / 2;
  /** First the nod, then the turn, then the roll around the neck, and last the tilt on the screen. */
  const ways = (side: number, up: number, front: number): Spot3 => {
    const f = front * Math.cos(nod) + up * Math.sin(nod), v = up * Math.cos(nod) - front * Math.sin(nod);
    const x = Math.sin(away) * f + Math.cos(away) * side, d = Math.cos(away) * f - Math.sin(away) * side;
    const along = x * h1.x + d * h1.d, off = d * h1.x - x * h1.d; // along the neck, and to its left
    const y2 = v * Math.cos(over) + off * Math.sin(over), off2 = off * Math.cos(over) - v * Math.sin(over);
    const x3 = along * h1.x - off2 * h1.d, d3 = along * h1.d + off2 * h1.x;
    return { x: x3 * Math.cos(tilt) + y2 * Math.sin(tilt), y: y2 * Math.cos(tilt) - x3 * Math.sin(tilt), d: d3 };
  };
  const neck = add(add(chest, h1, 3.8), { x: 0, y: 1, d: 0 }, 3), n = S(neck); n.y = lerp(n.y, hs.y + 17.5, front3 * (1 - lie));
  if (over1 < 0.5 && lie < 0.6) items.push({ d: Math.max(neck.d, chest.d) + 0.6, draw: () => {
    const hx = 7 * Math.abs(Math.sin(ha)) + 4.75 * Math.abs(Math.cos(ha)), hy = 2.5 * Math.cos(ha), side = Math.cos(ha) >= 0 ? 1 : -1;
    part(out, c.line, b => { b.capsule(n.x - hx, n.y - hy, n.x + hx, n.y + hy, 1.6, c.collar); if (Math.sin(ha) > -0.35) b.ellipse(n.x + side * 4.75 * Math.abs(Math.cos(ha)), n.y + 3.8 + Math.abs(hy), 2.2, 2.2, GOLD); });
  } });
  let face!: ReturnType<typeof drawBall>;
  items.push({ d: head3.d + (Math.sin(ha) > -0.5 || over1 > 0.3 ? 20 : -2), draw: () => { face = drawBall(out, p, c, look, { x: hs.x, y: hs.y, size, ways }); } });

  for (const i of items.sort((a, b) => a.d - b.d)) i.draw();
  const mid = S(spine[N / 2]!);
  return { ...face, belly: { x: mid.x, y: mid.y, r: 9 }, paws: { x: cx, y: FLOOR - 3 }, floor: { x: cx, y: FLOOR } };
}

const VIEWS = {
  front, side, curl, belly, round,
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
