import { expect, test } from 'vitest';
import { Reminders, type Due } from '../src/core/reminders.ts';
import { parseSettings, type Settings } from '../src/core/settings.ts';

const MIN = 60_000, DAY = 1440 * MIN;
const T = (time: string, day = 0): number => { const [h, m] = time.split(':').map(Number); return new Date(2026, 0, 5 + day, h, m).getTime(); };
const at = (time: string, text: string, daily = true) => ({ id: text.replace(/\W/g, '-'), text, at: time, daily });
const OFF = { stretchEvery: 0, waterEvery: 0, relax: { minutes: 2, everyMinutes: 0, breatheIn: 4, breatheOut: 6 } };
const make = (changes: object, now: number) => {
  let settings: Settings = parseSettings(changes);
  const r = new Reminders({ settings: () => settings, now });
  return { r, change: (more: object) => { settings = parseSettings({ ...settings, ...more }); } };
};
const run = (r: Reminders, from: number, ms: number): { at: number; due: Due }[] => {
  const out: { at: number; due: Due }[] = [];
  for (let t = from; t <= from + ms; t += MIN) for (const due of r.tick(t)) out.push({ at: t, due });
  return out;
};

test('Poco tells you to rest, stretch and drink, out of the box', () => {
  const { r } = make({}, T('09:00')), said = run(r, T('09:00'), 180 * MIN);
  expect(new Set(said.map(s => s.due.kind))).toEqual(new Set(['relax', 'stretch', 'water']));
  expect(said.find(s => s.due.kind === 'relax')!.at).toBe(T('10:30'));
  for (const s of said) expect(s.due.text.length).toBeGreaterThan(10);
});
test('the words change from time to time', () => {
  const { r } = make({ ...OFF, waterEvery: 45 }, T('09:00'));
  expect(new Set(run(r, T('09:00'), 300 * MIN).map(s => s.due.text)).size).toBeGreaterThan(2);
});
test('nine hours asleep does not pile up reminders', () => {
  const { r } = make({ stretchEvery: 50, waterEvery: 45, messages: [at('02:00', 'A'), at('03:00', 'B')] }, T('23:00'));
  r.tick(T('23:01'));
  expect(r.wake(T('08:00', 1))).toEqual([{ kind: 'message', id: 'A', text: 'While you were away: A' }, { kind: 'message', id: 'B', text: 'While you were away: B' }]);
  expect(r.tick(T('08:01', 1))).toEqual([]);
});
test('a long gap between ticks counts as waking up', () => {
  const { r } = make({ messages: [at('02:00', 'A')] }, T('23:00'));
  r.tick(T('23:01'));
  expect(r.tick(T('08:00', 1))).toEqual([{ kind: 'message', id: 'A', text: 'While you were away: A' }]);
});
test('a one-time message fires once and a daily one fires every day', () => {
  const { r } = make({ ...OFF, messages: [at('10:00', 'daily'), at('11:00', 'once', false)] }, T('09:00'));
  const said = run(r, T('09:00'), 3 * DAY).map(s => s.due.text);
  expect(said.filter(t => t === 'daily')).toHaveLength(3);
  expect(said.filter(t => t === 'once')).toHaveLength(1);
});
test('0 minutes means off', () => { expect(run(make(OFF, T('09:00')).r, T('09:00'), DAY)).toEqual([]); });
test('shortening an interval applies from now', () => {
  const { r, change } = make({ ...OFF, stretchEvery: 120 }, T('09:00'));
  expect(run(r, T('09:00'), 60 * MIN)).toEqual([]);
  change({ stretchEvery: 10 });
  expect(run(r, T('10:01'), 30 * MIN)[0]!.at).toBe(T('10:11'));
});
test('time away counts as a break, so the clock starts again when you return', () => {
  const { r } = make({ ...OFF, stretchEvery: 50 }, T('09:00'));
  run(r, T('09:00'), 40 * MIN);
  for (let t = T('09:41'); t <= T('10:00'); t += MIN) { r.away(t); expect(r.tick(t)).toEqual([]); }
  expect(run(r, T('10:01'), 60 * MIN)[0]!.at).toBe(T('10:50'));
});
test('your name comes first when Poco knows it', () => {
  const { r } = make({ ...OFF, waterEvery: 45, name: 'Mina' }, T('09:00'));
  expect(run(r, T('09:00'), 50 * MIN)[0]!.due.text).toMatch(/^Mina, [a-z]/);
});
test('focus runs work, rest and stops after the last round', () => {
  const { r } = make({ focus: { work: 25, rest: 5, rounds: 2 } }, T('09:00'));
  expect(r.focus(T('09:00'))).toBeNull();
  r.startFocus(T('09:00'));
  expect(['09:01', '09:26', '09:31', '09:56', '10:01'].map(t => r.focus(T(t))?.phase ?? null)).toEqual(['work', 'rest', 'work', 'rest', null]);
  expect(r.focus(T('09:31'))).toMatchObject({ left: 24 * MIN, round: 2 });
  r.stopFocus();
  expect(r.focus(T('09:01'))).toBeNull();
});
test('Poco keeps quiet while you focus, except for your own messages', () => {
  const { r } = make({ stretchEvery: 10, waterEvery: 10, focus: { work: 60, rest: 5, rounds: 1 }, messages: [at('09:30', 'Call home')] }, T('09:00'));
  r.startFocus(T('09:00'));
  expect(run(r, T('09:00'), 59 * MIN).map(s => s.due.text)).toEqual(['Call home']);
});
test('breath follows the chosen pace', () => {
  const { r } = make({}, 0);
  expect(r.breath(0)).toBeNull();
  r.startRelax(0);
  expect(r.breath(0)).toBeCloseTo(0);
  expect(r.breath(2000)).toBeCloseTo(0.5);
  expect(r.breath(4000)).toBeCloseTo(1);
  expect(r.breath(10_000)).toBeCloseTo(0);
  expect(r.breath(2 * MIN - 1)).not.toBeNull();
  expect(r.breath(2 * MIN)).toBeNull();
});
test('relaxing together starts the break clock again, also when it is cut short', () => {
  const { r } = make({ ...OFF, relax: { minutes: 10, everyMinutes: 30, breatheIn: 4, breatheOut: 6 } }, T('09:00'));
  expect(run(r, T('09:00'), 25 * MIN)).toEqual([]);
  r.startRelax(T('09:25'));
  expect(run(r, T('09:26'), 38 * MIN)).toEqual([]);
  expect(run(r, T('10:05'), 10 * MIN)).toHaveLength(1);
  r.startRelax(T('10:20'));
  r.stopRelax(T('10:22'));
  expect(run(r, T('10:22'), 60 * MIN)[0]!.at).toBe(T('10:52'));
});
test('a name of only spaces is no name', () => {
  const { r } = make({ ...OFF, waterEvery: 5, name: '   ' }, T('09:00'));
  expect(run(r, T('09:00'), 6 * MIN)[0]!.due.text).toMatch(/^[A-Z]/);
});

test('messages from while Poco was not running arrive at the next start', () => {
  const settings = parseSettings({ ...OFF, messages: [at('15:00', 'Call the dentist', false), at('14:00', 'Seen before')] });
  const late = new Reminders({ settings: () => settings, now: T('15:05'), since: T('14:58') });
  expect(late.tick(T('15:05'))).toEqual([{ kind: 'message', id: 'Call-the-dentist', text: 'While you were away: Call the dentist' }]);
  expect(late.tick(T('15:06'))).toEqual([]);
  const quick = new Reminders({ settings: () => settings, now: T('15:00'), since: T('15:00') - 5000 });
  expect(quick.tick(T('15:00') + 1000).map(d => d.text)).toEqual(['Call the dentist']);
});
test('a first start, or a clock that went back, brings no old messages', () => {
  const settings = parseSettings({ ...OFF, messages: [at('15:00', 'A')] });
  for (const since of [null, T('15:00', 3)]) expect(new Reminders({ settings: () => settings, now: T('15:05'), since }).tick(T('15:06'))).toEqual([]);
});
