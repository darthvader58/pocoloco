import { expect, test } from 'vitest';
import type { Playing } from '../src/core/brain.ts';
import type { Clip } from '../src/core/clip.ts';
import { pace, Stage } from '../src/core/stage.ts';

const nod: Clip = { id: 'nod', name: 'Nod', group: 'alone', seconds: 2, loop: false, keys: [{ at: 0, pose: { headY: 10, eyeOpen: 0 } }], cues: [{ kind: 'hearts', from: 0, to: 0.5, anchor: 'crown' }] };
const breathe: Clip = { ...nod, id: 'breathe', loop: true, keys: [{ at: 0, pose: {} }], cues: [] };
const rest: Playing = { clip: null, startedAt: 0, level: 0, seed: 1 };
const playing = (clip: Clip, startedAt: number): Playing => ({ clip, startedAt, level: 1, seed: 1 });
const base = { playing: rest, pointer: null, eyeFollow: true, onCloud: false, breath: null };
const settle = (stage: Stage, more: object, from = 0, ms = 3000) => {
  let f = stage.frame({ ...base, ...more, now: from });
  for (let t = from; t <= from + ms; t += 33) f = stage.frame({ ...base, ...more, now: t });
  return f.pose;
};

test('a resting Poco breathes', () => {
  const stage = new Stage(), seen = new Set<number>();
  for (let t = 0; t < 3000; t += 100) seen.add(stage.frame({ ...base, now: t }).pose.squash);
  expect(seen.size).toBeGreaterThan(10);
});

test('a resting Poco blinks now and then', () => {
  const stage = new Stage();
  let blinks = 0, closed = false;
  for (let t = 0; t < 60_000; t += 33) {
    const shut = stage.frame({ ...base, now: t }).pose.eyeOpen < 0.3;
    if (shut && !closed) blinks++;
    closed = shut;
  }
  expect(blinks).toBeGreaterThanOrEqual(8);
  expect(blinks).toBeLessThanOrEqual(25);
});

test('eyes and head follow the cursor, up to a limit', () => {
  const right = settle(new Stage(), { pointer: { x: 500, y: 0 } });
  expect(right.lookX).toBeGreaterThan(0.6);
  expect(right.lookX).toBeLessThanOrEqual(1);
  expect(right.headX).toBeGreaterThan(0.5);
  const left = settle(new Stage(), { pointer: { x: -500, y: 200 } });
  expect(left.lookX).toBeLessThan(-0.6);
  expect(left.lookY).toBeGreaterThan(0.2);
});

test('turning eye-follow off keeps the eyes still', () => {
  expect(settle(new Stage(), { pointer: { x: 500, y: 0 }, eyeFollow: false })).toMatchObject({ lookX: 0, headX: 0 });
});

test('a new animation blends in instead of jumping', () => {
  const stage = new Stage();
  settle(stage, {}, 0, 1000);
  const at = (now: number) => stage.frame({ ...base, playing: playing(nod, 1033), now }).pose.headY;
  expect(at(1040)).toBeLessThan(2);
  expect(at(1100)).toBeGreaterThan(2);
  expect(at(1300)).toBe(10);
});

test('effects follow the animation clock', () => {
  const stage = new Stage();
  expect(stage.frame({ ...base, playing: playing(nod, 0), now: 500 }).cues).toHaveLength(1);
  expect(stage.frame({ ...base, playing: playing(nod, 0), now: 1500 }).cues).toHaveLength(0);
});

test('breathing with you follows your pace', () => {
  const empty = settle(new Stage(), { playing: playing(breathe, 0), breath: 0 });
  const full = settle(new Stage(), { playing: playing(breathe, 0), breath: 1 });
  expect(full.squash).toBeLessThan(empty.squash - 0.5);
  expect(full.headY).toBeLessThan(empty.headY - 1.5);
});

test('the cloud puffs up when needed and goes away again', () => {
  const stage = new Stage();
  expect(settle(stage, { onCloud: true }, 0).cloud).toBe(1);
  expect(settle(stage, { onCloud: false }, 3100).cloud).toBe(0);
});

test('Poco looks around less often when nothing is going on', () => {
  expect(pace('moving', 60_000).step).toBe(33);
  expect(pace('active', 60_000).step).toBe(50);
  expect(pace('resting', 1499).step).toBe(50);
  expect(pace('resting', 1500).step).toBe(125);
  expect(pace('asleep', 0).step).toBe(50);
  expect(pace('asleep', 60_000).step).toBe(250);
});

test('nothing is drawn while nobody can see it', () => {
  expect(pace('unseen', 60_000)).toEqual({ step: 1000, picture: Infinity });
});

test('a moving cursor does not cost more pictures, because they are the expensive part', () => {
  for (const since of [0, 60_000]) {
    expect(pace('moving', since).picture).toBe(66);
    expect(pace('active', since).picture).toBe(50);
    expect(pace('resting', since).picture).toBe(100);
    expect(pace('asleep', since).picture).toBe(500);
  }
});

test('Poco perks up when you hover or call', () => {
  const calm = settle(new Stage(), {}), keen = settle(new Stage(), { keen: true });
  expect(keen.earL).toBeGreaterThan(calm.earL + 0.2);
  expect(keen.wag).toBeGreaterThan(calm.wag + 0.5);
  expect(keen.eyeSize).toBeGreaterThan(calm.eyeSize);
});

test('the whole body rises and sinks with the breath', () => {
  const at = (breath: number, now: number) => settle(new Stage(), { playing: playing(breathe, 0), breath }, now, 1000);
  for (const now of [0, 2500, 5100]) {
    expect(at(1, now).bodyY).toBeLessThan(at(0, now).bodyY - 1);
    expect(at(1, now).earL).toBeGreaterThan(at(0, now).earL);
  }
});

test('interrupting a chase after the tail does not unwind it', () => {
  const chase: Clip = { ...nod, id: 'chase', loop: true, keys: [{ at: 0, pose: { view: 'round', sit: 0, turn: 3.9 } }], cues: [] };
  const stage = new Stage();
  settle(stage, { playing: playing(chase, 0) }, 0, 400);
  for (let t = 400; t < 700; t += 10) {
    const { view, turn } = stage.frame({ ...base, now: t }).pose;
    if (view === 'round') expect(Math.abs(turn - 3.9 - Math.round(turn - 3.9)), `at ${t}`).toBeLessThan(1e-9); // the same direction, give or take whole turns
  }
});

test('interrupted at any moment of a chase, Poco turns to the next trick in one go', () => {
  // The next trick turns as well while it blends in, which must not change the way round.
  const next: Clip = { ...nod, id: 'next', seconds: 4, keys: [{ at: 0, pose: { view: 'round', turn: 0.25 } }, { at: 0.06, pose: { turn: 0 } }], cues: [] };
  for (let turn = 2; turn < 3; turn += 0.02) {
    const chase: Clip = { ...nod, id: 'chase', loop: true, keys: [{ at: 0, pose: { view: 'round', sit: 0, turn } }], cues: [] }, stage = new Stage();
    settle(stage, { playing: playing(chase, 0) }, 0, 400);
    let last = stage.frame({ ...base, playing: playing(next, 400), now: 400 }).pose.turn;
    for (let t = 402; t < 640; t += 2) {
      const now = stage.frame({ ...base, playing: playing(next, 400), now: t }).pose.turn, step = Math.abs(now - last);
      expect(Math.min(step, Math.abs(step - Math.round(step))), `from ${turn.toFixed(2)} at ${t}`).toBeLessThan(0.03);
      last = now;
    }
  }
});
