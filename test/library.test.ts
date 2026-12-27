import { expect, test } from 'vitest';
import { samplePose, type Clip } from '../src/core/clip.ts';
import { DEFAULT_LOOK } from '../src/core/look.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { GRID } from '../src/core/poco.ts';
import { PROPS } from '../src/core/props.ts';
import { drawClip } from '../src/core/scene.ts';
import { loadClips } from '../src/main/clips.ts';

const EXPECTED = `eye-follow head-tilt puppy-eyes pounce head-pats leg-thump belly-rub boop scruff-carry dizzy ear-glide paw-typing
overheat tug-of-war fetch welcome-home zoomies dig treasure howl tail-chase butt-scoot play-bow roll-over ear-scratch shake-off
big-yawn nap-circles dream-run sploot sniff-trail bone-chew slipper-thief wide-stick butterfly-snap bark-at-nothing hiccups
high-five peekaboo halo-slip cloud-ride golden-blessing raincloud breathe downward-dog guard-dog sign-holder thinking-tilt
done-dance paw-on-glass key-stomp`.split(/\s+/);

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

test('every animation is present and valid', () => {
  expect(failures).toEqual([]);
  // New ones are welcome. None of these may get lost.
  expect(clips.map(c => c.id)).toEqual(expect.arrayContaining(EXPECTED));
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

const poseOnly = (c: Clip): Clip => ({ ...c, cues: [] });
const byId = (id: string): Clip => clips.find(c => c.id === id)!;

test.each(['dig', 'treasure'])('%s: flying dirt never covers Poco', id => {
  const c = byId(id), clods = { ...c, cues: c.cues.filter(q => q.kind === 'dirt' || q.kind === 'hole') };
  expect(clods.cues.length).toBeGreaterThan(1);
  for (let i = 0; i <= 40; i++) {
    const at = (c.seconds * i) / 40, poco = frameOf(poseOnly(c), at), all = frameOf(clods, at);
    let covered = 0;
    for (let p = 0; p < poco.length; p += 4) if (poco[p + 3] === 255 && (poco[p] !== all[p] || poco[p + 1] !== all[p + 1])) covered++;
    expect(covered, `at ${i}/40`).toBe(0);
  }
});
test('digging opens a hole in front of Poco and heaps the earth up behind', () => {
  const c = byId('dig'), seen = (at: number, from: number, to: number) => {
    const d = frameOf(c, c.seconds * at), poco = frameOf(poseOnly(c), c.seconds * at);
    let n = 0;
    for (let y = 70; y < 92; y++) for (let x = from; x < to; x++) if (d[(y * GRID + x) * 4 + 3] && !poco[(y * GRID + x) * 4 + 3]) n++;
    return n;
  };
  expect(seen(0, 0, GRID)).toBe(0);
  expect(seen(0.45, 56, 90)).toBeGreaterThan(40);
  expect(seen(0.8, 0, 30)).toBeGreaterThan(seen(0.3, 0, 30));
});
test('the treasure comes out of a hole that is really there', () => {
  const c = byId('treasure'), find = c.cues.find(q => q.kind === 'treasure')!, hole = c.cues.find(q => q.kind === 'hole')!, dirt = c.cues.find(q => q.kind === 'dirt')!;
  expect(dirt.to).toBeLessThanOrEqual(find.from + 0.05);
  expect(hole.from).toBeLessThan(find.from);
  expect(hole.to).toBeGreaterThan(find.from + 0.3);
});

test('stomping on keys pushes one down while the other is up, in turn', () => {
  const c = byId('key-stomp'), pressed = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const { stepL, stepR } = samplePose(c, (c.seconds * i) / 60);
    if (stepL < 0.6 && stepR >= 0.8) pressed.add('left');
    if (stepR < 0.6 && stepL >= 0.8) pressed.add('right');
    expect(stepL < 0.6 && stepR < 0.6, `both down at ${i}/60`).toBe(false);
  }
  expect([...pressed].sort()).toEqual(['left', 'right']);
});
test('both paws stand on the keys, never in the air below them or inside them', () => {
  const c = byId('key-stomp');
  for (let i = 0; i < 60; i++) {
    const at = (c.seconds * i) / 60, both = frameOf(c, at), poco = frameOf(poseOnly(c), at);
    for (const [from, to] of [[44, 57], [64, 80]] as const) {
      let sole = 0, key = GRID;
      for (let y = 60; y < GRID; y++) for (let x = from; x < to; x++) {
        const p = (y * GRID + x) * 4 + 3;
        if (poco[p]) sole = Math.max(sole, y);
        else if (both[p]) key = Math.min(key, y);
      }
      expect(key, `key at ${i}/60`).toBeLessThanOrEqual(sole);
    }
  }
});

test('a pounce goes somewhere', () => { expect(byId('pounce').roam).toBe('pounce'); });
test.each(clips)('$id: the head never snaps to another place', c => {
  let last = samplePose(c, 0);
  for (let i = 1; i <= c.seconds * 60; i++) {
    const p = samplePose(c, i / 60);
    if (p.view === last.view && p.facing === last.facing) expect(Math.hypot(p.headX - last.headX, p.headY - last.headY), `at ${(i / 60).toFixed(2)} s`).toBeLessThan(3.5);
    last = p;
  }
});
test('the paws type on the keyboard, not behind it', () => {
  const c = byId('paw-typing');
  for (let i = 0; i < 20; i++) {
    const at = (c.seconds * i) / 20, poco = frameOf(poseOnly(c), at), all = frameOf(c, at);
    let covered = 0;
    for (let p = 0; p < poco.length; p += 4) if (poco[p + 3] === 255 && (poco[p] !== all[p] || poco[p + 1] !== all[p + 1])) covered++;
    expect(covered).toBe(0);
  }
});
test.each(['on', 'inverted'] as const)('the big keys and the ball can be read in black and white (%s)', ink => {
  const share = (kind: 'bigkeys' | 'ball') => {
    const c = byId(kind === 'ball' ? 'fetch' : 'key-stomp'), at = kind === 'ball' ? c.seconds * 0.7 : 0;
    const poco = frameOf(poseOnly(c), at, { ...DEFAULT_LOOK, ink }), all = frameOf({ ...c, cues: c.cues.filter(q => q.kind === kind) }, at, { ...DEFAULT_LOOK, ink });
    let light = 0, total = 0;
    for (let p = 0; p < all.length; p += 4) if (all[p + 3] && (!poco[p + 3] || poco[p] !== all[p])) { total++; if (all[p] === 255) light++; }
    return light / total;
  };
  for (const kind of ['bigkeys', 'ball'] as const) {
    expect(share(kind), kind).toBeGreaterThan(0.15);
    expect(share(kind), kind).toBeLessThan(0.85);
  }
});

test.each(['tail-chase', 'nap-circles'])('%s goes round: every side of Poco shows, for equally long', id => {
  const c = byId(id), { from, to } = c.cycles![0]!, seen = new Map<string, number>();
  for (let i = 0; i < 1200; i++) {
    const { view, facing } = samplePose(c, c.seconds * (from + ((to - from) * (i + 0.5)) / 1200)), side = view === 'side' ? `side ${facing}` : view;
    seen.set(side, (seen.get(side) ?? 0) + 1);
  }
  expect([...seen.keys()].sort()).toEqual(['back', 'front', 'side -1', 'side 1']);
  for (const n of seen.values()) expect(n / 1200).toBeCloseTo(0.25, 1);
});
test('sniffing brings the nose down to the ground', () => {
  const c = byId('sniff-trail'), b = new PixelBuffer(GRID, GRID);
  expect(drawClip(b, c, c.seconds * 0.3, DEFAULT_LOOK, 1).nose.y).toBeGreaterThan(70);
});
test('the treasure story starts with digging, like any other dig', () => {
  const [dig, find] = [byId('dig'), byId('treasure')];
  for (const s of [0.3, 0.7, 1.2]) expect(samplePose(find, s).lean).toBeCloseTo(samplePose(dig, s).lean, 1);
  expect(find.cues.find(q => q.kind === 'treasure')!.from * find.seconds).toBeGreaterThan(1.5);
});
