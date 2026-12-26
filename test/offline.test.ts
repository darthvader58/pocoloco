import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { isAllowedUrl } from '../src/main/offline.ts';

test.each(['file:///Applications/Pocoloco.app/x.html', 'devtools://devtools/bundled/x.html'])('%s is allowed', url => {
  expect(isAllowedUrl(url)).toBe(true);
});

test.each(['https://a.com', 'http://127.0.0.1:80', 'ws://a.com', 'wss://a.com', 'ftp://a.com', 'data:text/html,x', 'FILE.com', '', 'https://a.com/file:///'])(
  '%j is blocked', url => { expect(isAllowedUrl(url)).toBe(false); });

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(f => /\.(ts|html|css)$/.test(f));

test.each(files)('src/%s contains nothing that could go online', file => {
  const text = readFileSync(join('src', file), 'utf8');
  for (const banned of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'autoUpdater', 'node:http', 'node:https', 'node:net', 'node:dgram', 'node:tls']) {
    expect(text).not.toContain(banned);
  }
});

test.each(files.filter(f => f.endsWith('.html')))('src/%s forbids everything but its own files', file => {
  expect(readFileSync(join('src', file), 'utf8')).toContain(
    `content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'"`);
});

test('there is at least one page to check', () => { expect(files.some(f => f.endsWith('.html'))).toBe(true); });
