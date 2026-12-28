import { expect, test } from 'vitest';
import { DEFAULT_LOOK } from '../src/core/look.ts';
import { FLOOR, GRID } from '../src/core/poco.ts';
import { cleanPatch, DEFAULTS, parseSettings, zoom } from '../src/core/settings.ts';

test.each([null, 7, 'x', [], {}, undefined])('%j becomes defaults', raw => {
  expect(parseSettings(raw)).toEqual(DEFAULTS);
});

test('the defaults match the design', () => {
  expect(DEFAULTS).toMatchObject({
    version: 2, scale: 1, volume: 0, calm: false, typing: false, startAtLogin: false,
    relax: { minutes: 2, everyMinutes: 90, breatheIn: 4, breatheOut: 6 },
    stretchEvery: 50, waterEvery: 45, focus: { work: 25, rest: 5, rounds: 4 }, messages: [], note: '', name: '',
    running: { style: 'trot', speed: 1 }, wordsStay: 30,
  });
  expect(DEFAULTS.look).toEqual(DEFAULT_LOOK);
});

test('Poco watches nothing until you choose something', () => {
  const { agents, ...others } = DEFAULTS.watch;
  expect(Object.values(agents)).toEqual(Array(9).fill(false));
  expect(others).toEqual({ commands: false, commandMinutes: 5, load: false, loadPercent: 50, loadMinutes: 10, ignored: [], docker: false, kubernetes: false });
});
test('whoever watched Claude Code with Poco 1.0 still does, and can switch it off', () => {
  const s = parseSettings({ version: 2, claudeCode: true });
  expect(s.watch.agents).toMatchObject({ claude: true, codex: false });
  expect(DEFAULTS.watch.agents.claude).toBe(false);
  const off = cleanPatch({ watch: { agents: { claude: false } } }, s);
  expect(off.watch.agents.claude).toBe(false);
  expect(parseSettings({ ...JSON.parse(JSON.stringify(off)), claudeCode: true }).watch.agents.claude).toBe(false);
});
test('changing one thing that Poco watches keeps the others', () => {
  const s = cleanPatch({ watch: { agents: { codex: true }, commandMinutes: 0 } }, cleanPatch({ watch: { commands: true, commandMinutes: 30, agents: { grok: true } } }, DEFAULTS));
  expect(s.watch).toMatchObject({ commands: true, commandMinutes: 30, agents: { codex: true, grok: true, claude: false } });
});
test('the list of programs without warnings only holds names, each one once', () => {
  const ignored = (list: unknown) => cleanPatch({ watch: { ignored: list } }, DEFAULTS).watch.ignored;
  expect(ignored(['Xcode', ' Xcode ', 'make', '', 7, null, 'x'.repeat(500)])).toEqual(['Xcode', 'make', 'x'.repeat(100)]);
  expect(ignored('Xcode')).toEqual([]);
  expect(ignored(Array.from({ length: 80 }, (_, i) => `p${i}`))).toHaveLength(50);
  const s = cleanPatch({ watch: { ignored: ['Xcode'], loadPercent: 500 } }, DEFAULTS);
  expect(cleanPatch({ watch: { load: true } }, s).watch).toMatchObject({ load: true, loadPercent: 50, ignored: ['Xcode'] });
  expect(DEFAULTS.watch.ignored).toEqual([]);
});

test('how Poco runs can be changed one thing at a time, within limits', () => {
  const s = cleanPatch({ running: { style: 'gallop' } }, cleanPatch({ running: { speed: 0.6 } }, DEFAULTS));
  expect(s.running).toEqual({ style: 'gallop', speed: 0.6 });
  for (const running of [{ style: 'moonwalk' }, { speed: 0 }, { speed: 50 }, { speed: 'fast' }, 7, null]) expect(cleanPatch({ running }, s).running).toEqual(s.running);
  expect(parseSettings({ name: 'Mina' }).running).toEqual(DEFAULTS.running);
});

test('how long words stay can be changed, within limits', () => {
  const s = cleanPatch({ wordsStay: 60 }, DEFAULTS);
  expect(s.wordsStay).toBe(60);
  for (const wordsStay of [0, 4, 121, -30, 'long', null]) expect(cleanPatch({ wordsStay }, s).wordsStay).toBe(60);
  expect(parseSettings({ name: 'Mina' }).wordsStay).toBe(30);
});

test('good settings come back unchanged', () => {
  const s = {
    ...DEFAULTS, name: 'Mina', scale: 3, home: { x: -200, y: 40 },
    look: { ...DEFAULT_LOOK, ink: 'inverted', marking: 'socks', tail: { speed: 2, width: 0.5, shape: 'curl', style: 'helicopter', followMood: false } },
    animations: { howl: { on: false, often: 'rare' } }, running: { style: 'prance', speed: 1.7 }, wordsStay: 45,
    messages: [{ id: 'a', text: 'Call नानी 💛', at: '18:30', daily: true }],
  };
  expect(parseSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
});

test('one bad field does not lose the others', () => {
  const s = parseSettings({ name: 'Mina', scale: 99, volume: 'loud', look: { body: 'red; }', ears: '#112233', tail: { speed: 1e9, width: 0 } } });
  expect(s.name).toBe('Mina');
  expect(s.scale).toBe(1);
  expect(s.volume).toBe(0);
  expect(s.look.body).toBe(DEFAULT_LOOK.body);
  expect(s.look.ears).toBe('#112233');
  expect(s.look.tail).toMatchObject({ speed: 1, width: 0 });
});

test.each([[NaN], [Infinity], ['5'], [null], [-1], [481]])('waterEvery %j falls back to 45', v => {
  expect(parseSettings({ waterEvery: v }).waterEvery).toBe(45);
});

test('zero is a real choice and means off', () => {
  expect(parseSettings({ waterEvery: 0, stretchEvery: 0, relax: { everyMinutes: 0 } })).toMatchObject({ waterEvery: 0, stretchEvery: 0, relax: { everyMinutes: 0 } });
});

test('text is cut to length without splitting an emoji', () => {
  const note = parseSettings({ note: '💛'.repeat(300) }).note;
  expect([...note]).toHaveLength(140);
  expect(note.endsWith('💛')).toBe(true);
});

test('bad messages are dropped and good ones stay', () => {
  const s = parseSettings({ messages: [
    { id: 'a', text: 'ok', at: '07:05', daily: false }, { id: 'b', text: 'no such time', at: '25:00', daily: false },
    { id: 'c', text: '   ', at: '08:00', daily: false }, 'junk', null,
  ] });
  expect(s.messages.map(m => m.id)).toEqual(['a']);
});

test('at most 50 messages are kept', () => {
  const messages = Array.from({ length: 80 }, (_, i) => ({ id: `m${i}`, text: 'x', at: '08:00', daily: true }));
  expect(parseSettings({ messages }).messages).toHaveLength(50);
});

test('changing the result never changes the defaults', () => {
  const s = parseSettings({});
  s.look.tail.speed = 0;
  s.messages.push({ id: 'x', text: 'x', at: '08:00', daily: true });
  expect(parseSettings({})).toEqual(DEFAULTS);
  expect(DEFAULTS.look.tail.speed).toBe(1);
});

test('a patch changes only what it mentions', () => {
  const now = parseSettings({ name: 'Mina', look: { ears: '#112233' } });
  const next = cleanPatch({ look: { tail: { speed: 0.5 } } }, now);
  expect(next).toEqual({ ...now, look: { ...now.look, tail: { ...now.look.tail, speed: 0.5 } } });
});

test('a bad value in a patch keeps the current one, not the default', () => {
  const now = parseSettings({ name: 'Mina', scale: 2 });
  expect(cleanPatch({ scale: 'huge', unknown: 1 }, now)).toEqual(now);
});

test('a patch can turn animations off, back on, and clear lists', () => {
  const off = cleanPatch({ animations: { howl: { on: false, often: 'normal' } } }, parseSettings({ messages: [{ id: 'a', text: 'x', at: '08:00', daily: true }] }));
  expect(off.animations).toEqual({ howl: { on: false, often: 'normal' } });
  const more = cleanPatch({ animations: { dig: { on: true, often: 'often' } }, messages: [] }, off);
  expect(more.animations).toEqual({ howl: { on: false, often: 'normal' }, dig: { on: true, often: 'often' } });
  expect(more.messages).toEqual([]);
});

test('a patch cannot reach object internals', () => {
  const now = parseSettings({});
  const next = cleanPatch(JSON.parse('{"__proto__":{"evil":1},"animations":{"__proto__":{"on":false,"often":"rare"}},"look":{"__proto__":{"evil":1}}}'), now);
  expect(next).toEqual(now);
  expect(({} as Record<string, unknown>)['evil']).toBeUndefined();
  expect((next.animations as Record<string, unknown>)['on']).toBeUndefined();
});

test('Poco is small unless asked otherwise, and only comes in crisp sizes', () => {
  expect(DEFAULTS.scale).toBe(1);
  for (const scale of [1, 2, 3]) expect(parseSettings({ scale }).scale).toBe(scale);
  for (const scale of [0, 1.5, 4, -1]) expect(parseSettings({ scale }).scale).toBe(1);
});

test('the three sizes are 50, 100 and 150 screen pixels', () => {
  ([1, 2, 3] as const).forEach(size => expect(GRID * zoom(size)).toBeCloseTo(50 * size));
});

test('Poco keeps standing in the same place after the update that made Poco smaller', () => {
  const feet = (home: { x: number; y: number }, size: number) => [home.x + size / 2, home.y + ((FLOOR + 1) / GRID) * size];
  for (const scale of [1, 2, 3] as const) {
    const old = { x: 1274, y: 729 }, now = parseSettings({ version: 1, scale, home: old });
    expect(now.version).toBe(2);
    feet(now.home!, 50 * scale).forEach((v, i) => expect(v).toBeCloseTo(feet(old, 96 * scale)[i]!));
    expect(parseSettings(now).home).toEqual(now.home);
    expect(cleanPatch({ home: old }, now).home).toEqual(old);
  }
  expect(parseSettings({ version: 1, home: null }).home).toBe(null);
});

test('a flood of bad messages does not hold Poco up', () => {
  const long = 'x'.repeat(2_000_000), holes: unknown[] = [];
  holes.length = 100_000_000;
  const from = performance.now();
  expect(parseSettings({ messages: Array(100).fill({ text: long }) }).messages).toEqual([]);
  expect(parseSettings({ messages: holes }).messages).toEqual([]);
  expect(parseSettings({ watch: { ignored: Array(100).fill(long) } }).watch.ignored).toEqual(['x'.repeat(100)]);
  expect(performance.now() - from).toBeLessThan(300);
});
