import { expect, test } from 'vitest';
import { DEFAULT_LOOK, eyeColors, PRESETS, tailAngle, type Look } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { mixPose, passPose, REST, unwind, type Pose } from '../src/core/pose.ts';
import { contrast, opaqueBox } from './helpers.ts';

const draw = (pose: Partial<Pose>, look: Look = DEFAULT_LOOK, t = 0) => {
  const b = new PixelBuffer(GRID, GRID);
  const anchors = drawPoco(b, { ...REST, ...pose }, look, t);
  return { b, anchors };
};
const eyeContrast = (coat: { body: string; ears: string; belly: string }) => {
  const { eye, rim } = eyeColors({ ...DEFAULT_LOOK, ...coat });
  return Math.max(contrast(eye, coat.body), contrast(rim, coat.body));
};

test.each(['front', 'side', 'curl', 'belly', 'back'] as const)('%s view fits the grid with room to move', view => {
  const box = opaqueBox(draw({ view }).b);
  expect(box.width).toBeGreaterThanOrEqual(36);
  expect(box.width).toBeLessThanOrEqual(64);
  expect(box.left).toBeGreaterThan(4);
  expect(box.right).toBeLessThan(GRID - 4);
});

test('there are eight coats and cream is the default', () => {
  expect(Object.keys(PRESETS)).toEqual(['cream', 'snow', 'honey', 'cocoa', 'midnight', 'ash', 'strawberry', 'blueberry']);
  expect(DEFAULT_LOOK).toMatchObject({ body: '#F6E3C0', ears: '#C98A4B', belly: '#FFF6E3' });
});

test.each(Object.keys(PRESETS))('eyes stay visible on %s', name => {
  expect(eyeContrast(PRESETS[name]!)).toBeGreaterThanOrEqual(3);
});

test('an all-black coat still has visible eyes', () => {
  expect(eyeContrast({ body: '#000000', ears: '#000000', belly: '#000000' })).toBeGreaterThanOrEqual(3);
});

test('tail speed 0 holds still and width 0 does not swing', () => {
  const tail = DEFAULT_LOOK.tail;
  expect(tailAngle(0.3, { ...tail, speed: 0 }, 1)).toBe(tailAngle(0.9, { ...tail, speed: 0 }, 1));
  expect(tailAngle(0.3, { ...tail, width: 0 }, 1)).toBe(0);
  const calm = { ...tail, followMood: false };
  expect(tailAngle(0.3, calm, 3)).toBe(tailAngle(0.3, calm, 1));
});

test('a happier mood wags harder when the tail follows it', () => {
  const swing = (wag: number) => {
    const a = Array.from({ length: 200 }, (_, i) => tailAngle(i / 100, DEFAULT_LOOK.tail, wag));
    return Math.max(...a) - Math.min(...a);
  };
  expect(swing(2)).toBeGreaterThan(swing(1) * 1.3);
});

test('poses blend, and the view switches halfway', () => {
  const a: Pose = { ...REST, headY: 0, view: 'front' };
  const b: Pose = { ...REST, headY: 10, view: 'side' };
  expect(mixPose(a, b, 0.25)).toMatchObject({ headY: 2.5, view: 'front' });
  expect(mixPose(a, b, 0.5)).toMatchObject({ headY: 5, view: 'side' });
});

test.each(['front', 'side'] as const)('the %s nose can be clicked and sits on the head', view => {
  const { b, anchors } = draw({ view });
  expect(b.alphaAt(anchors.nose.x, anchors.nose.y)).toBe(255);
  expect(Math.hypot(anchors.nose.x - anchors.head.x, anchors.nose.y - anchors.head.y)).toBeLessThan(anchors.head.r + 6);
});

test('facing left mirrors Poco', () => {
  const right = draw({ view: 'side', facing: 1 }).anchors.nose.x;
  const left = draw({ view: 'side', facing: -1 }).anchors.nose.x;
  expect(right).toBeGreaterThan(GRID / 2);
  expect(left).toBeCloseTo(GRID - 1 - right, 0);
});

test.each(['none', 'patch', 'spots', 'socks'] as const)('marking %s looks different from the others', marking => {
  const mine = draw({}, { ...DEFAULT_LOOK, marking }).b.data.join();
  const others = (['none', 'patch', 'spots', 'socks'] as const).filter(m => m !== marking);
  for (const m of others) expect(draw({}, { ...DEFAULT_LOOK, marking: m }).b.data.join()).not.toBe(mine);
});

test('a raised back leg reaches the ear', () => {
  const draw = (hindL: number) => {
    const b = new PixelBuffer(GRID, GRID);
    drawPoco(b, { ...REST, view: 'side', headY: 6, headTilt: -0.55, hindL }, DEFAULT_LOOK, 0);
    return b.data;
  };
  const down = draw(0), up = draw(1.15);
  let changed = 0;
  for (let y = 0; y < 62; y++) for (let x = 0; x < GRID; x++) if (down[(y * GRID + x) * 4] !== up[(y * GRID + x) * 4]) changed++;
  expect(changed).toBeGreaterThan(15);
});

test.each([[-0.9, 1], [0.9, -1]])('a head tilted by %s lifts the cheek along with the ear', (headTilt, side) => {
  const { b, anchors: { head } } = draw({ headTilt, earL: side < 0 ? 0.5 : -0.4, earR: side > 0 ? 0.5 : -0.4 });
  const fur = [0xF6, 0xE3, 0xC0], cheek: { x: number; y: number }[] = [];
  for (let y = 0; y < head.y + 14; y++) for (let x = 0; x < GRID; x++) if (fur.every((v, i) => b.data[(y * GRID + x) * 4 + i] === v)) cheek.push({ x, y });
  const farthest = Math.max(...cheek.map(p => p.x * side)), tip = cheek.filter(p => p.x * side === farthest);
  expect(tip.reduce((sum, p) => sum + p.y, 0) / tip.length).toBeLessThan(head.y);
});
test.each([-1, 0, 1])('at a tilt of %s the nose, the mouth and closed eyes lean along with the head', headTilt => {
  const { b, anchors: { nose, mouth } } = draw({ headTilt, eyeOpen: 0 }), wide = Math.cos(headTilt * 0.42), high = Math.sin(headTilt * 0.42);
  const dark: { x: number; y: number }[] = [];
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) { const i = (y * GRID + x) * 4; if (b.data[i + 3] && b.data[i]! + b.data[i + 1]! + b.data[i + 2]! < 150) dark.push({ x, y }); }
  /** How much the dark pixels around a point rise or fall from left to right. */
  const slope = (at: { x: number; y: number }, from: number, to: number) => {
    const near = dark.filter(p => { const d = Math.hypot(p.x - at.x, p.y - at.y); return d >= from && d <= to; });
    expect(near.length).toBeGreaterThan(5);
    const mx = near.reduce((s, p) => s + p.x, 0) / near.length, my = near.reduce((s, p) => s + p.y, 0) / near.length;
    return near.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / near.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  };
  const lip = { x: mouth.x + 1.5 * high, y: mouth.y - 1.5 * wide }, eye = (side: number) => ({ x: nose.x + side * 7.6 * wide + 5 * high, y: nose.y + side * 7.6 * high - 5 * wide });
  for (const [what, at, from, to] of [['nose', nose, 0, 2.6], ['mouth', { x: lip.x - 0.5 * high, y: lip.y + 0.5 * wide }, 0, 3.2], ['left eye', eye(-1), 0, 4.2], ['right eye', eye(1), 0, 4.2]] as const) {
    const s = slope(at, from, to);
    if (headTilt === 0) expect(Math.abs(s), what).toBeLessThan(0.12);
    else expect(s * Math.sign(headTilt), what).toBeGreaterThan(0.1);
  }
});
test('from behind Poco has no face, and the tail is in front', () => {
  const eyes = (view: 'front' | 'back') => {
    const { b, anchors: { head } } = draw({ view });
    let n = 0;
    for (let y = head.y - 6; y < head.y + 12; y++) for (let x = head.x - 13; x < head.x + 13; x++) {
      const i = (Math.round(y) * GRID + Math.round(x)) * 4;
      if (b.data[i]! + b.data[i + 1]! + b.data[i + 2]! < 180) n++;
    }
    return n;
  };
  expect(eyes('front')).toBeGreaterThan(40);
  expect(eyes('back')).toBe(0);
  expect(draw({ view: 'back' }).b.data).not.toEqual(draw({ view: 'back' }, DEFAULT_LOOK, 0.1).b.data);
});

const TURNS = Array.from({ length: 48 }, (_, i) => i / 48);
const pixelsChanged = (a: PixelBuffer, b: PixelBuffer): number => {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 3] !== b.data[i + 3]) n++;
  return n;
};
test('a round Poco fits the grid from every side, standing, sitting and lying', () => {
  for (const turn of TURNS) for (const pose of [{ sit: 0 }, { sit: 1 }, { sit: 0, lie: 1 }, { sit: 0, bend: 0.8 }]) {
    const box = opaqueBox(draw({ view: 'round', turn, ...pose }).b);
    expect(box.left, `turn ${turn}`).toBeGreaterThan(1);
    expect(box.right, `turn ${turn}`).toBeLessThan(GRID - 2);
    expect(box.width, `turn ${turn}`).toBeGreaterThanOrEqual(36);
  }
});
test('a round Poco turns bit by bit, where the flat views jump', () => {
  const at = (turn: number) => draw({ view: 'round', sit: 0, turn }).b;
  const jump = pixelsChanged(draw({ view: 'side', sit: 0 }).b, draw({ view: 'back', sit: 0 }).b);
  for (const turn of TURNS) expect(pixelsChanged(at(turn), at(turn + 1 / 48)), `turn ${turn}`).toBeLessThan(jump * 0.6);
  expect(pixelsChanged(at(0), at(1))).toBe(0);
});
test('a round Poco has a face from the front and none from behind', () => {
  const dark = (turn: number) => {
    const { b, anchors: { head } } = draw({ view: 'round', sit: 0, turn });
    let n = 0;
    for (let y = head.y - 6; y < head.y + 12; y++) for (let x = head.x - 13; x < head.x + 13; x++) { const i = (Math.round(y) * GRID + Math.round(x)) * 4; if (b.data[i + 3] && b.data[i]! + b.data[i + 1]! + b.data[i + 2]! < 180) n++; }
    return n;
  };
  expect(dark(0.25)).toBeGreaterThan(40);
  expect(dark(0.75)).toBe(0);
});
test('a nod points the nose at the ground, however low the head is', () => {
  const at = (nod: number, headY = 0) => draw({ view: 'round', sit: 0, ahead: 0.4, nod, headY }).anchors;
  expect(at(0.6).nose.y - at(0.6).head.y).toBeGreaterThan(at(0).nose.y - at(0).head.y + 8);
  expect(at(-0.4).nose.y).toBeLessThan(at(0).nose.y - 4);
  for (const headY of [16, 40]) expect(at(0.6, headY).nose.y).toBeGreaterThan(79);
  for (const headY of [16, 40]) expect(at(0.6, headY).nose.y).toBeLessThan(86);
});
test('a round Poco facing left is the mirror of one facing right', () => {
  const pose = { view: 'round', sit: 0, turn: 0.1 } as const, right = draw({ ...pose, facing: 1 }), left = draw({ ...pose, facing: -1 });
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) expect(left.b.alphaAt(GRID - 1 - x, y)).toBe(right.b.alphaAt(x, y));
  expect(left.anchors.nose.x).toBeCloseTo(GRID - 1 - right.anchors.nose.x, 5);
});
test('on the back all four paws are up, and nothing sinks into the ground on the way over', () => {
  const pads = (roll: number) => {
    const d = draw({ view: 'round', sit: 0, lie: 1, roll }).b.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] === 0xD9 && d[i + 1] === 0x8A && d[i + 2] === 0x8F) n++;
    return n;
  };
  expect(pads(0)).toBe(0);
  expect(pads(0.46)).toBeGreaterThan(20);
  for (const roll of TURNS) for (const fold of [0, 1]) expect(opaqueBox(draw({ view: 'round', sit: 0, lie: 1, roll, headOver: roll, ahead: 1, fold }).b).bottom, `roll ${roll}`).toBeLessThanOrEqual(87);
});
test('from one trick to the next, Poco never spins back through earlier turns', () => {
  const dizzy: Pose = { ...REST, view: 'round', turn: 4.2, roll: 1, headRoll: 0.9 }, round: Pose = { ...REST, view: 'round', turn: 0.1 };
  expect(passPose(unwind(dizzy, round), round, 0).turn).toBeCloseTo(0.2, 9);
  expect(passPose(unwind(dizzy, round), round, 0.5)).toMatchObject({ turn: expect.closeTo(0.15, 9), roll: expect.closeTo(0, 9), headRoll: expect.closeTo(-0.05, 9) });
  expect(passPose(unwind(dizzy, round), round, 1).turn).toBeCloseTo(0.1, 9);
  // The other views do not use these numbers, so they stand still on that side.
  expect(passPose(dizzy, REST, 0.4)).toMatchObject({ view: 'round', turn: 4.2, roll: 1 });
  expect(passPose(REST, dizzy, 0.6)).toMatchObject({ view: 'round', turn: 4.2, roll: 1 });
  expect(passPose({ ...REST, headY: 10 }, REST, 0.25).headY).toBe(7.5);
});
