import { expect, test } from 'vitest';
import { DEFAULT_LOOK, type Look } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { REST, type Pose } from '../src/core/pose.ts';
import { contrast } from './helpers.ts';

const draw = (ink: Look['ink'], pose: Partial<Pose> = {}, look: Partial<Look> = {}) => {
  const b = new PixelBuffer(GRID, GRID);
  drawPoco(b, { ...REST, ...pose }, { ...DEFAULT_LOOK, ...look, ink }, 0);
  return b;
};
const colorsOf = (b: PixelBuffer) => {
  const seen = new Set<string>();
  for (let i = 0; i < b.data.length; i += 4) {
    if (b.data[i + 3]) seen.add([...b.data.slice(i, i + 4)].map(v => v.toString(16).padStart(2, '0')).join(''));
  }
  return [...seen].sort();
};
const changed = (a: PixelBuffer, b: PixelBuffer) => {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 3] !== b.data[i + 3]) n++;
  return n;
};

const POSES: [string, Partial<Pose>][] = [
  ['sitting', {}], ['blushing', { blush: 1 }], ['overheated', { heat: 1, tongue: 1, mouth: 0.6 }],
  ['on a cloud', { cloud: 1, bodyY: -4 }], ['waving', { pawR: 1 }], ['side', { view: 'side', sit: 0 }],
  ['asleep', { view: 'curl', eyeOpen: 0 }], ['belly up', { view: 'belly', mouth: 0.7, tongue: 0.6 }],
  ['turning away', { view: 'round', sit: 0, turn: 0.6 }], ['sniffing', { view: 'round', sit: 0, nod: 0.6, ahead: 0.4, headY: 16 }],
  ['rolling over', { view: 'round', sit: 0, lie: 1, roll: 0.46, fold: 1, mouth: 0.7, tongue: 0.6 }],
];

test.each(POSES)('black and white uses exactly two colors: %s', (_name, pose) => {
  for (const marking of ['none', 'patch', 'spots', 'socks'] as const) {
    expect(colorsOf(draw('on', pose, { marking }))).toEqual(['141414ff', 'ffffffff']);
  }
});

test('the two colors have heavy contrast', () => {
  expect(contrast('#141414', '#ffffff')).toBeGreaterThan(15);
});

test.each(POSES)('inverting swaps the two colors and keeps the shape: %s', (_name, pose) => {
  const normal = draw('on', pose), inverted = draw('inverted', pose);
  for (let i = 0; i < normal.data.length; i += 4) {
    expect(inverted.data[i + 3]).toBe(normal.data[i + 3]);
    if (normal.data[i + 3]) expect(inverted.data[i]).toBe(normal.data[i] === 255 ? 0x14 : 255);
  }
});

test.each([
  ['an open mouth', { mouth: 0 }, { mouth: 0.8 }],
  ['a tongue', { mouth: 0.6 }, { mouth: 0.6, tongue: 1 }],
  ['an open mouth from the side', { view: 'side', mouth: 0 }, { view: 'side', mouth: 0.8 }],
  ['overheating', { heat: 0 }, { heat: 1 }],
  ['a blush', { blush: 0 }, { blush: 1 }],
] as [string, Partial<Pose>, Partial<Pose>][])('%s still shows in black and white', (_name, before, after) => {
  expect(changed(draw('on', before), draw('on', after))).toBeGreaterThanOrEqual(6);
});

test('the coat colors do not matter in black and white', () => {
  expect(changed(draw('on'), draw('on', {}, { body: '#33323F', ears: '#FFFFFF', collar: '#00FF00' }))).toBe(0);
});

test.each(POSES)('everything has an ink outline, so nothing vanishes on a white window: %s', (_name, pose) => {
  const b = draw('on', pose);
  const clear = (x: number, y: number) => x > 0 && y > 0 && x < GRID - 1 && y < GRID - 1 && b.alphaAt(x, y) === 0;
  let bare = 0;
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    const white = b.alphaAt(x, y) > 0 && b.data[(y * GRID + x) * 4] === 255;
    if (white && (clear(x - 1, y) || clear(x + 1, y) || clear(x, y - 1) || clear(x, y + 1))) bare++;
  }
  expect(bare).toBe(0);
});
