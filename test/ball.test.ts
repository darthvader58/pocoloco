import { expect, test } from 'vitest';
import { BALL, drawBall } from '../src/core/effects.ts';
import { zoom } from '../src/core/settings.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { opaqueBox } from './helpers.ts';

test.each(['off', 'on', 'inverted'] as const)('the ball is big, round and whole (black and white: %s)', ink => {
  const b = new PixelBuffer(BALL.grid, BALL.grid);
  drawBall(b, ink);
  const box = opaqueBox(b);
  // About a third as wide as Poco, so it is easy to grab even at the smallest size.
  expect(box.width).toBeGreaterThanOrEqual(17);
  expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
  expect(box.left).toBeGreaterThan(0);
  expect(box.right).toBeLessThan(BALL.grid - 1);
  expect(box.top).toBeGreaterThan(0);
  expect(box.bottom).toBeLessThan(BALL.grid - 1);
});

test('the window of the ball is big enough to grab even the smallest ball', () => {
  expect(BALL.grid * zoom(1)).toBeGreaterThanOrEqual(18);
});
