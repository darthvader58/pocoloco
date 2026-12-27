import { expect, test } from 'vitest';
import { accelerator, SHORTCUTS, shortcutFor } from '../src/core/shortcuts.ts';
import { startInput } from '../src/main/input.ts';
import { loadClips } from '../src/main/clips.ts';

test('each letter is used once and every trick exists', () => {
  const clips = loadClips('clips', m => { throw new Error(m); });
  expect(new Set(SHORTCUTS.map(s => s.letter)).size).toBe(SHORTCUTS.length);
  for (const s of SHORTCUTS) {
    expect(s.letter).toMatch(/^[A-Z]$/);
    if (s.trick) expect(clips.has(s.trick), s.trick).toBe(true);
  }
  expect(SHORTCUTS.filter(s => !s.trick).map(s => s.action)).toEqual(['come', 'talk', 'relax', 'ball']);
});
test('shortcuts are Control and Option on a Mac, and Alt and Shift elsewhere', () => {
  expect(accelerator('Z', true)).toBe('Control+Alt+Z');
  expect(accelerator('Z', false)).toBe('Alt+Shift+Z');
});

const codes = { A: 30, Z: 44, C: 46 };
const press = (keycode: number, held: object = { ctrlKey: true, altKey: true }) => ({ ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, keycode, ...held });
test('a shortcut is recognised only with exactly Control and Option held', () => {
  expect(shortcutFor(press(44), codes, true)?.trick).toBe('zoomies');
  expect(shortcutFor(press(30), codes, true)).toBeNull();
  expect(shortcutFor(press(44), codes, false)).toBeNull();
  expect(shortcutFor(press(44, { altKey: true, shiftKey: true }), codes, false)?.trick).toBe('zoomies');
  for (const held of [{}, { ctrlKey: true }, { altKey: true }, { ctrlKey: true, altKey: true, metaKey: true }, { ctrlKey: true, altKey: true, shiftKey: true }]) {
    expect(shortcutFor(press(44, held), codes, true)).toBeNull();
  }
});
test('Poco never looks at which key you type', () => {
  const secret = { ctrlKey: false, altKey: false, metaKey: false, shiftKey: true, get keycode(): number { throw new Error('looked at the key'); } };
  expect(shortcutFor(secret, codes, true)).toBeNull();
  expect(shortcutFor({ ...press(0), ctrlKey: false, altKey: false, get keycode(): number { throw new Error('looked at the key'); } }, codes, false)).toBeNull();
});

class FakeHook {
  fns = new Map<string, (e: never) => void>();
  running = false;
  on(name: string, fn: (e: never) => void) { this.fns.set(name, fn); return this; }
  start() { this.running = true; }
  stop() { this.running = false; }
  send(name: string, e: object = {}) { this.fns.get(name)?.({ ...press(44, {}), x: 1, y: 2, ...e } as never); }
}
const listen = async (o: { trusted?: boolean; broken?: boolean } = {}) => {
  const hook = new FakeHook(), heard: string[] = [];
  const input = await startInput({
    mac: true,
    trusted: () => o.trusted ?? true,
    load: async () => { if (o.broken) throw new Error('missing'); return { uIOhook: hook as never, UiohookKey: codes }; },
    on: { key: () => heard.push('key'), click: () => heard.push('click'), shortcut: s => heard.push(s.letter) },
  });
  return { hook, heard, input };
};
test('typing, clicks and shortcuts are heard, and scrolling is not', async () => {
  const { hook, heard, input } = await listen();
  expect(input.status).toBe('on');
  hook.send('keydown'); hook.send('keyup'); hook.send('wheel'); hook.send('mousedown');
  hook.send('keydown', { ctrlKey: true, altKey: true });
  expect(heard).toEqual(['key', 'click', 'Z']);
  expect([...hook.fns.keys()]).not.toContain('wheel');
  input.stop();
  expect(hook.running).toBe(false);
});
test('holding a key down counts once', async () => {
  const { hook, heard } = await listen();
  for (let i = 0; i < 20; i++) hook.send('keydown', { ctrlKey: true, altKey: true });
  hook.send('keyup');
  hook.send('keydown', { ctrlKey: true, altKey: true });
  expect(heard).toEqual(['Z', 'Z']);
});
test('Control, Option and Command, alone or with a letter, are not typing', async () => {
  const { hook, heard } = await listen();
  for (const held of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { ctrlKey: true, altKey: true, shiftKey: true }]) { hook.send('keydown', held); hook.send('keyup'); }
  expect(heard).toEqual([]);
  hook.send('keydown', { shiftKey: true });
  expect(heard).toEqual(['key']);
});
test('without permission nothing is loaded', async () => {
  const { hook, input } = await listen({ trusted: false });
  expect(input.status).toBe('needs-permission');
  expect(hook.running).toBe(false);
});
test('a missing library is not a crash', async () => { expect((await listen({ broken: true })).input.status).toBe('unavailable'); });

test('K stomps on the big keys', () => { expect(SHORTCUTS.find(s => s.letter === 'K')?.trick).toBe('key-stomp'); });
