import { expect, test } from 'vitest';
import { DEFAULT_LOOK, eyeColors, PRESETS, tailAngle, type Look } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { mixPose, REST, type Pose } from '../src/core/pose.ts';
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
