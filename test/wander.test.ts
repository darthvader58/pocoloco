import { expect, test } from 'vitest';
import { parseSettings } from '../src/core/settings.ts';
import { LINES, Wander } from '../src/core/wander.ts';

const MIN = 60_000;
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const free = { busy: false, idleSeconds: 0, hour: 12 };
const run = (settings: object, minutes: number, around = free) => {
  const w = new Wander({ settings: () => parseSettings(settings), random: dice(7), now: 0 }), out: { at: number; where: string; text: string }[] = [];
  for (let t = 0; t < minutes * MIN; t += 1000) { const trip = w.tick(t, around); if (trip) out.push({ at: t, ...trip }); }
  return out;
};

test('Poco first comes by within a minute and a half, then every 3 to 6 minutes', () => {
  const trips = run({}, 60);
  expect(trips[0]!.at).toBeLessThanOrEqual(1.5 * MIN);
  for (let i = 1; i < trips.length; i++) {
    expect(trips[i]!.at - trips[i - 1]!.at).toBeGreaterThanOrEqual(3 * MIN);
    expect(trips[i]!.at - trips[i - 1]!.at).toBeLessThanOrEqual(6 * MIN + 1000);
  }
});
test('Poco goes to you and to other places, and does not repeat a line right away', () => {
  const trips = run({}, 300);
  expect(new Set(trips.map(t => t.where))).toEqual(new Set(['you', 'anywhere']));
  trips.forEach((t, i) => { if (i) expect(t.text).not.toBe(trips[i - 1]!.text); });
  expect(new Set(trips.map(t => t.text)).size).toBeGreaterThan(10);
});
test('Poco stays put in calm mode, when told not to talk, when you are away, and when busy', () => {
  expect(run({ calm: true }, 60)).toEqual([]);
  expect(run({ talk: false }, 60)).toEqual([]);
  expect(run({}, 60, { ...free, idleSeconds: 120 })).toEqual([]);
  expect(run({}, 60, { ...free, busy: true })).toEqual([]);
});
test('late at night Poco sometimes mentions bed', () => {
  expect(run({}, 300, { ...free, hour: 1 }).some(t => /bed|sleep|late/i.test(t.text))).toBe(true);
  expect(run({}, 300).some(t => /bed soon|late/i.test(t.text))).toBe(false);
});
test('every line fits in the bubble', () => { for (const line of LINES) expect(line.length).toBeLessThanOrEqual(80); });
