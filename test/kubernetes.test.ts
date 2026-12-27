import { expect, test } from 'vitest';
import { KubeWatch } from '../src/main/kubernetes.ts';

const LOCAL = JSON.stringify({ 'current-context': 'mine', clusters: [{ cluster: { server: 'https://127.0.0.1:6443' } }], users: [{ user: {} }] });
const setup = () => {
  const o = { config: LOCAL as string | null, rows: '' as string | null, top: null as string | null, changed: 1, asked: [] as string[][] };
  const w = new KubeWatch({
    run: async args => { o.asked.push(args); return args.includes('view') ? o.config : args.includes('top') ? o.top : o.rows; },
    changedAt: () => o.changed,
  });
  const at = async (seconds: number, load: object | null = null): Promise<string[]> => { const news = w.look(1e12 + seconds * 1000, load as never); await new Promise(r => setTimeout(r, 5)); return news.map(n => n.text); };
  return { w, o, at };
};
const JOB = (done: string): string => `Job default backup <none> <none> ${done} <none> <none>`;

test('a job on the local cluster is news, and every question names its address', async () => {
  const { o, at, w } = setup();
  o.rows = JOB('<none>');
  await at(0);
  o.rows = JOB('Complete');
  await at(31);
  expect(await at(32)).toEqual(['Job backup finished.']);
  const asked = o.asked.filter(a => !a.includes('view'));
  expect(asked).toHaveLength(2);
  for (const a of asked) { expect(a).toContain('--server=https://127.0.0.1:6443'); expect(a).toContain('--context=mine'); expect(a).toContain('get'); }
  expect(w.note).toBe('');
});
test('a cluster somewhere else is never asked', async () => {
  const { o, at, w } = setup();
  o.config = LOCAL.replace('127.0.0.1', 'cluster.example.com');
  for (let i = 0; i < 300; i += 31) await at(i);
  expect(o.asked.every(a => a.includes('view'))).toBe(true);
  expect(w.note).toBe('Your cluster “mine” is not on this computer, so Poco leaves it alone.');
});
test('switching to another cluster is noticed before the next question', async () => {
  const { o, at } = setup();
  await at(0);
  o.config = LOCAL.replace('127.0.0.1', 'cluster.example.com');
  o.changed = 2;
  o.asked.length = 0;
  for (let i = 31; i < 300; i += 31) await at(i);
  expect(o.asked.length).toBeGreaterThan(0);
  expect(o.asked.every(a => a.includes('view'))).toBe(true);
});
test('a cluster that is off is asked less often, and starts fresh when it is back', async () => {
  const { o, at, w } = setup();
  o.rows = null;
  for (let i = 0; i < 600; i += 10) await at(i);
  expect(o.asked.filter(a => a.includes('get')).length).toBeLessThan(7);
  expect(w.note).toBe('The cluster “mine” is not running. Poco notices when it starts.');
  o.rows = JOB('Complete');
  for (let i = 600; i < 900; i += 10) expect(await at(i)).toEqual([]);
  expect(w.note).toBe('');
});
test('busy pods are news if the cluster measures them', async () => {
  const { o, at, w } = setup(), load = { cores: 2, minutes: 1, ignored: [] }, texts: string[] = [];
  o.top = 'default   api-1   2500m   100Mi\ndefault   db-0   3m   10Mi\n';
  for (let i = 0; i < 200; i += 10) texts.push(...await at(i, load));
  expect(texts).toEqual(['Pod api-1 has kept about 3 processor cores busy for 1 minute.']);
  expect(w.recent(1e12 + 200_000)).toEqual(['Pod api-1']);
});
test('a cluster that measures nothing is not asked for it again', async () => {
  const { o, at } = setup(), load = { cores: 2, minutes: 1, ignored: [] };
  for (let i = 0; i < 300; i += 10) await at(i, load);
  expect(o.asked.filter(a => a.includes('top'))).toHaveLength(1);
});
test('without kubectl, Poco says so', async () => {
  const { o, at, w } = setup();
  o.config = null;
  await at(0);
  expect(w.note).toBe('Poco found no cluster. It needs the program kubectl.');
});
