import { expect, test } from 'vitest';
import { needsX11 } from '../src/main/x11.ts';

const wayland = { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' };

test('on a Wayland desktop Poco has to start again through X11', () => {
  expect(needsX11('linux', wayland, false)).toBe(true);
});
test.each([
  ['the switch is already there', 'linux', wayland, true],
  ['the desktop runs on X11', 'linux', { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }, false],
  ['there is no X11 to use', 'linux', { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' }, false],
  ['this is a Mac', 'darwin', wayland, false],
  ['this is Windows', 'win32', {}, false],
] as const)('not when %s', (_why, platform, env, has) => {
  expect(needsX11(platform, env, has)).toBe(false);
});
