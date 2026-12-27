import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Containers, type DockerEvent } from '../core/containers.ts';
import type { Proc } from '../core/commands.ts';
import { LoadAlarm, type Limits } from '../core/load.ts';
import type { News } from '../core/news.ts';
import { askSocket, isLocalSocket } from './localSocket.ts';

const RETRY = 30_000, MEASURE = 10_000;
const json = (file: string): unknown => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

/** The files or pipes where Docker on this computer listens. If your Docker is on another computer, there are none. */
export function dockerSockets(home: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = existsSync): string[] {
  const meta = join(home, '.docker', 'contexts', 'meta'), name = env['DOCKER_CONTEXT'] || (json(join(home, '.docker', 'config.json')) as { currentContext?: string } | null)?.currentContext;
  let host = env['DOCKER_HOST'];
  if (!host && name && name !== 'default' && existsSync(meta)) {
    const contexts = readdirSync(meta).map(d => json(join(meta, d, 'meta.json')) as { Name?: string; Endpoints?: { docker?: { Host?: string } } } | null);
    host = contexts.find(c => c?.Name === name)?.Endpoints?.docker?.Host;
  }
  const place = host?.replace(/^(unix|npipe):\/\//, '');
  if (place && !isLocalSocket(place)) return [];
  const chosen = place ? [place] : [];
  if (platform === 'win32') return [...new Set([...chosen, '//./pipe/docker_engine', '//./pipe/dockerDesktopLinuxEngine'])];
  const usual = ['/var/run/docker.sock', ...['.docker/run', '.docker/desktop', '.orbstack/run', '.colima/default', '.rd'].map(d => join(home, d, 'docker.sock'))];
  // Many Linux systems start Docker as soon as somebody knocks here.
  const awake = (f: string): boolean => platform !== 'linux' || !/^(\/var)?\/run\/docker\.sock$/.test(f) || exists('/var/run/docker.pid');
  return [...new Set([...chosen, ...usual])].filter(f => exists(f) && awake(f));
}

/** Listens to Docker on this computer. It only ever asks and never changes, starts or stops anything. */
export class DockerWatch {
  connected = false;
  private readonly sockets: () => string[];
  private readonly containers = new Containers();
  private alarm: LoadAlarm | null = null;
  private stream: ReturnType<typeof askSocket> | null = null;
  private socket = '';
  private triedAt = -Infinity;
  private measuredAt = -Infinity;
  private news: News[] = [];
  private readonly numbers = new Map<string, number>();

  constructor(sockets: () => string[]) { this.sockets = sockets; }

  /** The containers that Poco warned about in the last half hour. */
  recent(now: number): string[] { return this.alarm?.recent(now) ?? []; }

  /** Call about once a second. Without `load`, nothing is measured. */
  look(now: number, { minutes, load }: { minutes: number; load: Limits | null }): News[] {
    this.alarm = load ? this.alarm ?? new LoadAlarm('container') : null;
    if (!this.stream && now - this.triedAt >= RETRY) { this.triedAt = now; this.listen(this.sockets()); }
    if (this.connected && load && now - this.measuredAt >= MEASURE) { this.measuredAt = now; void this.measure(now, load).catch(() => { /* a container has just ended */ }); }
    const news = [...this.news, ...this.containers.take(Date.now() > now ? Date.now() : now, minutes)];
    this.news = [];
    return news;
  }

  stop(): void {
    const { stream } = this;
    this.gone(stream);
    stream?.destroy();
    this.triedAt = -Infinity;
    this.alarm = null;
  }

  /** Tries one place after the other. */
  private listen([socketPath, ...others]: string[]): void {
    if (!socketPath) return;
    const filters = encodeURIComponent(JSON.stringify({ type: ['container'], event: ['attach', 'start', 'kill', 'oom', 'stop', 'die'] }));
    const stream = askSocket(socketPath, `/events?filters=${filters}`, answer => {
      if (answer.statusCode !== 200) { stream.destroy(new Error('not Docker')); return; }
      let text = '';
      this.connected = true;
      this.socket = socketPath;
      answer.setEncoding('utf8').on('data', (part: string) => {
        const lines = (text + part).split('\n');
        text = lines.pop()!;
        for (const line of lines) try { this.containers.report(JSON.parse(line) as DockerEvent, Date.now()); } catch { /* not meant for Poco */ }
      }).on('error', () => {}).on('close', () => this.gone(stream));
    });
    this.stream = stream;
    stream.on('error', () => { if (this.stream === stream && !this.connected) { this.stream = null; this.listen(others); } else this.gone(stream); });
  }

  private gone(stream: DockerWatch['stream']): void {
    if (this.stream !== stream) return;
    this.stream = null;
    this.connected = false;
    this.containers.lost();
  }

  private ask(path: string): Promise<unknown> {
    return new Promise((done, fail) => {
      const question = askSocket(this.socket, path, answer => {
        let text = '';
        answer.setEncoding('utf8').on('data', (part: string) => { text += part; }).on('error', fail).on('end', () => { try { done(JSON.parse(text)); } catch (e) { fail(e as Error); } });
      }).on('error', fail);
      question.setTimeout(5000, () => question.destroy(new Error('too slow')));
    });
  }

  /** Shows the containers to the alarm as if they were programs. */
  private async measure(now: number, load: Limits): Promise<void> {
    const list = await this.ask('/containers/json') as { Id: string; Names: string[]; Created: number }[];
    const procs = await Promise.all(list.map(async (c): Promise<Proc | null> => {
      const stats = await this.ask(`/containers/${c.Id}/stats?stream=false&one-shot=true`).catch(() => null) as { cpu_stats?: { cpu_usage?: { total_usage?: number } } } | null, used = stats?.cpu_stats?.cpu_usage?.total_usage;
      if (used === undefined) return null;
      let pid = this.numbers.get(c.Id);
      if (!pid) this.numbers.set(c.Id, pid = this.numbers.size + 2);
      return { pid, parent: 0, group: null, tty: null, name: `Container ${c.Names[0]?.replace(/^\//, '') ?? c.Id.slice(0, 12)}`, age: now / 1000 - c.Created, cpu: used / 1e9 };
    }));
    this.news.push(...this.alarm?.look(procs.filter(p => p !== null), now, load) ?? []);
  }
}
