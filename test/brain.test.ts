import { expect, test } from 'vitest';
import { Brain, SLEEP } from '../src/core/brain.ts';
import type { Clip } from '../src/core/clip.ts';
import { RUNS } from '../src/core/running.ts';
import { parseSettings, type Settings } from '../src/core/settings.ts';

const clip = (id: string, group: Clip['group'], more: Partial<Clip> = {}): Clip =>
  ({ id, name: id, group, seconds: 3, loop: false, keys: [{ at: 0, pose: {} }], cues: [], ...more });
const CLIPS = [
  clip('head-pats', 'touch', { loop: true }), clip('boop', 'touch'), clip('raincloud', 'god'), clip('shake-off', 'alone'),
  clip('howl', 'alone'), clip('dig', 'alone'), clip('treasure', 'alone'), clip('zoomies', 'alone', { roam: 'dash' }),
  clip('nap-circles', 'alone'), clip('dream-run', 'alone'), clip('big-yawn', 'alone'), clip('halo-slip', 'god'),
];
/** A repeatable stand-in for Math.random. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const make = (changes: object = {}, clips = CLIPS, seed = 42) => {
  const settings: Settings = parseSettings(changes);
  return new Brain({ clips: new Map(clips.map(c => [c.id, c])), settings: () => settings, random: dice(seed) });
};
const here = { hour: 12, idleSeconds: 0, canRoam: true };
const HOUR = 3_600_000;
const playedFor = (b: Brain, ms: number, context = here): string[] => {
  const out: string[] = [];
  let last = -1;
  for (let t = 0; t < ms; t += 200) {
    const p = b.tick(t, context);
    if (p.clip && p.startedAt !== last) { out.push(p.clip.id); last = p.startedAt; }
  }
  return out;
};
const off = (...ids: string[]) => ({ animations: Object.fromEntries(ids.map(id => [id, { on: false, often: 'normal' }])) });

test('a reminder interrupts petting, and petting cannot interrupt a reminder', () => {
  const b = make();
  expect(b.play('head-pats', 4, 0)).toBe(true);
  expect(b.play('raincloud', 5, 10)).toBe(true);
  expect(b.play('head-pats', 4, 20)).toBe(false);
  expect(b.tick(30, here).clip?.id).toBe('raincloud');
});

test('a clip that ends goes back to rest', () => {
  const b = make();
  b.play('boop', 4, 0);
  expect(b.tick(2900, here).clip?.id).toBe('boop');
  expect(b.tick(3001, here)).toMatchObject({ clip: null, level: 0 });
});

test('a loop keeps going until it is stopped, and starting it again does not restart it', () => {
  const b = make();
  b.play('head-pats', 4, 0);
  expect(b.play('head-pats', 4, 5000)).toBe(true);
  expect(b.tick(60_000, here)).toMatchObject({ startedAt: 0 });
  b.stop('boop');
  expect(b.tick(60_001, here).clip?.id).toBe('head-pats');
  b.stop('head-pats');
  expect(b.tick(60_002, here).clip).toBeNull();
});

test('an animation that is off does not play, but can still be previewed', () => {
  const b = make(off('howl'));
  expect(b.play('howl', 5, 0)).toBe(false);
  b.preview('howl', 0);
  expect(b.tick(1, here).clip?.id).toBe('howl');
});

test('a preview interrupts anything, and a looping one stops by itself', () => {
  const b = make();
  b.play('raincloud', 5, 0);
  b.preview('head-pats', 10);
  expect(b.tick(20, here).clip?.id).toBe('head-pats');
  expect(b.tick(20_000, here).clip).toBeNull();
});

test('unknown animations are ignored', () => {
  const b = make();
  expect(b.play('moonwalk', 5, 0)).toBe(false);
  b.preview('moonwalk', 0);
  expect(b.tick(1, here).clip).toBeNull();
});

test('with every animation off, Poco rests and nothing breaks', () => {
  const b = make(off(...CLIPS.map(c => c.id)));
  expect(playedFor(b, HOUR)).toEqual([]);
  expect(playedFor(make(off(...CLIPS.map(c => c.id))), HOUR, { ...here, idleSeconds: 4000 })).toEqual([]);
});

test('Poco has an idea every 20 to 60 seconds, and fewer in calm mode', () => {
  const busy = playedFor(make(), HOUR).length, calm = playedFor(make({ calm: true }), HOUR).length;
  expect(busy).toBeGreaterThan(55);
  expect(busy).toBeLessThan(180);
  expect(calm).toBeGreaterThan(12);
  expect(calm).toBeLessThan(35);
});

test('calm mode and tight spaces never roam', () => {
  expect(playedFor(make(), 3 * HOUR)).toContain('zoomies');
  expect(playedFor(make({ calm: true }), 3 * HOUR)).not.toContain('zoomies');
  expect(playedFor(make(), 3 * HOUR, { ...here, canRoam: false })).not.toContain('zoomies');
});

test('no idea repeats back to back unless it is the only one', () => {
  const played = playedFor(make(), 3 * HOUR);
  expect(played.some((id, i) => id === played[i + 1])).toBe(false);
  expect(playedFor(make({}, [clip('howl', 'alone')]), HOUR).length).toBeGreaterThan(30);
});

test('touch reactions and reminders are never random ideas, but small miracles are', () => {
  const played = new Set(playedFor(make(), 5 * HOUR));
  for (const id of ['head-pats', 'boop', 'raincloud', 'nap-circles', 'dream-run']) expect(played).not.toContain(id);
  expect(played).toContain('halo-slip');
});

test('about a third of all digging finds a treasure', () => {
  const played = playedFor(make(), 30 * HOUR);
  const digs = played.filter(id => id === 'dig').length, finds = played.filter(id => id === 'treasure').length;
  expect(finds / (digs + finds)).toBeGreaterThan(0.2);
  expect(finds / (digs + finds)).toBeLessThan(0.47);
  expect(playedFor(make({ animations: { treasure: { on: false, often: 'normal' } } }), 5 * HOUR)).not.toContain('treasure');
  expect(playedFor(make({ animations: { dig: { on: false, often: 'normal' } } }), 5 * HOUR)).not.toContain('treasure');
});

test('Poco shakes off after the rain', () => {
  const b = make();
  b.play('raincloud', 5, 0);
  b.tick(100, here);
  expect(b.tick(3001, here).clip?.id).toBe('shake-off');
});

test('howling is more likely at night', () => {
  const share = (hour: number) => { const p = playedFor(make(), 20 * HOUR, { ...here, hour }); return p.filter(id => id === 'howl').length / p.length; };
  expect(share(23)).toBeGreaterThan(share(12) * 1.6);
  expect(share(3)).toBeGreaterThan(share(12) * 1.6);
});

test('often plays more than rare', () => {
  const p = playedFor(make({ animations: { howl: { on: true, often: 'rare' }, 'shake-off': { on: true, often: 'often' } } }), 20 * HOUR);
  expect(p.filter(id => id === 'shake-off').length).toBeGreaterThan(p.filter(id => id === 'howl').length * 3);
});

test('Poco naps after 5 quiet minutes, dreams, and wakes when you return', () => {
  const b = make();
  expect(b.tick(0, { ...here, idleSeconds: 299 }).clip?.id).not.toBe('nap-circles');
  expect(b.tick(1000, { ...here, idleSeconds: 300 }).clip?.id).toBe('nap-circles');
  expect(b.tick(4100, { ...here, idleSeconds: 303 }).clip).toBe(SLEEP);
  const slept: string[] = [];
  for (let t = 4200; t < HOUR; t += 200) slept.push(b.tick(t, { ...here, idleSeconds: 400 }).clip?.id ?? 'rest');
  expect(new Set(slept)).toEqual(new Set(['sleep', 'dream-run']));
  expect(b.asleep).toBe(true);
  b.tick(HOUR, { ...here, idleSeconds: 0 });
  expect(b.asleep).toBe(false);
});

test('turning naps off keeps Poco awake', () => {
  const b = make(off('nap-circles'));
  for (let t = 0; t < HOUR; t += 200) expect(b.tick(t, { ...here, idleSeconds: 4000 }).clip).not.toBe(SLEEP);
});

test('a reminder wakes a sleeping Poco', () => {
  const b = make();
  b.tick(0, { ...here, idleSeconds: 300 });
  b.tick(3100, { ...here, idleSeconds: 303 });
  expect(b.play('raincloud', 5, 4000)).toBe(true);
});

test('Poco can say what is playing', () => {
  const b = make();
  expect(b.current).toBe('');
  b.play('boop', 4, 0);
  expect(b.current).toBe('boop');
});

test('Poco has no random ideas while you hover, but does soon after', () => {
  const b = make(), busy = { ...here, attended: true };
  for (let t = 0; t < HOUR; t += 200) expect(b.tick(t, busy).clip).toBeNull();
  let clip = null;
  for (let t = HOUR; t < HOUR + 20_000 && !clip; t += 200) clip = b.tick(t, here).clip;
  expect(clip).not.toBeNull();
});
test('running is not a trick, but Poco can do it', () => {
  const b = make(), RUN = RUNS.trot;
  expect(b.perform(RUN, 4, 0)).toBe(true);
  expect(b.tick(60_000, here).clip).toBe(RUN);
  b.stop('run');
  expect(b.tick(60_001, here).clip).toBeNull();
});
test('a trick that you ask for wakes Poco up and plays to its end', () => {
  const b = make(), away = { ...here, idleSeconds: 4000 };
  let t = 0;
  for (; t < 60_000 && !b.asleep; t += 200) b.tick(t, away);
  expect(b.asleep).toBe(true);
  b.preview('howl', t);
  expect(b.level).toBe(1);
  for (let i = 0; i < 14; i++) expect(b.tick(t += 200, here).clip?.id).toBe('howl');
});
