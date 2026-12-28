import { expect, test } from 'vitest';
import { PixelBuffer, type RGBA } from '../src/core/pixels.ts';
import { opaqueBox } from './helpers.ts';

const RED: RGBA = [255, 0, 0, 255];
const INK: RGBA = [10, 20, 30, 255];

test('drawing outside the buffer is ignored', () => {
  const b = new PixelBuffer(4, 4);
  b.set(-1, 9, [1, 2, 3, 255]);
  expect(b.data.every(v => v === 0)).toBe(true);
  expect(b.alphaAt(-1, 9)).toBe(0);
});

test('a pixel keeps its color and position', () => {
  const b = new PixelBuffer(3, 2);
  b.set(2, 1, RED);
  expect([...b.data.slice(20, 24)]).toEqual([255, 0, 0, 255]);
  expect(b.alphaAt(2, 1)).toBe(255);
});

test('see-through colors blend over what is there', () => {
  const b = new PixelBuffer(1, 1);
  b.set(0, 0, [0, 0, 0, 255]);
  b.set(0, 0, [200, 100, 0, 128]);
  expect(b.data[0]).toBeGreaterThan(95);
  expect(b.data[0]).toBeLessThan(105);
  expect(b.alphaAt(0, 0)).toBe(255);
});

test('an outline wraps the shape without covering it', () => {
  const b = new PixelBuffer(5, 5);
  b.set(2, 2, RED);
  b.outline(INK);
  expect([...b.data.slice((2 * 5 + 2) * 4, (2 * 5 + 2) * 4 + 3)]).toEqual([255, 0, 0]);
  for (const [x, y] of [[1, 2], [3, 2], [2, 1], [2, 3]] as const) expect(b.alphaAt(x, y)).toBe(255);
  expect(b.alphaAt(1, 1)).toBe(0);
  expect(b.alphaAt(0, 2)).toBe(0);
});

test('a flipped sprite is mirrored and unknown letters are skipped', () => {
  const b = new PixelBuffer(3, 1);
  b.sprite(['r.?'], { r: RED }, 0, 0, true);
  expect([b.alphaAt(0, 0), b.alphaAt(1, 0), b.alphaAt(2, 0)]).toEqual([0, 0, 255]);
});

test('clear empties the buffer', () => {
  const b = new PixelBuffer(2, 2);
  b.ellipse(1, 1, 3, 3, RED);
  expect(b.alphaAt(0, 0)).toBe(255);
  b.clear();
  expect(b.data.every(v => v === 0)).toBe(true);
});

test('clear, outline and draw work at the very edges', () => {
  const b = new PixelBuffer(4, 4), out = new PixelBuffer(4, 4);
  b.set(0, 0, RED);
  b.set(3, 3, RED);
  b.outline(INK);
  expect([b.alphaAt(1, 0), b.alphaAt(0, 1), b.alphaAt(2, 3), b.alphaAt(3, 2)]).toEqual([255, 255, 255, 255]);
  out.draw(b);
  expect(out.data).toEqual(b.data);
  b.clear();
  expect(b.data.every(v => v === 0)).toBe(true);
  out.clear();
  out.draw(b);
  expect(out.data.every(v => v === 0)).toBe(true);
});

test('a turned ellipse is as wide as it was tall after a quarter turn, and leans in between', () => {
  const box = (turn: number) => { const b = new PixelBuffer(41, 41); b.ellipse(20, 20, 15, 6, [1, 2, 3, 255], turn); return { b, ...opaqueBox(b) }; };
  expect(box(0)).toMatchObject({ width: 31, height: 13 });
  expect(box(Math.PI / 2)).toMatchObject({ width: 13, height: 31 });
  const { b } = box(0.5);
  expect([b.alphaAt(32, 26), b.alphaAt(8, 14)]).toEqual([255, 255]);
  expect([b.alphaAt(32, 14), b.alphaAt(8, 26)]).toEqual([0, 0]);
});
