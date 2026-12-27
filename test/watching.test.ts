import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { Proc } from '../src/core/commands.ts';
import type { News } from '../src/core/news.ts';
import { cleanPatch, DEFAULTS, type Settings } from '../src/core/settings.ts';
import { Watching } from '../src/main/watching.ts';

const p = (pid: number, parent: number, name: string, age = 0): Proc => ({ pid, parent, name, group: pid, tty: 's1', age, cpu: 0 });
const shell = p(11, 1, '-zsh', 9999);
const setup = (change: object = {}) => {
  const home = mkdtempSync(join(tmpdir(), 'poco-watch-')), now = Date.now();
  let settings: Settings = cleanPatch(change, DEFAULTS), asked = 0;
  const o = { list: [shell] as Proc[] | null, docker: [] as News[], pods: [] as News[], calls: [] as string[] };
  const docker = { connected: false, look: (_now: number, x: object) => { o.calls.push(`docker ${JSON.stringify(x)}`); return o.docker.splice(0); }, recent: () => (docker.connected ? ['Container web'] : []), stop() { o.calls.push('docker off'); } };
  const kubernetes = { note: '', look: (_now: number, x: object | null) => { o.calls.push(`kubernetes ${JSON.stringify(x)}`); return o.pods.splice(0); }, recent: () => [], stop() { o.calls.push('kubernetes off'); } };
  mkdirSync(join(home, '.codex'));
  const w = new Watching({ home, platform: 'linux', cores: 8, docker, kubernetes, processes: { read: async () => { asked++; return o.list; }, stop() {}, every: 10_000 } });
  const at = async (seconds: number): Promise<void> => { w.look(now + seconds * 1000, settings); await new Promise(r => setTimeout(r)); };
  return {
    w, o, docker, kubernetes, home, at, asked: () => asked,
    set: async (patch: object) => { const before = settings; settings = cleanPatch(patch, settings); return await w.change(before, settings); },
    put: (name: string, word: string, seconds: number) => { const f = join(home, '.pocoloco', 'agents', name); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, word); utimesSync(f, now / 1000 + seconds, now / 1000 + seconds); },
  };
};

test('with everything off, Poco does not even look', async () => {
  const { w, at, asked, put } = setup();
  put('codex.1', 'working', 0);
  for (let i = 0; i < 60; i++) await at(i);
  expect(asked()).toBe(0);
  expect(w.state(Date.now())).toBeNull();
  expect(w.desk.look()).toBeNull();
});
test('switching an agent on connects it, and off lets go of it', async () => {
  const { set, home } = setup(), file = join(home, '.codex', 'hooks.json');
  expect(await set({ watch: { agents: { codex: true } } })).toEqual([]);
  expect(readFileSync(file, 'utf8')).toContain('.pocoloco');
  expect(await set({ watch: { agents: { codex: false } } })).toEqual([]);
  expect(readFileSync(file, 'utf8')).not.toContain('.pocoloco');
});
test('an agent that cannot be connected is given back, with the reason', async () => {
  const { w, set } = setup();
  expect(await set({ watch: { agents: { codex: true, grok: true } } })).toEqual(['grok']);
  expect(w.problem).toBe('Grok Build was not found on this computer.');
  await set({ watch: { agents: { grok: false } } });
  expect(w.problem).toBe('');
});
test('news from agents and commands ends up on one desk', async () => {
  const { w, o, at, put } = setup({ watch: { agents: { codex: true }, commands: true } });
  o.list = [shell, p(20, 11, 'make', 720)];
  await at(0);
  put('codex.1', 'working', 0);
  await at(1);
  expect(w.state(Date.now())).toBe('working');
  o.list = [shell];
  put('codex.1', 'done', 5);
  for (let i = 2; i < 13; i++) await at(i);
  expect(w.desk.look()).toEqual({ mood: 'done', text: 'Codex is done! make finished after 12 minutes.' });
});
test('running programs are only listed now and then, and a list that failed ends nothing', async () => {
  const { w, o, at, asked } = setup({ watch: { commands: true } });
  o.list = [shell, p(20, 11, 'make', 720)];
  for (let i = 0; i < 30; i++) await at(i);
  expect(asked()).toBe(3);
  const list = o.list;
  o.list = null;
  await at(31);
  o.list = list;
  await at(42);
  expect(w.desk.look()).toBeNull();
});
test('a question that was answered while Poco was busy is no news any more', async () => {
  const { w, at, put } = setup({ watch: { agents: { codex: true } } });
  await at(0);
  put('codex.1', 'needs-you', 1);
  await at(1);
  expect(w.desk.look()?.mood).toBe('question');
  put('codex.1', 'working', 5);
  await at(5);
  expect(w.desk.look()).toBeNull();
});
test('a busy program is news, and calming down first takes that back', async () => {
  const { w, o, at } = setup({ watch: { load: true, loadMinutes: 1 } });
  const busy = async (from: number, to: number, load: number): Promise<void> => {
    for (let i = from; i < to; i += 10) { const b = o.list!.find(x => x.pid === 20)!; o.list = [shell, { ...b, age: b.age + 10, cpu: b.cpu + load * 10 }]; await at(i); }
  };
  o.list = [shell, p(20, 1, 'Blender', 100)];
  await busy(0, 100, 6);
  expect(w.desk.look()).toEqual({ mood: 'hot', text: 'Blender has kept about 6 processor cores busy for 1 minute.' });
  expect(w.recent(Date.now() + 100_000)).toEqual(['Blender']);
  await busy(100, 200, 0);
  expect(w.desk.look()).toBeNull();
});
test('calming down is news if the warning was heard', async () => {
  const { w, o, at } = setup({ watch: { load: true, loadMinutes: 1 } });
  let cpu = 0;
  for (let i = 0; i < 100; i += 10) { cpu += 60; o.list = [shell, { ...p(20, 1, 'Blender', 100 + i), cpu }]; await at(i); }
  w.desk.clear();
  for (let i = 100; i < 200; i += 10) { o.list = [shell, { ...p(20, 1, 'Blender', 100 + i), cpu }]; await at(i); }
  expect(w.desk.look()).toEqual({ mood: 'calm', text: 'Blender has calmed down.' });
});
test('a busy command that ends is told once, with its time', async () => {
  const { w, o, at } = setup({ watch: { load: true, loadMinutes: 1, commands: true, commandMinutes: 1 } });
  for (let i = 0; i < 100; i += 10) { o.list = [shell, { ...p(20, 11, 'make', 100 + i), cpu: i * 6 }]; await at(i); }
  w.desk.clear();
  o.list = [shell];
  await at(110);
  expect(w.desk.look()).toEqual({ mood: 'done', text: 'make finished after 3 minutes.' });
});
test('Docker and the cluster are only asked if you want that, and what they tell is news', async () => {
  const { w, o, docker, kubernetes, at, set } = setup();
  await at(0);
  expect(o.calls.filter(c => !c.endsWith('off'))).toEqual([]);
  expect(w.notes).toEqual({ docker: '', kubernetes: '' });
  await set({ watch: { docker: true, kubernetes: true } });
  o.calls.length = 0;
  kubernetes.note = 'The cluster is off.';
  o.docker.push({ id: 'container.1', mood: 'trouble', text: 'Container api ran out of memory.' });
  o.pods.push({ id: 'cluster.1', mood: 'done', text: 'Job backup finished.' });
  await at(1);
  expect(o.calls).toEqual(['docker {"minutes":5,"load":null}', 'kubernetes null']);
  expect(w.desk.look()).toEqual({ mood: 'trouble', text: 'Container api ran out of memory. Job backup finished.' });
  expect(w.notes).toEqual({ docker: 'Docker is not running on this computer. Poco notices when it starts.', kubernetes: 'The cluster is off.' });
  docker.connected = true;
  expect(w.notes.docker).toBe('');
  await set({ watch: { docker: false, kubernetes: false } });
  o.calls.length = 0;
  await at(2);
  expect(o.calls).toEqual(['docker off', 'kubernetes off']);
  expect(w.notes).toEqual({ docker: '', kubernetes: '' });
});
test('with warnings about busy programs on, containers count too, and the virtual machine around them does not', async () => {
  const { w, o, docker, at } = setup({ watch: { docker: true, load: true, loadPercent: 50, loadMinutes: 1 } }), VM = 'com.apple.Virtualization.VirtualMachine';
  const busy = async (from: number): Promise<void> => { for (let i = from; i < from + 100; i += 10) { o.list = [shell, { ...p(20, 1, VM, 100 + i), cpu: i * 6 }]; await at(i); } };
  docker.connected = true;
  await busy(0);
  expect(o.calls[0]).toBe('docker {"minutes":5,"load":{"cores":4,"minutes":1,"ignored":[]}}');
  expect(w.recent(Date.now())).toEqual(['Container web']);
  expect(w.desk.look()).toBeNull();
  docker.connected = false;
  await busy(100);
  expect(w.desk.look()?.text).toBe('A virtual machine has kept about 6 processor cores busy for 1 minute.');
});
