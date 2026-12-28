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

/** Reads the Exec line the way a desktop does: first the escapes of the file, then the quotes, then the percent signs. */
const started = (entry: string): string | undefined => {
  const exec = /^Exec=(.*)$/m.exec(entry)?.[1]?.replace(/\\([sntr\\])/g, (_, c: string) => ({ s: ' ', n: '\n', t: '\t', r: '\r' })[c] ?? c);
  return /^"((?:[^"\\`$]|\\["\\`$])*)" --ozone-platform=x11$/.exec(exec ?? '')?.[1]?.replace(/\\(.)/gs, '$1').replace(/%(.)/gs, (_, c: string) => (c === '%' ? c : ''));
};
test.each(['/opt/poco', '/a b/"poco"', '/a/$HOME `id`', '/a\\b\\n', '/100%/%u', '/a\nExec=evil', '/a\r\n\tb'])('on Linux %j starts at login, and nothing else', program => {
  const config = mkdtempSync(join(tmpdir(), 'poco-login-'));
  startAtLogin(true, { platform: 'linux', packaged: true, config, program, system: () => {} });
  const text = readFileSync(join(config, 'autostart', 'pocoloco.desktop'), 'utf8');
  expect(text.trimEnd().split(/[\r\n]+/).map(line => line.split('=')[0])).toEqual(['[Desktop Entry]', 'Type', 'Name', 'Exec', 'X-GNOME-Autostart-enabled']);
  expect(started(text)).toBe(program);
});
