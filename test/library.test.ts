import { expect, test } from 'vitest';
import type { Clip } from '../src/core/clip.ts';
import { DEFAULT_LOOK } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { GRID } from '../src/core/poco.ts';
import { PROPS } from '../src/core/props.ts';
import { drawClip } from '../src/core/scene.ts';
import { loadClips } from '../src/main/clips.ts';

const EXPECTED_50 = `eye-follow head-tilt puppy-eyes pounce head-pats leg-thump belly-rub boop scruff-carry dizzy ear-glide paw-typing
overheat tug-of-war fetch welcome-home zoomies dig treasure howl tail-chase butt-scoot play-bow roll-over ear-scratch shake-off
big-yawn nap-circles dream-run sploot sniff-trail bone-chew slipper-thief wide-stick butterfly-snap bark-at-nothing hiccups
high-five peekaboo halo-slip cloud-ride golden-blessing raincloud breathe downward-dog guard-dog sign-holder thinking-tilt
done-dance paw-on-glass`.split(/\s+/);

const failures: string[] = [];
const clips = [...loadClips('clips', m => failures.push(m)).values()];

const frameOf = (c: Clip, seconds: number, look = DEFAULT_LOOK): Uint8ClampedArray => {
  const b = new PixelBuffer(GRID, GRID);
  drawClip(b, c, seconds, look, 1);
  return b.data;
};
/** Effects may leave the picture, and so may a rope or a stick that is too wide. Poco may not. */
const pocoOnly = (c: Clip): Clip => ({ ...c, cues: c.cues.filter(q => (PROPS as readonly string[]).includes(q.kind) && q.kind !== 'rope' && q.kind !== 'stick') });
const edgeTouched = (d: Uint8ClampedArray): boolean => {
  for (let i = 0; i < GRID; i++) for (const [x, y] of [[i, 0], [i, GRID - 1], [0, i], [GRID - 1, i]] as const) if (d[(y * GRID + x) * 4 + 3]) return true;
  return false;
};
const pixelsChanged = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++;
  return n;
};

test('all 50 are present and valid', () => {
  expect(failures).toEqual([]);
  expect(clips.map(c => c.id).sort()).toEqual([...EXPECTED_50].sort());
});
test.each(clips)('$id draws at every moment and never leaves the grid', c => {
  for (let i = 0; i <= 40; i++) expect(edgeTouched(frameOf(pocoOnly(c), (c.seconds * i) / 40)), `at ${i}/40`).toBe(false);
});
test.each(clips)('$id actually moves', c => {
  const still = { ...DEFAULT_LOOK, tail: { ...DEFAULT_LOOK.tail, width: 0 } };
  const frames = new Set(Array.from({ length: 24 }, (_, i) => Buffer.from(frameOf(pocoOnly(c), (c.seconds * i) / 24, still)).toString('latin1')));
  expect(frames.size).toBeGreaterThanOrEqual(4);
});
test.each(clips.filter(c => c.loop))('$id loops without a jump', c => {
  expect(pixelsChanged(frameOf(c, 0), frameOf(c, c.seconds - 0.001))).toBeLessThan(300);
});
