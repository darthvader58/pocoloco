import { expect, test, vi } from 'vitest';
import { parseSettings } from '../src/core/settings.ts';

const system = vi.hoisted(() => ({ hook: { stop: vi.fn() }, registered: new Set<string>(), ready: [] as (() => void)[] }));
vi.mock('electron', () => ({
  globalShortcut: { register: (a: string) => system.registered.add(a), unregisterAll: () => system.registered.clear() },
  systemPreferences: { isTrustedAccessibilityClient: () => true },
}));
vi.mock('../src/main/input.ts', () => ({
  startInput: () => new Promise(done => system.ready.push(() => done({ status: 'on', stop: system.hook.stop }))),
}));
const { Keys } = await import('../src/main/keys.ts');

test('switching shared keys off while they are still starting really switches them off', async () => {
  let typing = true;
  const heard: boolean[] = [];
  const keys = new Keys({ settings: () => parseSettings({ typing }), run: () => {}, key: () => {}, wheel: () => {}, click: () => {}, changed: on => heard.push(on) });
  const starting = keys.update();
  typing = false;
  void keys.update();
  system.ready[0]!();
  await starting;
  await vi.waitFor(() => expect(keys.listening).toBe(false));
  expect(system.hook.stop).toHaveBeenCalledOnce();
  expect(system.registered.size).toBe(16);
  expect(heard.at(-1)).toBe(false);
});
