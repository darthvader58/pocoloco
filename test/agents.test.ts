import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { Agents } from '../src/core/agents.ts';
import { AgentWatch } from '../src/main/agentWatch.ts';

const MIN = 60_000;

test('one session finishing does not hide another still working', () => {
  const a = new Agents();
  a.report('1', 'working', 0); a.report('2', 'working', 0); a.report('1', 'done', 5);
  expect(a.takeDone()).toBe(true);
  expect(a.takeDone()).toBe(false);
  expect(a.current(6)).toBe('working');
});
test('a crashed session is forgotten', () => {
  const a = new Agents();
  a.report('1', 'working', 0);
  expect(a.current(30 * MIN - 1)).toBe('working');
  expect(a.current(30 * MIN + 1)).toBeNull();
});
test('a question counts for half a minute, because nothing tells Poco that you answered it', () => {
  const a = new Agents();
  a.report('1', 'working', 0); a.report('2', 'needs-you', MIN);
  expect(a.takeAsk()).toBe(true);
  expect(a.takeAsk()).toBe(false);
  expect(a.current(MIN + 1000)).toBe('needs-you');
  expect(a.current(MIN + 31_000)).toBe('working');
  a.report('2', 'needs-you', 2 * MIN);
  expect(a.takeAsk()).toBe(true);
});
test('a session that ended is gone', () => {
  const a = new Agents();
  a.report('1', 'needs-you', 0); a.report('1', 'ended', 5);
  expect(a.current(6)).toBeNull();
  expect(a.takeDone()).toBe(false);
});

const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'poco-agents-')), now = Date.now();
  return { dir, now, put: (name: string, text: string, at = now) => { writeFileSync(join(dir, name), text); utimesSync(join(dir, name), at / 1000, at / 1000); } };
};
test('states are read from the folder, each change once', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  w.read(now);
  put('abc-1', 'working\n');
  w.read(now);
  expect(w.agents.current(now)).toBe('working');
  put('abc-1', 'done\r\n', now + 1000);
  w.read(now + 1000); w.read(now + 2000);
  expect(w.agents.takeDone()).toBe(true);
  w.read(now + 3000);
  expect(w.agents.takeDone()).toBe(false);
});
test('what finished before Poco started is not celebrated, and old or ended files are cleaned up', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  put('early', 'done', now - 1000); put('old', 'working', now - 3 * 24 * 60 * MIN); put('over', 'ended');
  w.read(now);
  expect(w.agents.takeDone()).toBe(false);
  expect(w.agents.current(now)).toBeNull();
  expect(readdirSync(dir)).toEqual(['early']);
});
test('anything unexpected in the folder is ignored', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  put('abc', 'working hard'); put('x.txt', 'working'); put('big', 'working'.repeat(1000));
  w.read(now);
  expect(w.agents.current(now)).toBeNull();
  expect(readdirSync(dir).sort()).toEqual(['abc', 'big', 'x.txt']);
  expect(() => new AgentWatch(join(dir, 'missing')).read(now)).not.toThrow();
});
