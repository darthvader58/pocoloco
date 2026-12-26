import type { Area } from './motion.ts';
import type { Point } from './pixels.ts';

const EDGE = 4;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Finds room for a speech bubble. `tail` is how far from its left side it should point at Poco. */
export function placeBubble(bubble: { width: number; height: number }, poco: Point & { size: number }, area: Area): Point & { tail: number; below: boolean } {
  const middle = poco.x + poco.size / 2;
  const x = clamp(middle - bubble.width / 2, area.x + EDGE, area.x + area.width - bubble.width - EDGE);
  const above = poco.y + poco.size * 0.16 - bubble.height, below = above < area.y;
  const y = clamp(below ? poco.y + poco.size * 0.92 : above, area.y, area.y + area.height - bubble.height);
  return { x: Math.round(x), y: Math.round(y), tail: Math.round(clamp(middle - x, 14, bubble.width - 14)), below };
}
