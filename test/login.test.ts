import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { startAtLogin } from '../src/main/login.ts';

const setup = (platform: NodeJS.Platform, packaged = true) => {
  const config = mkdtempSync(join(tmpdir(), 'poco-login-')), system = vi.fn();
  return { system, file: join(config, 'autostart', 'pocoloco.desktop'), set: (on: boolean) => startAtLogin(on, { platform, packaged, config, program: '/opt/My Apps/pocoloco', system }) };
};

test.each(['darwin', 'win32'] as const)('on %s the system keeps the list', platform => {
  const { set, system } = setup(platform);
  set(true);
  set(false);
  expect(system.mock.calls).toEqual([[true], [false]]);
});
test('on Linux a small file starts Poco, and goes away again', () => {
  const { set, file, system } = setup('linux');
  set(true);
  const text = readFileSync(file, 'utf8');
  expect(text).toContain('[Desktop Entry]\n');
  expect(text).toContain('Exec="/opt/My Apps/pocoloco" --ozone-platform=x11\n');
  set(false);
  expect(existsSync(file)).toBe(false);
  expect(() => set(false)).not.toThrow();
  expect(system).not.toHaveBeenCalled();
});
test.each(['darwin', 'win32', 'linux'] as const)('a copy run from its source code never starts at login (%s)', platform => {
  const { set, file, system } = setup(platform, false);
  set(true);
  expect(system).not.toHaveBeenCalled();
  expect(existsSync(file)).toBe(false);
});
