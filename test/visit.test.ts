import { expect, test } from 'vitest';
import { BODY, Motion, RUN_SPEED, type Area } from '../src/core/motion.ts';
import type { Point } from '../src/core/pixels.ts';

const SIZE = 96, HOME = { x: 1200, y: 700 };
const screen: Area = { x: 0, y: 30, width: 1440, height: 800 };
const second: Area = { x: 1440, y: 0, width: 1920, height: 1080 };
const make = (areas = [screen]) => new Motion({ areas, home: HOME, size: SIZE });
const run = (m: Motion, seconds: number, until = () => false): Point[] => {
  const path: Point[] = [];
  for (let i = 0; i < seconds * 60 && !until(); i++) path.push({ ...m.step(1 / 60) });
  return path;
};
const body = (p: Point) => ({ left: p.x + BODY.left * SIZE, right: p.x + BODY.right * SIZE, top: p.y + BODY.top * SIZE, bottom: p.y + BODY.bottom * SIZE });

test.each([[400, 400], [30, 60], [1430, 60], [20, 820], [1435, 825], [720, 829]])('Poco comes to a click at %i, %i, waits, and goes home', (x, y) => {
  const m = make();
  m.visit({ x, y }, 5);
  expect(m.visiting).toBe('go');
  const there = run(m, 10, () => m.visiting === 'stay').at(-1)!, b = body(there);
  expect(m.visiting).toBe('stay');
  // Beside the click, never on top of it, and all on screen.
  const gap = Math.max(b.left - x, x - b.right);
  expect(gap).toBeGreaterThanOrEqual(4);
  expect(gap).toBeLessThan(60);
  expect(y).toBeGreaterThan(b.top - 40);
  expect(y).toBeLessThan(b.bottom + 40);
  expect(b.left).toBeGreaterThanOrEqual(-0.01);
  expect(b.right).toBeLessThanOrEqual(1440.01);
  expect(b.bottom).toBeLessThanOrEqual(830.01);

  expect(run(m, 4.8).at(-1)).toEqual(there);
  run(m, 0.4);
  expect(m.visiting).toBe('back');
  expect(run(m, 10).at(-1)).toEqual(HOME);
  expect(m.visiting).toBeNull();
  expect(m.home).toEqual(HOME);
});

test('a visit never jumps and faces the way it runs', () => {
  const m = make();
  m.visit({ x: 100, y: 200 }, 1);
  let last: Point = HOME;
  const headings = new Set<number>();
  for (let i = 0; i < 16 * 60; i++) {
    const p = { ...m.step(1 / 60) };
    expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(RUN_SPEED / 60 + 0.01);
    last = p;
    headings.add(m.heading);
  }
  expect(headings).toEqual(new Set([-1, 0, 1]));
});

test('Poco runs at the same calm pace, however far it is', () => {
  for (const x of [900, 500, 40]) {
    const m = make();
    m.visit({ x, y: 760 }, 5);
    const path = run(m, 20, () => m.visiting === 'stay'), way = Math.hypot(path.at(-1)!.x - HOME.x, path.at(-1)!.y - HOME.y);
    const fastest = Math.max(...path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y) * 60));
    expect(fastest).toBeCloseTo(RUN_SPEED, 0);
    // Getting going and slowing down take a moment.
    expect(path.length / 60 - way / RUN_SPEED).toBeGreaterThan(0.1);
    expect(path.length / 60 - way / RUN_SPEED).toBeLessThan(0.6);
  }
});

test('half the pace takes about twice as long, there and back', () => {
  const time = (pace: number): number => { const m = make(); m.pace = pace; m.visit({ x: 200, y: 400 }, 1); return run(m, 60, () => m.visiting === null).length / 60 - 1; };
  expect(time(0.5) / time(1)).toBeGreaterThan(1.8);
  expect(time(0.5) / time(1)).toBeLessThan(2.05);
  expect(time(2)).toBeLessThan(time(1) * 0.6);
});

test('Poco looks where it is going from the first step on', () => {
  for (const [x, way] of [[100, -1], [1400, 1]] as const) {
    const m = make();
    m.pace = 0.4;
    m.visit({ x, y: 760 }, 1);
    m.step(0.001);
    expect(m.heading).toBe(way);
  }
});

test('another click during a visit goes straight there, and home stays home', () => {
  const m = make();
  m.visit({ x: 400, y: 400 }, 5);
  const first = { ...run(m, 10, () => m.visiting === 'stay').at(-1)! };
  m.visit({ x: 700, y: 300 }, 5);
  expect(run(m, 0.05)[0]!.x).toBeCloseTo(first.x, -1);
  run(m, 10, () => m.visiting === 'stay');
  expect(m.home).toEqual(HOME);
});

test('Poco visits the next screen and comes back', () => {
  const m = make([screen, second]);
  m.visit({ x: 2600, y: 500 }, 1);
  const there = run(m, 12, () => m.visiting === 'stay').at(-1)!;
  expect(there.x).toBeGreaterThan(1440);
  expect(run(m, 12).at(-1)).toEqual(HOME);
});

test('sending Poco home early, picking Poco up, and losing the screen all end a visit', () => {
  const early = make();
  early.visit({ x: 400, y: 400 }, 60);
  run(early, 10, () => early.visiting === 'stay');
  early.endVisit();
  expect(run(early, 10).at(-1)).toEqual(HOME);

  const held = make();
  held.visit({ x: 400, y: 400 }, 60);
  run(held, 1);
  held.grab({ x: 0, y: 0 });
  expect(held.visiting).toBeNull();

  const lost = make([screen, second]);
  lost.visit({ x: 2600, y: 500 }, 60);
  run(lost, 12, () => lost.visiting === 'stay');
  lost.setAreas([screen]);
  expect(body(run(lost, 1).at(-1)!).right).toBeLessThanOrEqual(1440.01);
});

test('Poco waits on the cloud in the air and on the floor at the bottom', () => {
  const air = make(), floor = make();
  air.visit({ x: 400, y: 300 }, 5);
  run(air, 10, () => air.visiting === 'stay');
  expect(air.onCloud).toBe(true);
  floor.visit({ x: 400, y: 829 }, 5);
  run(floor, 10, () => floor.visiting === 'stay');
  expect(floor.onCloud).toBe(false);
});
