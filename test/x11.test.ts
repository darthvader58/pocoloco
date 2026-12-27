import { expect, test } from 'vitest';
import { needsX11, RESTARTED, X11 } from '../src/main/x11.ts';

const wayland = { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' };

test('on a Wayland desktop Poco has to start again through X11', () => {
  expect(needsX11('linux', wayland, ['/opt/Pocoloco/pocoloco'])).toBe(true);
  expect(needsX11('linux', wayland, ['/opt/Pocoloco/pocoloco', '--no-sandbox'])).toBe(true);
});
test.each([
  ['the switch is already there', 'linux', wayland, ['poco', X11]],
  ['you chose Wayland yourself', 'linux', wayland, ['poco', '--ozone-platform=wayland']],
  ['Poco has already started again', 'linux', { ...wayland, ...RESTARTED }, ['poco']],
  ['the desktop runs on X11', 'linux', { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }, ['poco']],
  ['there is no X11 to use', 'linux', { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' }, ['poco']],
  ['this is a Mac', 'darwin', wayland, ['poco']],
  ['this is Windows', 'win32', {}, ['poco']],
] as const)('not when %s', (_why, platform, env, argv) => {
  expect(needsX11(platform, env, argv)).toBe(false);
});
