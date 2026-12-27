import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { DockerWatch, dockerSockets } from '../src/main/docker.ts';

/** A small pretend Docker that speaks HTTP on a real socket, or on a pipe on Windows. */
class Pretend {
  readonly path = process.platform === 'win32' ? `\\\\.\\pipe\\poco-${process.pid}-${Math.random()}` : join(mkdtempSync(join(tmpdir(), 'pd-')), 's');
  readonly asked: string[] = [];
  used = 0;
  private server: Server | null = null;
  private listeners: ServerResponse[] = [];
  async start(): Promise<void> {
    this.server = createServer((q, a) => {
      this.asked.push(`${q.method} ${q.url!.split('?')[0]}`);
      if (q.url!.startsWith('/events')) { this.listeners.push(a); a.writeHead(200).flushHeaders(); return; }
      if (q.url!.startsWith('/containers/json')) a.end(JSON.stringify([{ Id: 'abc', Names: ['/web'], Created: 1000 }]));
      else if (q.url!.startsWith('/containers/abc/stats')) a.end(JSON.stringify({ cpu_stats: { cpu_usage: { total_usage: this.used * 1e9 } } }));
      else a.writeHead(404).end('{}');
    });
    await new Promise<void>(r => this.server!.listen(this.path, r));
  }
  send(text: string): void { for (const l of this.listeners) l.write(text); }
  async stop(): Promise<void> { const { server } = this; this.server = null; this.listeners = []; server?.closeAllConnections(); await new Promise(r => (server ? server.close(r) : r(null))); }
}
const running: { stop(): unknown }[] = [];
afterEach(async () => { for (const x of running.splice(0)) await x.stop(); });
const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 300 && !ok(); i++) await new Promise(r => setTimeout(r, 10)); expect(ok()).toBe(true); };
const die = (name: string, exitCode: string) => `${JSON.stringify({ Type: 'container', Action: 'die', Actor: { ID: name, Attributes: { name, exitCode } } })}\n`;
const LIMITS = { minutes: 5, load: null };

test('Poco hears about containers, also when a message arrives in pieces', async () => {
  const docker = new Pretend(), w = new DockerWatch(() => [docker.path]);
  running.push(w, docker);
  await docker.start();
  w.look(0, LIMITS);
  await until(() => w.connected);
  const text = die('api', '1') + die('wörker', '3');
  docker.send(text.slice(0, 50));
  await new Promise(r => setTimeout(r, 30));
  docker.send(text.slice(50));
  let news: string[] = [];
  await until(() => { news = [...news, ...w.look(Date.now() + 10_000, LIMITS).map(n => n.text)]; return news.length === 2; });
  expect(news).toEqual(['Container api stopped with an error (code 1).', 'Container wörker stopped with an error (code 3).']);
  // Poco only ever asks.
  expect(docker.asked.every(a => a.startsWith('GET '))).toBe(true);
});
test('Poco waits for Docker, notices when it is gone, and comes back', async () => {
  const docker = new Pretend(), w = new DockerWatch(() => [docker.path]);
  running.push(w, docker);
  w.look(0, LIMITS);
  await new Promise(r => setTimeout(r, 100));
  expect(w.connected).toBe(false);
  await docker.start();
  w.look(5000, LIMITS);
  await new Promise(r => setTimeout(r, 100));
  expect(docker.asked).toEqual([]);
  w.look(31_000, LIMITS);
  await until(() => w.connected);
  docker.send(die('api', '137'));
  await docker.stop();
  await until(() => !w.connected);
  expect(w.look(Date.now() + 40_000, LIMITS)).toEqual([]);
});
test('a busy container is news like a busy program', async () => {
  const docker = new Pretend(), w = new DockerWatch(() => [docker.path]), load = { cores: 2, minutes: 1, ignored: [] }, texts: string[] = [];
  running.push(w, docker);
  await docker.start();
  w.look(1e12, { minutes: 5, load });
  await until(() => w.connected);
  for (let i = 1; i < 12; i++) {
    docker.used += 30;
    const before = docker.asked.length;
    texts.push(...w.look(1e12 + i * 10_000, { minutes: 5, load }).map(n => n.text));
    await until(() => docker.asked.length >= before + 2);
    await new Promise(r => setTimeout(r, 20));
  }
  texts.push(...w.look(1e12 + 111_000, { minutes: 5, load }).map(n => n.text));
  expect(texts).toEqual(['Container web has kept about 3 processor cores busy for 1 minute.']);
  expect(w.recent(1e12 + 111_000)).toEqual(['Container web']);
});
test('the place of Docker comes from its own settings, and only if it is on this computer', () => {
  const home = mkdtempSync(join(tmpdir(), 'poco-docker-')), docker = join(home, '.docker');
  const context = (Host: string): void => {
    rmSync(docker, { recursive: true, force: true });
    mkdirSync(join(docker, 'contexts', 'meta', 'abc'), { recursive: true });
    writeFileSync(join(docker, 'config.json'), JSON.stringify({ currentContext: 'mine' }));
    writeFileSync(join(docker, 'contexts', 'meta', 'abc', 'meta.json'), JSON.stringify({ Name: 'mine', Endpoints: { docker: { Host } } }));
  };
  const there = (): boolean => true;
  context('unix:///somewhere/docker.sock');
  expect(dockerSockets(home, 'darwin', {}, there)[0]).toBe('/somewhere/docker.sock');
  context('npipe:////./pipe/mine');
  expect(dockerSockets(home, 'win32', {}, there)[0]).toBe('//./pipe/mine');
  for (const far of ['tcp://10.0.0.5:2375', 'ssh://me@server']) { context(far); expect(dockerSockets(home, 'darwin', {}, there)).toEqual([]); }
  rmSync(docker, { recursive: true });
  expect(dockerSockets(home, 'darwin', { DOCKER_HOST: 'tcp://10.0.0.5:2375' }, there)).toEqual([]);
  expect(dockerSockets(home, 'darwin', { DOCKER_HOST: 'unix:///x.sock' }, there)[0]).toBe('/x.sock');
  expect(dockerSockets(home, 'darwin', {}, there)).toContain('/var/run/docker.sock');
});
test('on Linux, Poco does not wake Docker by knocking', () => {
  const home = mkdtempSync(join(tmpdir(), 'poco-docker-')), asleep = (f: string): boolean => !f.endsWith('docker.pid');
  expect(dockerSockets(home, 'linux', {}, asleep)).not.toContain('/var/run/docker.sock');
  expect(dockerSockets(home, 'linux', {}, () => true)).toContain('/var/run/docker.sock');
});
