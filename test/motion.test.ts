import { expect, test } from 'vitest';
import { ROAMS } from '../src/core/clip.ts';
import { Ball, BODY, Motion, RUN_SPEED, type Area } from '../src/core/motion.ts';
import type { Point } from '../src/core/pixels.ts';

const SIZE = 288;
const left: Area = { x: 0, y: 30, width: 1440, height: 800 };
const right: Area = { x: 1440, y: 0, width: 1920, height: 1080 };
const inside = (p: Point, a: Area, size = SIZE) =>
  p.x + BODY.left * size >= a.x - 0.01 && p.x + BODY.right * size <= a.x + a.width + 0.01
  && p.y + BODY.top * size >= a.y - 0.01 && p.y + BODY.bottom * size <= a.y + a.height + 0.01;
const floorOf = (a: Area, size = SIZE) => a.y + a.height - BODY.bottom * size;
const motion = (areas: Area[], home: Point | null) => new Motion({ areas, home, size: SIZE });
const HOME = { x: 600, y: 300 };
const run = (m: Motion, seconds: number): Point[] => Array.from({ length: Math.ceil(seconds * 60) }, () => ({ ...m.step(1 / 60) }));

test('Poco starts at the bottom right of the main screen', () => {
  const m = motion([left, right], null), p = m.step(0.03);
  expect(inside(p, left)).toBe(true);
  expect(p.y).toBeCloseTo(floorOf(left));
  expect(p.x + BODY.right * SIZE).toBeGreaterThan(left.width - 60);
  expect(m.onCloud).toBe(false);
});

test('unplugging the screen Poco is on brings Poco back', () => {
  const m = motion([left, right], { x: 2500, y: 500 });
  m.setAreas([left]);
  expect(inside(m.step(0.03), left)).toBe(true);
  expect(inside(m.home, left)).toBe(true);
});

test('unplugging the screen in the middle of a throw or a run brings Poco back', () => {
  for (const start of [(m: Motion) => m.toss({ x: 1200, y: -500 }), (m: Motion) => m.roam('dash', 4)]) {
    const m = motion([left, right], { x: 2500, y: 500 });
    start(m);
    run(m, 0.3);
    m.setAreas([left]);
    expect(inside(run(m, 6).at(-1)!, left)).toBe(true);
  }
});

/** The same screen with a menu bar above, or a taller Dock below. */
const menuBar: Area = { ...left, y: left.y + 24, height: left.height - 24 }, dock: Area = { ...left, height: left.height - 60 };

test('a visit goes on when only the menu bar or the Dock changes', () => {
  for (const [after, target] of [[menuBar, { x: 300, y: 400 }], [dock, { x: 300, y: 800 }]] as const) {
    const m = motion([left], null);
    m.visit(target, 6);
    run(m, 1);
    m.setAreas([after]);
    expect(m.visiting).toBe('go');
    run(m, 4.5);
    expect(m.visiting).toBe('stay');
    m.setAreas([left]);
    m.setAreas([after]);
    expect(m.visiting).toBe('stay');
    expect(inside(m.step(0), after)).toBe(true);
    run(m, 12);
    expect(m.visiting).toBe(null);
    expect(m.step(0)).toEqual(m.home);
  }
});

test('a run or a throw goes on when only the menu bar changes', () => {
  for (const start of [(m: Motion) => m.roam('dash', 4), (m: Motion) => m.toss({ x: -900, y: -500 })]) {
    const m = motion([left], null);
    start(m);
    const before = run(m, 0.3).at(-1)!;
    m.setAreas([menuBar]);
    expect(m.step(0)).toEqual(before);
    expect(m.away || m.gliding).toBe(true);
    expect(inside(run(m, 6).at(-1)!, menuBar)).toBe(true);
  }
});

test('a run goes on, on the new ground, when the Dock moves the ground', () => {
  for (const area of [dock, { ...left, height: left.height - 1 }, { ...left, height: left.height + 40 }]) {
    const m = motion([left], null), undisturbed = motion([left], null);
    for (const one of [m, undisturbed]) { one.roam('dash', 4); run(one, 1); }
    expect(m.setAreas([area])).toBe(true);
    expect(m.away).toBe(true);
    for (let i = 0; i < 200 && m.away; i++) {
      const p = m.step(1 / 60);
      expect(p.x).toBeCloseTo(undisturbed.step(1 / 60).x);
      expect(p.y).toBeCloseTo(floorOf(area));
    }
    expect(m.away).toBe(false);
    expect(m.step(0)).toEqual(m.home);
  }
});

test('peeking goes on, half behind the edge, when the screen changes a little', () => {
  for (const area of [dock, menuBar, { ...left, width: left.width + 30 }, { ...left, width: left.width - 30 }]) {
    const m = motion([left], null), fresh = motion([area], null);
    for (const one of [m, fresh]) { one.peek(true); run(one, 3); }
    expect(m.setAreas([area])).toBe(true);
    expect(m.step(1 / 60).x).toBeCloseTo(fresh.step(1 / 60).x);
    expect(m.step(1 / 60).y).toBeCloseTo(floorOf(area));
  }
});

test('peeking ends when its screen is gone', () => {
  const m = motion([left, right], { x: 3000, y: 500 });
  m.peek(true);
  run(m, 3);
  expect(m.setAreas([left])).toBe(false);
  expect(m.step(0)).toEqual(m.home);
  expect(inside(m.home, left)).toBe(true);
});

test('a visit to a screen that is unplugged ends at home', () => {
  const m = motion([left, right], HOME);
  m.visit({ x: 2800, y: 500 }, 6);
  run(m, 10);
  m.setAreas([left]);
  expect(m.visiting).toBe(null);
  expect(m.step(0)).toEqual(HOME);
});

test('on the ground Poco stays on the ground when the Dock grows and shrinks, and in the air Poco stays in the air', () => {
  const low = motion([left], null), high = motion([left], { x: 600, y: 100 });
  for (const area of [dock, left]) {
    low.setAreas([area]);
    high.setAreas([area]);
    expect(low.home.y).toBeCloseTo(floorOf(area));
    expect(low.step(0).y).toBeCloseTo(floorOf(area));
    expect(low.onCloud).toBe(false);
    expect(high.home).toEqual({ x: 600, y: 100 });
  }
});

test('a saved home on a missing screen is moved', () => {
  expect(inside(motion([left], { x: 9000, y: 9000 }).home, left)).toBe(true);
  expect(inside(motion([left], { x: -9000, y: -9000 }).home, left)).toBe(true);
});

test('screens to the left, with negative positions, work', () => {
  const negative: Area = { x: -1920, y: -200, width: 1920, height: 1080 };
  const home = { x: -1000, y: 100 };
  expect(motion([left, negative], home).home).toEqual(home);
});

test('no screens at all, as happens briefly while waking, changes nothing', () => {
  const m = motion([left], HOME);
  m.setAreas([]);
  expect(m.step(0.03)).toEqual(HOME);
});

test('dropped in the air, Poco stays there on the cloud', () => {
  const m = motion([left], HOME);
  m.grab({ x: 700, y: 400 });
  m.drag({ x: 500, y: 350 });
  expect(m.step(0.03)).toEqual({ x: 400, y: 250 });
  expect(m.onCloud).toBe(false);
  m.drop();
  expect(run(m, 2).at(-1)).toEqual({ x: 400, y: 250 });
  expect(m.home).toEqual({ x: 400, y: 250 });
  expect(m.onCloud).toBe(true);
});

test('dropped outside the screen, Poco is moved back in', () => {
  const m = motion([left], HOME);
  m.grab({ x: 700, y: 400 });
  m.drag({ x: 5000, y: 5000 });
  m.drop();
  expect(inside(m.home, left)).toBe(true);
  expect(m.onCloud).toBe(false);
});

test.each([[-5000, -800], [5000, -800], [1200, -3000], [-1000, 900]])('a throw at %i, %i lands on the floor inside the screen', (x, y) => {
  const m = motion([left], HOME);
  m.toss({ x, y });
  expect(m.gliding).toBe(true);
  const path = run(m, 12);
  for (const p of path) expect(inside(p, left)).toBe(true);
  expect(m.gliding).toBe(false);
  expect(path.at(-1)!.y).toBeCloseTo(floorOf(left));
  expect(m.home).toEqual(path.at(-1));
  expect(m.onCloud).toBe(false);
});

test('ears slow the fall to 160 px a second', () => {
  const m = motion([left], { x: 600, y: 40 });
  m.toss({ x: 1000, y: 0 });
  const ys = run(m, 2).map(p => p.y);
  for (let i = 1; i < ys.length; i++) expect((ys[i]! - ys[i - 1]!) * 60).toBeLessThanOrEqual(160.5);
});

test('a throw can carry Poco onto the next screen', () => {
  const m = motion([left, right], { x: 1100, y: 100 });
  m.toss({ x: 2500, y: -200 });
  expect(inside(run(m, 12).at(-1)!, right)).toBe(true);
});

test.each(ROAMS)('%s leaves home, stays on screen, and ends back at home', id => {
  const m = motion([left], HOME);
  m.roam(id, 4, { x: 200, y: 700 });
  const path = run(m, 4.5);
  expect(Math.max(...path.map(p => Math.hypot(p.x - HOME.x, p.y - HOME.y)))).toBeGreaterThan(20);
  if (id !== 'peek') for (const p of path) expect(inside(p, left)).toBe(true);
  expect(path.at(-1)).toEqual(HOME);
  expect(m.home).toEqual(HOME);
});

test.each(ROAMS)('%s never jumps', id => {
  const m = motion([left], HOME);
  m.roam(id, 4, { x: 200, y: 700 });
  const path = [HOME, ...run(m, 4.5)];
  for (let i = 1; i < path.length; i++) expect(Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y)).toBeLessThan(70);
});

test('Poco faces the way it runs', () => {
  const m = motion([left], HOME);
  m.roam('dash', 4);
  let last = HOME.x;
  for (let i = 0; i < 240; i++) {
    const p = m.step(1 / 60);
    if (Math.abs(p.x - last) > 1) expect(m.heading).toBe(Math.sign(p.x - last));
    last = p.x;
  }
  run(m, 1);
  expect(m.heading).toBe(0);
});

test('grabbing Poco cancels roaming', () => {
  const m = motion([left], HOME);
  m.roam('dash', 4);
  const p = { ...m.step(1) };
  m.grab({ x: p.x + 50, y: p.y + 50 });
  m.drag({ x: p.x + 60, y: p.y + 50 });
  expect(m.step(1)).toEqual({ x: p.x + 10, y: p.y });
  expect(m.heading).toBe(0);
});

test('a cancelled run walks home instead of jumping', () => {
  const m = motion([left], HOME);
  m.roam('dash', 4);
  const before = { ...m.step(1) };
  m.cancelRoam();
  const next = m.step(1 / 60);
  expect(Math.hypot(next.x - before.x, next.y - before.y)).toBeLessThan(120);
  expect(run(m, 5).at(-1)).toEqual(HOME);
});

test('peeking hides about half of Poco at the edge until told to come back', () => {
  const m = motion([left], { x: 900, y: 300 });
  m.peek(true);
  const p = run(m, 5).at(-1)!;
  const shown = left.x + left.width - (p.x + BODY.left * SIZE), width = (BODY.right - BODY.left) * SIZE;
  expect(shown / width).toBeGreaterThan(0.35);
  expect(shown / width).toBeLessThan(0.65);
  m.peek(false);
  expect(run(m, 4).at(-1)).toEqual({ x: 900, y: 300 });
});

test('hiding far away takes longer, so that Poco never shoots across the screen', () => {
  const wide = { x: 0, y: 0, width: 3000, height: 900 }, m = motion([wide], { x: 1500, y: 300 });
  m.peek(true);
  let last = m.place;
  for (const p of run(m, 10)) { expect(Math.abs(p.x - last.x) * 60).toBeLessThan(RUN_SPEED * 1.01); last = p; }
  expect(last.x + SIZE / 2).toBeGreaterThan(wide.width - 60);
});

test('Poco gets going gently on the way home after an interruption', () => {
  const m = motion([left], { x: 600, y: 300 });
  m.peek(true);
  let last = run(m, 8).at(-1)!;
  m.peek(false);
  const speeds = run(m, 1).map(p => { const v = Math.abs(p.x - last.x) * 60; last = p; return v; });
  expect(speeds[0]).toBeLessThan(RUN_SPEED * 0.2);
  expect(speeds.at(-1)).toBeCloseTo(RUN_SPEED, 0);
  expect(run(m, 8).at(-1)).toEqual({ x: 600, y: 300 });
});

test('changing size keeps Poco on the floor and on screen', () => {
  const m = motion([left], null);
  m.resize(384);
  expect(m.home.y).toBeCloseTo(floorOf(left, 384));
  expect(inside(m.home, left, 384)).toBe(true);
  expect(m.onCloud).toBe(false);
});

test('small screens have no room to roam', () => {
  expect(motion([{ x: 0, y: 0, width: 500, height: 500 }], null).roomy).toBe(false);
  expect(motion([left], null).roomy).toBe(true);
});

test.each([[2000, -900], [-4000, -2000], [0, 0]])('a ball thrown at %i, %i bounces and comes to rest on the floor', (x, y) => {
  const ball = new Ball([left], { x: 700, y: 300 }, 15);
  ball.toss({ x, y });
  for (let i = 0; i < 60 * 15 && !ball.still; i++) {
    const p = ball.step(1 / 60);
    expect(p.x).toBeGreaterThanOrEqual(left.x + 15);
    expect(p.x).toBeLessThanOrEqual(left.x + left.width - 15);
    expect(p.y).toBeLessThanOrEqual(left.y + left.height - 15 + 0.01);
  }
  expect(ball.still).toBe(true);
  expect(ball.at.y).toBeCloseTo(left.y + left.height - 15);
});

test.each([['left', 100, -1], ['right', 1300, 1]] as const)('a pounce to the %s faces that way from the first moment and lands there', (_n, x, way) => {
  const m = motion([left], HOME);
  m.roam('pounce', 3.4, { x, y: 500 });
  m.step(1 / 60);
  expect(m.heading).toBe(way);
  const path = run(m, 2.2);
  expect((path.at(-1)!.x - HOME.x) * way).toBeGreaterThan(60);
  run(m, 0.5);
  expect(m.heading).toBe(-way); // walks home, looking where it goes
  expect(run(m, 1).at(-1)).toEqual(HOME);
});

test.each([[200, -1], [1300, 1]] as const)('Poco picks up a ball at %i with the mouth, not the belly', (x, way) => {
  const m = motion([left], HOME);
  m.roam('fetch', 5, { x, y: 800 });
  run(m, 5 * 0.47);
  const p = m.step(0);
  const mouth = p.x + SIZE * (way > 0 ? BODY.mouth : 1 - BODY.mouth);
  expect(Math.abs(mouth - x)).toBeLessThan(6);
});

test.each(['dash', 'sniff', 'trot', 'stick', 'peek'] as const)('%s from a place in the air keeps the cloud until Poco lands', id => {
  const m = motion([left], { x: 600, y: 200 });
  m.roam(id, 4);
  for (let i = 0; i < 234; i++) { const { y } = m.step(1 / 60); expect(m.onCloud).toBe(floorOf(left) - y > 8); }
});
test('a leap from the ground needs no cloud', () => {
  const m = motion([left], { x: 600, y: floorOf(left) });
  m.roam('pounce', 3.4, { x: 1200, y: 700 });
  let highest = Infinity;
  for (let i = 0; i < 200; i++) { highest = Math.min(highest, m.step(1 / 60).y); expect(m.onCloud).toBe(false); }
  expect(highest).toBeLessThan(floorOf(left) - 60);
});
test('Poco keeps bumping into the edge with the stick instead of turning around', () => {
  const m = motion([left], HOME), at = (s: number) => { while (t < s) { m.step(1 / 60); t += 1 / 60; } return m.heading; };
  let t = 0;
  m.roam('stick', 6);
  const bumps = new Set([2.3, 2.6, 2.95, 3.3, 3.7, 4].map(at));
  expect(bumps.size).toBe(1);
  expect(at(4.8)).toBe(-[...bumps][0]!);
});
test.each([0, 1200])('zoomies never run on the spot (home at %i)', x => {
  const m = new Motion({ areas: [left], home: { x, y: 9999 }, size: 96 });
  m.roam('dash', 4);
  const path = run(m, 4), moved = (a: number, b: number) => Math.abs(path[Math.round(b * 240) - 1]!.x - path[Math.round(a * 240)]!.x);
  for (const [a, b] of [[0.12, 0.33], [0.4, 0.65], [0.72, 0.89]] as const) expect(moved(a, b)).toBeGreaterThan(100);
});
test('Poco looks where it is about to go from the start', () => {
  const m = motion([left], { x: 1100, y: 9999 });
  m.roam('trot', 6);
  m.step(1 / 60);
  expect(m.heading).toBe(-1);
});

test.each([[2000, 0], [-1500, 900], [900, 200]])('thrown along the floor at %i, %i, Poco still takes off', (x, y) => {
  const m = motion([left], { x: 600, y: 9999 });
  m.toss({ x, y });
  const path = run(m, 6);
  expect(Math.min(...path.map(p => p.y))).toBeLessThan(floorOf(left) - 20);
  expect(Math.abs(path.at(-1)!.x - 600)).toBeGreaterThan(100);
  expect(m.gliding).toBe(false);
});
test('sliding: only while Poco moves without an animation that travels', () => {
  const m = motion([left], { x: 600, y: 9999 });
  expect(m.sliding).toBe(false);
  m.peek(true);
  run(m, 0.6);
  expect(m.sliding).toBe(true);
  run(m, 4);
  expect(m.sliding).toBe(false);
  m.peek(false);
  run(m, 0.1);
  expect(m.sliding).toBe(true);
  run(m, 5);
  expect(m.sliding).toBe(false);
  m.roam('dash', 4);
  run(m, 1);
  expect(m.sliding).toBe(false);
});
test('a fetch that starts during a visit starts there, not at home', () => {
  const m = motion([left], { x: 1100, y: 9999 });
  m.visit({ x: 200, y: 700 }, 60);
  run(m, 5);
  const there = m.step(0).x;
  m.roam('fetch', 5, { x: 400, y: 800 });
  for (const p of run(m, 0.5)) expect(Math.abs(p.x - there)).toBeLessThan(60);
  const mouth = run(m, 1.9).at(-1)!.x + SIZE * BODY.mouth;
  expect(Math.abs(mouth - 400)).toBeLessThan(6);
  expect(run(m, 4).at(-1)!.x).toBe(m.home.x);
});
test('an interrupted Poco runs home at a speed that you can follow', () => {
  const m = motion([{ x: 0, y: 0, width: 3000, height: 1000 }], { x: 2600, y: 9999 });
  m.roam('dash', 4);
  run(m, 1.4);
  let last = m.place;
  expect(Math.abs(last.x - m.home.x)).toBeGreaterThan(1500);
  m.cancelRoam();
  for (const p of run(m, 12)) { expect(Math.abs(p.x - last.x) * 60).toBeLessThan(RUN_SPEED + 1); last = p; }
  expect(last).toEqual(m.home);
});

test('the ball stays in the game when the screen changes', () => {
  const ball = new Ball([{ x: 0, y: 0, width: 1000, height: 800 }], { x: 900, y: 700 }, 15);
  ball.toss({ x: 0, y: 0 });
  for (let i = 0; i < 300; i++) ball.step(1 / 60);
  expect(ball).toMatchObject({ still: true, at: { x: 900, y: 785 } });
  ball.setAreas([{ x: 0, y: 0, width: 800, height: 600 }]);
  for (let i = 0; i < 300; i++) ball.step(1 / 60);
  expect(ball.still).toBe(true);
  expect(ball.at.y).toBe(585);
  expect(ball.at.x).toBeLessThanOrEqual(785);
});
