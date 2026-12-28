import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { agentOf, Agents } from '../src/core/agents.ts';
import { AgentWatch } from '../src/main/agentWatch.ts';

const MIN = 60_000, all = () => true;
const texts = (a: Agents) => a.takeNews().map(n => n.text);

test('one session finishing does not hide another still working', () => {
  const a = new Agents();
  a.report('claude.1', 'working', 0); a.report('claude.2', 'working', 0); a.report('claude.1', 'done', 5);
  expect(a.takeNews()).toEqual([{ id: 'claude.1', mood: 'done', text: 'Claude is done!' }]);
  expect(a.takeNews()).toEqual([]);
  expect(a.current(6)).toBe('working');
});
test('Poco says which agent it was', () => {
  const a = new Agents();
  a.report('codex.1', 'done', 0); a.report('opencode.ses_1', 'failed', 0); a.report('gemini.1', 'needs-you', 0); a.report('warp.1', 'done', 0);
  expect(a.takeNews().map(n => [n.mood, n.text])).toEqual([
    ['done', 'Codex is done!'], ['trouble', 'OpenCode ran into a problem.'], ['question', 'Gemini is asking you something.'], ['done', 'Warp is done!'],
  ]);
});
test('a crashed session is forgotten', () => {
  const a = new Agents();
  a.report('claude.1', 'working', 0);
  expect(a.current(30 * MIN - 1)).toBe('working');
  expect(a.current(30 * MIN + 1)).toBeNull();
});
test('a question counts for half a minute, because nothing tells Poco that you answered it', () => {
  const a = new Agents();
  a.report('claude.1', 'working', 0); a.report('claude.2', 'needs-you', MIN);
  expect(texts(a)).toEqual(['Claude is asking you something.']);
  expect(texts(a)).toEqual([]);
  expect(a.current(MIN + 1000)).toBe('needs-you');
  expect(a.current(MIN + 31_000)).toBe('working');
  a.report('claude.2', 'needs-you', 2 * MIN);
  expect(texts(a)).toEqual(['Claude is asking you something.']);
});
test('an agent that is done and only waits for its next task asks nothing', () => {
  const a = new Agents();
  a.report('grok.1', 'working', 0); a.report('grok.1', 'done', 5); a.report('grok.1', 'needs-you', 60_000);
  expect(texts(a)).toEqual(['Grok is done!']);
  expect(a.current(60_001)).toBeNull();
});
test('a tool that never says that it works can still ask after it was done', () => {
  const a = new Agents();
  a.report('warp.1', 'done', 0); a.report('warp.1', 'needs-you', 5);
  expect(texts(a)).toEqual(['Warp is asking you something.']);
});
test('a question that was answered before Poco could tell you is no news', () => {
  const a = new Agents();
  a.report('codex.1', 'needs-you', 0); a.report('codex.1', 'working', 5);
  expect(texts(a)).toEqual([]);
});
test('a session that ended is gone', () => {
  const a = new Agents();
  a.report('claude.1', 'needs-you', 0); a.report('claude.1', 'ended', 5);
  expect(a.current(6)).toBeNull();
  expect(texts(a)).toEqual([]);
});
test('ending right after the last answer does not swallow the good news', () => {
  const a = new Agents();
  a.report('codex.1', 'done', 0); a.report('codex.1', 'ended', 5);
  expect(texts(a)).toEqual(['Codex is done!']);
});
test('a file belongs to the agent in its name, and older ones without a name to Claude', () => {
  expect(agentOf('codex.019a-b')).toBe('codex');
  expect(agentOf('019a-b')).toBe('claude');
  expect(agentOf('warp.1')).toBe('other');
  for (const name of ['a b', '../x', 'x.y.z', '.hidden', 'UPPER.1', '']) expect(agentOf(name), name).toBeNull();
});

const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'poco-agents-')), now = Date.now();
  return { dir, now, put: (name: string, text: string | Buffer, at = now) => { writeFileSync(join(dir, name), text); utimesSync(join(dir, name), at / 1000, at / 1000); } };
};
test('states are read from the folder, each change once', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  w.read(now, all);
  put('abc-1', 'working\n');
  w.read(now, all);
  expect(w.agents.current(now)).toBe('working');
  put('abc-1', 'done\r\n', now + 1000);
  w.read(now + 1000, all); w.read(now + 2000, all);
  expect(texts(w.agents)).toEqual(['Claude is done!']);
  w.read(now + 3000, all);
  expect(texts(w.agents)).toEqual([]);
});
test('Windows PowerShell writes words in its own way', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  w.read(now, all);
  put('warp.1', Buffer.from('\ufeffdone\r\n', 'utf16le'));
  w.read(now, all);
  expect(texts(w.agents)).toEqual(['Warp is done!']);
});
test('what finished before Poco started is not celebrated, and old or ended files are cleaned up', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  put('early', 'done', now - 1000); put('old', 'working', now - 3 * 24 * 60 * MIN); put('over', 'ended');
  w.read(now, all);
  expect(texts(w.agents)).toEqual([]);
  expect(w.agents.current(now)).toBeNull();
  expect(readdirSync(dir)).toEqual(['early']);
});
test('a session that changes from the hooks of Poco 1.0 to the new ones stays one session', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  w.read(now, all);
  put('abc-1', 'needs-you');
  w.read(now, all);
  expect(texts(w.agents)).toEqual(['Claude is asking you something.']);
  put('claude.abc-1', 'done', now + 1000);
  w.read(now + 1000, all);
  expect(texts(w.agents)).toEqual(['Claude is done!']);
  expect(w.agents.current(now + 1000)).toBeNull();
  expect(readdirSync(dir)).toEqual(['claude.abc-1']);
});
test('a note that Poco 1.0 left behind is not told again after a start', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  put('abc-1', 'needs-you', now - 2000); put('claude.abc-1', 'done', now - 1000); put('abc-2', 'working', now - 1000);
  w.read(now, all);
  expect(texts(w.agents)).toEqual([]);
  expect(readdirSync(dir).sort()).toEqual(['abc-2', 'claude.abc-1']);
  put('claude.abc-2', 'ended', now + 1000);
  w.read(now + 1000, all);
  expect(w.agents.current(now + 1000)).toBeNull();
  expect(readdirSync(dir)).toEqual(['claude.abc-1']);
});
test('an agent that is switched off is not looked at, and its old news stay old when it is switched on', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  let on = ['claude'];
  const asked = (id: string) => on.includes(id);
  w.read(now, asked);
  put('codex.1', 'done'); put('codex.2', 'ended'); put('claude.1', 'working');
  w.read(now, asked);
  expect(texts(w.agents)).toEqual([]);
  expect(readdirSync(dir).sort()).toEqual(['claude.1', 'codex.1', 'codex.2']);
  on = ['codex'];
  w.read(now, asked);
  expect(texts(w.agents)).toEqual([]);
  expect(w.agents.current(now)).toBeNull();
  put('codex.1', 'working', now + 1000);
  w.read(now + 1000, asked);
  expect(w.agents.current(now + 1000)).toBe('working');
});
test('anything unexpected in the folder is ignored', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  put('abc', 'working hard'); put('x.y.txt', 'working'); put('big', 'working'.repeat(1000));
  w.read(now, all);
  expect(w.agents.current(now)).toBeNull();
  expect(readdirSync(dir).sort()).toEqual(['abc', 'big', 'x.y.txt']);
  expect(() => new AgentWatch(join(dir, 'missing')).read(now, all)).not.toThrow();
});
test('a file that holds more than one word is not read', () => {
  const { dir, now, put } = folder(), w = new AgentWatch(dir);
  put('long', `working${' '.repeat(26)}`);
  w.read(now, all);
  expect(w.agents.current(now)).toBeNull();
});
test.skipIf(process.platform === 'win32')('a pipe or a link in place of a file does not stop Poco', () => {
  const { dir, put } = folder();
  execFileSync('mkfifo', [join(dir, 'pipe'), join(dir, 'else.where.pipe')]);
  symlinkSync(join(dir, 'else.where.pipe'), join(dir, 'link'));
  put('real', 'working');
  // Reading a pipe waits forever, so this runs in a program that can be stopped.
  const code = `const { AgentWatch } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../src/main/agentWatch.ts')).href)});
    const w = new AgentWatch(${JSON.stringify(dir)}); w.read(Date.now(), () => true); console.log(w.agents.current(Date.now()));`;
  const { stdout, signal } = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 3000 });
  expect({ signal, said: stdout.trim() }).toEqual({ signal: null, said: 'working' });
});
