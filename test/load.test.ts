import { expect, test } from 'vitest';
import type { Proc } from '../src/core/commands.ts';
import { LoadAlarm } from '../src/core/load.ts';

/** A pretend computer. `load` says how many cores each program keeps busy. */
class Computer {
  readonly alarm = new LoadAlarm();
  readonly procs = new Map<number, Proc & { load: number }>();
  now = 1e12;
  limits = { cores: 7, minutes: 10, ignored: [] as string[] };
  constructor() {
    this.start(1, 0, 'launchd');
    this.start(10, 1, 'Terminal');
    this.start(11, 10, '-zsh');
  }
  start(pid: number, parent: number, name: string, load = 0): void { this.procs.set(pid, { pid, parent, name, group: pid, tty: null, age: 0, cpu: 0, load }); }
  load(pid: number, load: number): void { this.procs.get(pid)!.load = load; }
  /** Lets time pass, with one look every 10 seconds, and gives back what the alarm said. */
  run(minutes: number): string[] {
    const said: string[] = [];
    for (let i = 0; i < minutes * 6; i++) {
      this.now += 10_000;
      for (const p of this.procs.values()) { p.age += 10; p.cpu += p.load * 10; }
      said.push(...this.alarm.look([...this.procs.values()].map(p => ({ ...p })), this.now, this.limits).map(n => `${n.mood}: ${n.text}`));
    }
    return said;
  }
}
const HOT = 'hot: Blender has kept about 8 processor cores busy for 10 minutes.', CALM = 'calm: Blender has calmed down.';
const blender = (load = 8): Computer => { const c = new Computer(); c.start(20, 1, 'Blender', load); return c; };

test('a program that is busy for long is news once, and so is its calming down', () => {
  const c = blender();
  expect(c.run(9)).toEqual([]);
  expect(c.run(2)).toEqual([HOT]);
  expect(c.run(180)).toEqual([]);
  c.load(20, 0.1);
  expect(c.run(3)).toEqual([CALM]);
  expect(c.run(60)).toEqual([]);
});
test('a program below the limit is no news, and neither is a short effort', () => {
  expect(blender(6.5).run(60)).toEqual([]);
  const c = blender();
  c.run(8);
  c.load(20, 0);
  expect(c.run(5)).toEqual([]);
  c.load(20, 8);
  expect(c.run(9)).toEqual([]);
});
test('a short pause does not start the count again', () => {
  const c = blender();
  c.run(6);
  c.load(20, 1);
  c.run(0.5);
  c.load(20, 8);
  expect(c.run(5)).toHaveLength(1);
});
test('an app and its helpers count together', () => {
  const c = new Computer();
  c.start(20, 1, 'Google Chrome', 1);
  for (let i = 0; i < 4; i++) c.start(30 + i, i ? 30 : 20, 'Google Chrome Helper', 2);
  expect(c.run(11)).toEqual(['hot: Google Chrome has kept about 9 processor cores busy for 10 minutes.']);
});
test('a command counts for itself and not for the terminal', () => {
  const c = new Computer();
  c.start(20, 11, 'make', 4);
  c.start(21, 20, 'clang', 4);
  expect(c.run(11)).toEqual(['hot: make has kept about 8 processor cores busy for 10 minutes.']);
});
test('two commands in the same terminal do not add up', () => {
  const c = new Computer();
  c.start(20, 11, 'make', 4);
  c.start(21, 11, 'ffmpeg', 4);
  expect(c.run(30)).toEqual([]);
});
test('a busy command that ended is news, but an app that you closed is not', () => {
  const c = new Computer();
  c.start(20, 11, 'ffmpeg', 9);
  c.run(11);
  c.procs.delete(20);
  expect(c.run(1)).toEqual(['done: ffmpeg is finished.']);
  const b = blender();
  b.run(11);
  b.procs.delete(20);
  expect(b.run(5)).toEqual([]);
});
test('the same program is news at most every 30 minutes', () => {
  const c = blender();
  expect(c.run(11)).toEqual([HOT]);
  c.load(20, 0);
  expect(c.run(2)).toEqual([CALM]);
  c.load(20, 8);
  // The first warning came after 10 minutes, and now it is minute 13.
  expect(c.run(26)).toEqual([]);
  expect(c.run(2)).toHaveLength(1);
});
test('programs that you left out stay out, also while they are busy', () => {
  const c = blender();
  c.limits.ignored = ['Blender'];
  expect(c.run(30)).toEqual([]);
  const d = blender();
  d.run(11);
  expect(d.alarm.recent(d.now)).toEqual(['Blender']);
  d.limits.ignored = ['Blender'];
  d.run(1);
  d.load(20, 0);
  expect(d.run(5)).toEqual([]);
});
test('Poco remembers for half an hour which programs it warned about', () => {
  const c = blender();
  expect(c.alarm.recent(c.now)).toEqual([]);
  c.run(11);
  c.load(20, 0);
  c.run(20);
  expect(c.alarm.recent(c.now)).toEqual(['Blender']);
  c.run(20);
  expect(c.alarm.recent(c.now)).toEqual([]);
});
test('time that the computer slept does not count', () => {
  const c = blender();
  c.run(5);
  c.now += 8 * 3600_000;
  expect(c.run(9)).toEqual([]);
  expect(c.run(2)).toEqual([HOT]);
});
test('work from before the first look does not count', () => {
  const c = blender(0);
  Object.assign(c.procs.get(20)!, { cpu: 1e6, age: 1e6 });
  expect(c.run(30)).toEqual([]);
});
test('a number that was used again belongs to another program', () => {
  const c = blender();
  c.run(9);
  c.start(20, 1, 'Blender', 8);
  expect(c.run(5)).toEqual([]);
  // On Windows a parent can be gone, and a younger program has its number.
  const w = new Computer();
  w.start(20, 1, 'Young', 4);
  w.start(30, 20, 'old.exe', 4);
  w.procs.get(30)!.age = 5000;
  expect(w.run(20)).toEqual([]);
});
test('a program from Windows has a plain name', () => {
  const c = new Computer();
  c.start(20, 1, 'blender.exe', 8);
  expect(c.run(11)).toEqual([HOT.replace('Blender', 'blender')]);
  expect(c.alarm.recent(c.now)).toEqual(['blender']);
});
