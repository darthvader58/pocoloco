import { expect, test } from 'vitest';
import { placeBubble } from '../src/core/bubble.ts';

const area = { x: 0, y: 30, width: 1352, height: 784 }, bubble = { width: 220, height: 60 };
const poco = (x: number, y: number) => ({ x, y, size: 96 });
test.each([[600, 400], [1290, 729], [-10, 729], [600, 20], [1290, 20], [-10, 20]])('a bubble for Poco at %i, %i stays on screen and points at Poco', (x, y) => {
  const p = placeBubble(bubble, poco(x, y), area);
  expect(p.x).toBeGreaterThanOrEqual(area.x);
  expect(p.x + bubble.width).toBeLessThanOrEqual(area.x + area.width);
  expect(p.y).toBeGreaterThanOrEqual(area.y);
  expect(p.y + bubble.height).toBeLessThanOrEqual(area.y + area.height);
  expect(p.x + p.tail).toBeGreaterThanOrEqual(x + 18);
  expect(p.x + p.tail).toBeLessThanOrEqual(x + 78);
});
test('the bubble sits above Poco, or below when there is no room', () => {
  expect(placeBubble(bubble, poco(600, 400), area)).toMatchObject({ below: false });
  expect(placeBubble(bubble, poco(600, 20), area)).toMatchObject({ below: true });
});
