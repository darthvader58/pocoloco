import { expect, test } from 'vitest';
import { PixelBuffer, type RGBA } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { DEFAULT_LOOK } from '../src/core/look.ts';
import { REST } from '../src/core/pose.ts';
import { resize } from '../src/core/resize.ts';

const RED: RGBA = [200, 0, 0, 255], BLUE: RGBA = [0, 0, 200, 255], DARK: RGBA = [20, 20, 20, 255], LIGHT: RGBA = [255, 255, 255, 255];
const picture = (rows: (RGBA | null)[][]): PixelBuffer => {
  const b = new PixelBuffer(rows.length, rows.length);
  rows.forEach((row, y) => row.forEach((c, x) => { if (c) b.set(x, y, c); }));
  return b;
};
const at = (d: Uint8ClampedArray, n: number, x: number, y: number): number[] => [...d.subarray((y * n + x) * 4, (y * n + x) * 4 + 4)];
const poco = (ink: 'off' | 'on' | 'inverted'): PixelBuffer => {
  const b = new PixelBuffer(GRID, GRID);
  drawPoco(b, REST, { ...DEFAULT_LOOK, ink }, 0);
  return b;
};
const colors = (d: Uint8ClampedArray): Set<string> => {
  const out = new Set<string>();
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) out.add([...d.subarray(i, i + 4)].join());
  return out;
};

test('whole numbers keep every pixel as it is', () => {
  const from = picture([[RED, BLUE], [null, RED]]), to = resize(from.data, 2, 6, null);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) expect(at(to, 6, x, y)).toEqual(at(from.data, 2, x / 3 | 0, y / 3 | 0));
});

test('in between, a pixel is a fair mix, and see-through parts add no color', () => {
  const to = resize(picture([[RED, BLUE], [RED, null]]).data, 2, 3, null);
  expect(at(to, 3, 0, 0)).toEqual([...RED]);
  expect(at(to, 3, 1, 0)).toEqual([100, 0, 100, 255]);
  expect(at(to, 3, 1, 2)).toEqual([200, 0, 0, 128]);
  expect(at(to, 3, 2, 2)).toEqual([0, 0, 0, 0]);
});

test.each(['on', 'inverted'] as const)('black and white stays exactly two colors at every size (%s)', ink => {
  for (const size of [50, 63, 75, 100, 150, 200, 300]) {
    expect(colors(resize(poco(ink).data, GRID, size, ink === 'on' ? 'dark' : 'light'))).toEqual(new Set(['20,20,20,255', '255,255,255,255']));
  }
});

test('a line of one pixel never gets lost when Poco gets smaller', () => {
  for (const size of [50, 72]) for (const [line, paper, wins] of [[DARK, LIGHT, 'dark'], [LIGHT, DARK, 'light']] as const) for (let x = 0; x < GRID; x++) {
    const rows = Array.from({ length: GRID }, () => Array.from({ length: GRID }, (_, i) => (i === x ? line : paper)));
    const to = resize(picture(rows).data, GRID, size, wins);
    expect(Array.from({ length: size }, (_, i) => at(to, size, i, 7)[0]).filter(c => c === line[0]).length, `line ${x} at ${size}`).toBeGreaterThan(0);
  }
});

test('the biggest picture is quick enough to draw many times a second', () => {
  const { data } = poco('off'), began = performance.now();
  for (let i = 0; i < 30; i++) resize(data, GRID, 432, null);
  expect((performance.now() - began) / 30).toBeLessThan(15);
});
