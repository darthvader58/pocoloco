import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseClip, samplePose, type Clip } from '../src/core/clip.ts';
import { drawCue, EFFECTS, PROPS } from '../src/core/effects.ts';
import { DEFAULT_LOOK } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { REST } from '../src/core/pose.ts';
import { drawClip } from '../src/core/scene.ts';

const valid = {
  id: 'nod', name: 'Nod', group: 'alone', seconds: 2, loop: false,
  keys: [{ at: 0, pose: { headY: 0 } }, { at: 1, pose: { headY: 4 } }], cues: [],
};
const clip = (changes: object): Clip => {
  const r = parseClip({ ...valid, ...changes });
  if (!r.ok) throw new Error(r.reason);
  return r.clip;
};

test('poses move between keys and hold after the end', () => {
  const c = clip({ keys: [{ at: 0, pose: { headTilt: 0 }, ease: 'linear' }, { at: 1, pose: { headTilt: 1 } }] });
  expect(samplePose(c, 1).headTilt).toBeCloseTo(0.5);
  expect(samplePose(c, 9).headTilt).toBe(1);
});

test('a key only changes what it mentions', () => {
  const c = clip({ keys: [{ at: 0, pose: { headY: 3 } }, { at: 0.5, pose: { mouth: 1 } }, { at: 1, pose: {} }] });
  expect(samplePose(c, 2)).toMatchObject({ headY: 3, mouth: 1 });
});

test('loops wrap around', () => {
  const c = clip({ loop: true });
  expect(samplePose(c, 2.5)).toEqual(samplePose(c, 0.5));
});

test('a cycle repeats inside its window and leaves the rest alone', () => {
  const c = clip({
    seconds: 10, keys: [{ at: 0, pose: { headY: 5 } }],
    cycles: [{ from: 0.2, to: 0.6, times: 4, keys: [{ at: 0, pose: { pawL: 0 }, ease: 'linear' }, { at: 0.5, pose: { pawL: 1 }, ease: 'linear' }, { at: 1, pose: { pawL: 0 } }] }],
  });
  expect(samplePose(c, 1).pawL).toBe(0);
  for (const s of [2.5, 3.5, 4.5, 5.5]) {
    expect(samplePose(c, s).pawL).toBeCloseTo(1);
    expect(samplePose(c, s).headY).toBe(5);
  }
  expect(samplePose(c, 3).pawL).toBeCloseTo(0);
  expect(samplePose(c, 8).pawL).toBe(0);
});

test.each([
  ['unknown pose value', { keys: [{ at: 0, pose: { wings: 1 } }] }],
  ['unknown field', { script: 'alert(1)' }],
  ['keys out of order', { keys: [{ at: 1, pose: {} }, { at: 0, pose: {} }] }],
  ['number out of range', { keys: [{ at: 0, pose: { headY: 1e9 } }] }],
  ['not a number', { keys: [{ at: 0, pose: { headY: 'up' } }] }],
  ['unknown view', { keys: [{ at: 0, pose: { view: 'top' } }] }],
  ['no keys', { keys: [] }],
  ['zero length', { seconds: 0 }],
  ['bad id', { id: '../x' }],
  ['unknown effect', { cues: [{ kind: 'explosion', from: 0, to: 1, anchor: 'head' }] }],
  ['unknown anchor', { cues: [{ kind: 'hearts', from: 0, to: 1, anchor: 'knee' }] }],
  ['cue that ends before it starts', { cues: [{ kind: 'hearts', from: 1, to: 0, anchor: 'head' }] }],
  ['too many repeats', { cycles: [{ from: 0, to: 1, times: 9999, keys: [{ at: 0, pose: {} }] }] }],
])('rejects %s', (_name, bad) => {
  expect(parseClip({ ...valid, ...bad }).ok).toBe(false);
});

test.each([null, 3, 'x', []])('rejects %j without throwing', raw => {
  expect(parseClip(raw).ok).toBe(false);
});

const anchors = drawPoco(new PixelBuffer(GRID, GRID), REST, DEFAULT_LOOK, 0);
const cueFrame = (kind: string, progress: number, ink: 'off' | 'on') => {
  const b = new PixelBuffer(GRID, GRID);
  drawCue(b, { kind: kind as never, from: 0, to: 1, anchor: 'mouth' }, progress, anchors, { seed: 7, facing: 1, ink, seconds: progress * 2 });
  return b;
};

test.each([...EFFECTS, ...PROPS])('%s can be seen', kind => {
  const painted = [0.2, 0.4, 0.6, 0.8].map(k => cueFrame(kind, k, 'off').data.some(v => v > 0));
  expect(painted).toContain(true);
});

test.each([...EFFECTS, ...PROPS])('%s has two colors and an ink outline in black and white', kind => {
  for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const b = cueFrame(kind, k, 'on');
    const clear = (x: number, y: number) => x > 0 && y > 0 && x < GRID - 1 && y < GRID - 1 && b.alphaAt(x, y) === 0;
    let bare = 0;
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      if (!b.alphaAt(x, y)) continue;
      const v = b.data[(y * GRID + x) * 4]!;
      expect([0x14, 255]).toContain(v);
      if (v === 255 && (clear(x - 1, y) || clear(x + 1, y) || clear(x, y - 1) || clear(x, y + 1))) bare++;
    }
    expect(bare).toBe(0);
  }
});

test('treasure is not always the same thing', () => {
  const looks = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seed => {
    const b = new PixelBuffer(GRID, GRID);
    drawCue(b, { kind: 'treasure', from: 0, to: 1, anchor: 'mouth' }, 0.5, anchors, { seed, facing: 1, ink: 'off', seconds: 1 });
    return b.data.join();
  }));
  expect(looks.size).toBe(4);
});

const files = readdirSync('clips').filter(f => f.endsWith('.json'));
test('the first clips exist', () => {
  expect(files).toEqual(expect.arrayContaining(['head-tilt.json', 'dig.json', 'howl.json', 'boop.json']));
});
test.each(files)('%s is valid and named after its id', file => {
  const r = parseClip(JSON.parse(readFileSync(`clips/${file}`, 'utf8')));
  expect(r).toMatchObject({ ok: true, clip: { id: file.replace('.json', '') } });
});

test('drawing a clip reports anchors and paints Poco', () => {
  const b = new PixelBuffer(GRID, GRID);
  const a = drawClip(b, clip({}), 1, DEFAULT_LOOK, 1);
  expect(b.alphaAt(a.nose.x, a.nose.y)).toBe(255);
});

test('a big key goes down under the paw that stands on it', () => {
  const top = (steps: [number, number], from: number, to: number) => {
    const b = new PixelBuffer(GRID, GRID);
    drawCue(b, { kind: 'bigkeys', from: 0, to: 1, anchor: 'floor' }, 0.5, anchors, { seed: 1, facing: 1, ink: 'off', seconds: 1, steps });
    for (let y = 0; y < GRID; y++) for (let x = from; x < to; x++) if (b.alphaAt(x, y)) return y;
    return GRID;
  };
  const near = (s: [number, number]) => top(s, 36, 54), far = (s: [number, number]) => top(s, 62, 80);
  expect(near([0.4, 1])).toBeGreaterThan(near([1, 1]) + 3);
  expect(far([0.4, 1])).toBe(far([1, 1]));
  expect(near([1.5, 1])).toBe(near([1, 1])); // a key does not follow a paw into the air
});
