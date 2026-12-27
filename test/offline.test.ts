import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { askSocket, isLocalSocket } from '../src/main/localSocket.ts';
import { isAllowedUrl } from '../src/main/offline.ts';

test.each(['file:///Applications/Pocoloco.app/x.html', 'devtools://devtools/bundled/x.html'])('%s is allowed', url => {
  expect(isAllowedUrl(url)).toBe(true);
});

test.each(['https://a.com', 'http://127.0.0.1:80', 'ws://a.com', 'wss://a.com', 'ftp://a.com', 'data:text/html,x', 'FILE.com', '', 'https://a.com/file:///'])(
  '%j is blocked', url => { expect(isAllowedUrl(url)).toBe(false); });

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(f => /\.(ts|html|css)$/.test(f));

/** Docker listens on a file or a pipe of this computer. Only this file may knock there. */
const KNOCKS = join('main', 'localSocket.ts');
test.each(files)('src/%s contains nothing that could go online', file => {
  const whole = readFileSync(join('src', file), 'utf8'), text = file === KNOCKS ? whole.replace("from 'node:http'", '') : whole;
  for (const banned of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'autoUpdater', 'node:http', 'node:https', 'node:net', 'node:dgram', 'node:tls']) {
    expect(text).not.toContain(banned);
  }
});

test.each(['/var/run/docker.sock', '/Users/me/.docker/run/docker.sock', '//./pipe/docker_engine', '\\\\.\\pipe\\docker_engine'])('%s is on this computer', path => { expect(isLocalSocket(path)).toBe(true); });
test.each(['', 'docker.sock', 'example.com', '//server/pipe/docker_engine', '\\\\server\\pipe\\docker_engine', '//./pipe/../../server/x', '//server/share/x', 'C:\\docker.sock', 'http://127.0.0.1'])('%j is not, or nobody knows', path => {
  expect(isLocalSocket(path)).toBe(false);
  expect(() => askSocket(path, '/events', () => {})).toThrow('not on this computer');
});
test('the one file that knocks does so in one place, after that check', () => {
  const text = readFileSync(join('src', KNOCKS), 'utf8');
  expect(text.match(/\brequest\(/g)).toHaveLength(1);
  expect(text.indexOf('if (!isLocalSocket(socketPath)) throw')).toBeGreaterThan(0);
  expect(text.indexOf('if (!isLocalSocket(socketPath)) throw')).toBeLessThan(text.indexOf('request({ socketPath, path,'));
});

test.each(files.filter(f => f.endsWith('.html')))('src/%s forbids everything but its own files', file => {
  expect(readFileSync(join('src', file), 'utf8')).toContain(
    `content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'"`);
});

test('there is at least one page to check', () => { expect(files.some(f => f.endsWith('.html'))).toBe(true); });
