import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { afterAll, expect, test } from 'vitest';
import type { Proc } from '../src/core/commands.ts';
import { fromPs, fromStat, fromWindows, processList } from '../src/main/processes.ts';

test('a line from ps on a Mac', () => {
  expect(fromPs('  501   400   501 ttys003  1-02:03:04  12:34.56 -zsh\n')).toEqual([{ pid: 501, parent: 400, group: 501, tty: 'ttys003', name: '-zsh', age: 93_784, cpu: 754.56 }]);
  expect(fromPs('    1     0     1 ??       02:03   0:00.10 /Applications/My App.app/Contents/MacOS/My App')).toEqual([{ pid: 1, parent: 0, group: 1, tty: null, name: 'My App', age: 123, cpu: 0.1 }]);
  expect(fromPs('nonsense\n\n')).toEqual([]);
});
test('a file from /proc on Linux, also when the name looks odd', () => {
  const rest = 'S 400 501 501 34816 501 4194304 100 0 0 0 250 50 0 0 20 0 1 0 90000 1000 100';
  expect(fromStat(`501 (my (odd) name) ${rest}`, 1000)).toEqual({ pid: 501, parent: 400, group: 501, tty: '34816', name: 'my (odd) name', age: 100, cpu: 3 });
  expect(fromStat(`7 (kworker) ${rest.replace('34816', '0')}`, 1000)!.tty).toBeNull();
  expect(fromStat('', 1000)).toBeNull();
});
test('a line from Windows', () => {
  expect(fromWindows('20\t11\t720\t3.5\tcargo.exe\r\n0\t0\t9\t1\tSystem Idle Process\r\n')).toEqual([{ pid: 20, parent: 11, group: null, tty: null, name: 'cargo.exe', age: 720, cpu: 3.5 }]);
});

const list = processList(process.platform), busy = spawn(process.execPath, ['-e', 'const end = Date.now() + 20000; while (Date.now() < end);'], { stdio: 'ignore' });
afterAll(() => { busy.kill(); list.stop(); });
test('the real list knows this program and its busy child', async () => {
  const find = (procs: Proc[] | null, pid: number) => procs?.find(p => p.pid === pid);
  const first = await list.read(), from = performance.now();
  expect(find(first, process.pid)).toBeDefined();
  expect(find(first, busy.pid!)).toMatchObject({ parent: process.pid });
  await new Promise(r => setTimeout(r, 3000));
  const second = await list.read(), took = (performance.now() - from) / 1000, a = find(first, busy.pid!)!, b = find(second, busy.pid!)!;
  expect(b.name.toLowerCase()).toContain('node');
  expect(b.age - a.age).toBeGreaterThan(1);
  // Other tests want the processor at the same time, so this is a wide range.
  expect((b.cpu - a.cpu) / took).toBeGreaterThan(0.2);
  expect((b.cpu - a.cpu) / took).toBeLessThan(1.3);
}, 60_000);
// On a Mac, `ps` does the work in a process of its own. By hand it took 0.01 seconds.
test.skipIf(process.platform === 'darwin')('looking at the list costs less than 1% of one processor core', async () => {
  const helpers = /^(powershell|wmiprvse)/i, looks = 10;
  const spent = async (): Promise<number> => {
    const { user, system } = process.cpuUsage(), own = (user + system) / 1e6;
    return process.platform === 'win32' ? own + (await list.read())!.filter(p => helpers.test(p.name)).reduce((all, p) => all + p.cpu, 0) : own;
  };
  await list.read();
  const before = await spent();
  for (let i = 0; i < looks; i++) await list.read();
  const each = (await spent() - before) / looks;
  console.info(`One look at the list of programs took ${each.toFixed(3)} seconds of processor time.`);
  expect(each / (list.every / 1000)).toBeLessThan(0.01);
}, 60_000);
test('asking twice at once, and after stopping, does no harm', async () => {
  const other = processList(process.platform);
  const [a, b] = await Promise.all([other.read(), other.read()]);
  expect(a?.length).toBeGreaterThan(5);
  expect(b === null || b.length > 5).toBe(true);
  other.stop();
  other.stop();
}, 60_000);
