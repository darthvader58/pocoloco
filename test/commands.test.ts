import { expect, test } from 'vitest';
import { LongCommands, type Proc } from '../src/core/commands.ts';

const p = (pid: number, parent: number, name: string, o: Partial<Proc> = {}): Proc => ({ pid, parent, name, group: pid, tty: 's1', age: 0, cpu: 0, ...o });
/** A terminal on a Mac or on Linux, with a shell in it. */
const terminal = [p(1, 0, 'launchd', { tty: null }), p(10, 1, 'stable', { tty: null }), p(11, 10, '-zsh', { age: 9000 })];
const minutes = (n: number) => ({ age: n * 60 });

/** Shows a list of processes, then the same list without some of them, and gives back what Poco would say. */
const after = (procs: Proc[], left: Proc[], limit = 5): string[] => {
  const c = new LongCommands();
  c.look([...terminal, ...procs], limit);
  return c.look([...terminal, ...left], limit).map(n => n.text);
};

test('a long command in a terminal is news when it ends', () => {
  expect(after([p(20, 11, 'make', minutes(12.4))], [])).toEqual(['make finished after 12 minutes.']);
  expect(after([p(20, 11, 'cargo', minutes(150))], [])).toEqual(['cargo finished after 2 hours 30 minutes.']);
  expect(after([p(20, 11, 'cargo', minutes(60))], [])).toEqual(['cargo finished after 1 hour.']);
});
test('a short command is not', () => {
  expect(after([p(20, 11, 'make', minutes(4.9))], [])).toEqual([]);
  expect(after([p(20, 11, 'make', minutes(1))], [], 1)).toEqual(['make finished after 1 minute.']);
});
test('nothing is said while it runs, and then only once', () => {
  const c = new LongCommands(), make = p(20, 11, 'make', minutes(12));
  expect(c.look([...terminal, make], 5)).toEqual([]);
  expect(c.look([...terminal, { ...make, age: 730 }], 5)).toEqual([]);
  expect(c.look(terminal, 5)).toHaveLength(1);
  expect(c.look(terminal, 5)).toEqual([]);
});
test('the helpers of a command are not commands', () => {
  const npm = p(20, 11, 'npm', minutes(9)), sh = p(21, 20, 'sh', { group: 20, ...minutes(9) }), node = p(22, 21, 'node', { group: 20, ...minutes(9) });
  expect(after([npm, sh, node], [npm, sh])).toEqual([]);
  expect(after([npm, sh, node], [])).toEqual(['npm finished after 9 minutes.']);
  const own = p(23, 21, 'esbuild', minutes(9));
  expect(after([npm, sh, own], [npm, sh])).toEqual([]);
});
test('a script is called a script, and the programs in it are not news', () => {
  const script = p(20, 11, 'bash', minutes(9)), step = p(21, 20, 'rsync', { group: 20, ...minutes(8) });
  expect(after([script, step], [script])).toEqual([]);
  expect(after([script, step], [])).toEqual(['A script finished after 9 minutes.']);
});
test('a shell that you opened inside another one is a shell and not a script', () => {
  const inner = p(20, 11, 'fish', minutes(50)), make = p(21, 20, 'make', minutes(9));
  expect(after([inner, make], [inner])).toEqual(['make finished after 9 minutes.']);
  expect(after([inner], [])).toEqual([]);
});
test('editors, remote shells and agents are not commands to wait for', () => {
  for (const name of ['vim', 'nvim', 'ssh', 'tmux', 'less', 'claude', 'codex', 'htop']) expect(after([p(20, 11, name, minutes(99))], []), name).toEqual([]);
});
test('what runs without a terminal is nobody’s command', () => {
  expect(after([p(20, 1, 'backupd', { tty: null, ...minutes(99) }), p(30, 1, 'sh', { tty: null }), p(31, 30, 'updater', { tty: null, ...minutes(99) })], [])).toEqual([]);
});
test('closing the whole terminal is not a finished command', () => {
  const c = new LongCommands();
  c.look([...terminal, p(20, 11, 'make', minutes(12))], 5);
  expect(c.look(terminal.slice(0, 2), 5)).toEqual([]);
});
test('a number that is used again for something new does not hide the end', () => {
  const c = new LongCommands();
  c.look([...terminal, p(20, 11, 'make', minutes(12))], 5);
  expect(c.look([...terminal, p(20, 11, 'ls', { age: 1 })], 5).map(n => n.text)).toEqual(['make finished after 12 minutes.']);
});
test('login and sudo in between change nothing', () => {
  const login = p(12, 10, 'login'), shell = p(13, 12, '-zsh'), sudo = p(20, 13, 'sudo', minutes(9)), make = p(21, 20, 'make', { group: 20, ...minutes(9) });
  expect(after([login, shell, sudo, make], [login, shell])).toEqual(['make finished after 9 minutes.']);
});

/** Windows knows neither terminals nor groups, so there only the parents tell. */
const w = (pid: number, parent: number, name: string, age = 0): Proc => ({ pid, parent, name, group: null, tty: null, age, cpu: 0 });
const desktop = [w(4, 0, 'explorer.exe'), w(10, 4, 'WindowsTerminal.exe'), w(11, 10, 'pwsh.exe', 9000)];
const afterOnWindows = (procs: Proc[], left: Proc[]): string[] => {
  const c = new LongCommands();
  c.look([...desktop, ...procs], 5);
  return c.look([...desktop, ...left], 5).map(n => n.text);
};
test('on Windows, a command in a terminal is found by its parents', () => {
  expect(afterOnWindows([w(20, 11, 'cargo.exe', 720)], [])).toEqual(['cargo finished after 12 minutes.']);
  const cmd = w(20, 11, 'cmd.exe', 720), node = w(21, 20, 'node.exe', 720), inner = w(22, 21, 'cmd.exe', 700), tool = w(23, 22, 'esbuild.exe', 700);
  expect(afterOnWindows([cmd, node, inner, tool], [cmd, node])).toEqual([]);
  expect(afterOnWindows([cmd, node, inner, tool], [])).toEqual(['node finished after 12 minutes.']);
});
test('on Windows, services that use a shell are left alone', () => {
  expect(afterOnWindows([w(30, 4, 'svchost.exe'), w(31, 30, 'cmd.exe', 900), w(32, 31, 'updater.exe', 900)], [w(30, 4, 'svchost.exe')])).toEqual([]);
});
