import { expect, test } from 'vitest';
import { parseClip, samplePose, type Clip } from '../src/core/clip.ts';
import { DEFAULT_LOOK, type Look } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { GRID } from '../src/core/poco.ts';
import { runOf, RUNS, RUN_STYLES } from '../src/core/running.ts';
import { drawScene } from '../src/core/scene.ts';

const all = RUN_STYLES.map(style => ({ style, clip: RUNS[style] }));
/** Most runs lead through the air, so Poco also has to look right on the cloud. */
const frameOf = (c: Clip, at: number, cloud = 0, ink: Look['ink'] = 'off'): Uint8ClampedArray => {
  const b = new PixelBuffer(GRID, GRID);
  drawScene(b, { ...samplePose(c, c.seconds * at), cloud }, [], { ...DEFAULT_LOOK, ink }, 0, 1);
  return b.data;
};
const moments = Array.from({ length: 24 }, (_, i) => i / 24);

test('there are four ways to run', () => {
  expect(RUN_STYLES).toEqual(['trot', 'gallop', 'prance', 'classic']);
  expect(new Set(all.map(a => a.clip.name)).size).toBe(4);
});
test.each(all)('$style is a valid loop that the rest of Poco knows as running', ({ clip }) => {
  expect(parseClip(JSON.parse(JSON.stringify(clip)))).toMatchObject({ ok: true });
  expect(clip).toMatchObject({ id: 'run', loop: true });
});
test.each(all)('$style stays in the picture, on the ground and on the cloud', ({ clip }) => {
  for (const cloud of [0, 1]) for (const at of moments) {
    const d = frameOf(clip, at, cloud);
    for (let i = 0; i < GRID; i++) for (const [x, y] of [[i, 0], [i, GRID - 1], [0, i], [GRID - 1, i]] as const) expect(d[(y * GRID + x) * 4 + 3], `${x}, ${y} at ${at}`).toBe(0);
  }
});
test.each(all)('$style moves all the time, and starts over without a jump', ({ clip }) => {
  expect(new Set(moments.map(at => Buffer.from(frameOf(clip, at)).toString('latin1'))).size).toBeGreaterThanOrEqual(6);
  const first = frameOf(clip, 0), last = frameOf(clip, 0.9999);
  let changed = 0;
  for (let i = 0; i < first.length; i += 4) if (first[i] !== last[i] || first[i + 3] !== last[i + 3]) changed++;
  expect(changed).toBeLessThan(60);
});
test.each(all)('$style uses exactly two colors in black and white', ({ clip }) => {
  const seen = new Set<string>();
  for (const at of moments) { const d = frameOf(clip, at, 1, 'on'); for (let i = 0; i < d.length; i += 4) if (d[i + 3]) seen.add(`${d[i]} ${d[i + 1]} ${d[i + 2]} ${d[i + 3]}`); }
  expect([...seen].sort()).toEqual(['20 20 20 255', '255 255 255 255']);
});
test('the legs keep up: a faster Poco also takes quicker steps, but not wildly quicker ones', () => {
  const steps = (speed: number) => 1 / runOf({ style: 'trot', speed }).seconds;
  expect(steps(1)).toBeCloseTo(1 / RUNS.trot.seconds);
  expect(steps(2) / steps(1)).toBeGreaterThan(1.2);
  expect(steps(2) / steps(1)).toBeLessThan(1.7);
  expect(steps(0.4)).toBeLessThan(steps(1));
});
test('each choice leads to its own run', () => {
  for (const style of RUN_STYLES) expect(runOf({ style, speed: 1 }).keys).toBe(RUNS[style].keys);
});
