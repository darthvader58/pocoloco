import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { Cluster, COLUMNS, localContext, parseRows } from '../core/cluster.ts';
import { LoadAlarm, type Limits } from '../core/load.ts';
import type { News } from '../core/news.ts';

const EVERY = 30_000, SELDOM = 120_000;
/** `run` gives what `kubectl` wrote, or null if that failed. `changedAt` tells when your list of clusters last changed. */
export interface Kubectl { run(args: string[]): Promise<string | null>; changedAt(): number | null }

/** Asks the cluster on this computer what is new. A cluster anywhere else is left alone, because Poco never goes online. */
export class KubeWatch {
  /** Why there is nothing to watch right now, or an empty string. */
  note = '';
  private readonly kubectl: Kubectl;
  private cluster = new Cluster();
  private alarm: LoadAlarm | null = null;
  private context: ReturnType<typeof localContext> = null;
  private knownAt: number | null = null;
  private next = -Infinity;
  private asking = false;
  private measures = true;
  private measuredAt = 0;
  private readonly used = new Map<string, { pid: number; cpu: number }>();
  private news: News[] = [];

  constructor(kubectl: Kubectl) { this.kubectl = kubectl; }

  recent(now: number): string[] { return this.alarm?.recent(now) ?? []; }

  /** Call about once a second. Without `load`, nothing is measured. */
  look(now: number, load: Limits | null): News[] {
    this.alarm = load ? this.alarm ?? new LoadAlarm('pod') : null;
    if (!this.asking && now >= this.next) {
      this.asking = true;
      void this.ask(now, load).then(ok => { this.next = now + (ok ? EVERY : SELDOM); }, () => { this.next = now + SELDOM; }).finally(() => { this.asking = false; });
    }
    const { news } = this;
    this.news = [];
    return news;
  }

  stop(): void { this.knownAt = null; this.next = -Infinity; this.note = ''; this.cluster = new Cluster(); this.alarm = null; this.news = []; }

  private async ask(now: number, load: Limits | null): Promise<boolean> {
    const changedAt = this.kubectl.changedAt();
    if (changedAt === null || changedAt !== this.knownAt) {
      const text = changedAt === null ? null : await this.kubectl.run(['config', 'view', '--minify', '-o', 'json']);
      if (text === null) { this.knownAt = null; this.note = 'Poco found no cluster. It needs the program kubectl.'; return false; }
      const config = JSON.parse(text) as { 'current-context'?: string };
      this.context = localContext(config);
      this.knownAt = changedAt;
      this.cluster = new Cluster();
      this.measures = true;
      if (!this.context) this.note = `Your cluster “${config['current-context']}” is not on this computer, so Poco leaves it alone.`;
    }
    if (!this.context) return false;
    // With its address, the question cannot go anywhere else.
    const where = [`--context=${this.context.name}`, `--server=${this.context.server}`, '--request-timeout=5s'];
    const rows = await this.kubectl.run([...where, 'get', 'jobs,pods', '-A', '--no-headers', '-o', `custom-columns=${COLUMNS}`]);
    if (rows === null) { this.cluster = new Cluster(); this.measures = true; this.note = `The cluster “${this.context.name}” is not running. Poco notices when it starts.`; return false; }
    this.note = '';
    this.news.push(...this.cluster.look(parseRows(rows), now));
    if (load && this.measures) {
      const top = await this.kubectl.run([...where, 'top', 'pods', '-A', '--no-headers']);
      if (top === null) this.measures = false; else this.measure(top, now, load);
    }
    return true;
  }

  /** The cluster only tells how busy a pod is right now. Poco adds that up and shows it to the alarm as if it were a program. */
  private measure(top: string, now: number, load: Limits): void {
    const passed = (now - this.measuredAt) / 1000;
    this.measuredAt = now;
    const procs = top.split('\n').flatMap(line => {
      const [space, name, cpu] = line.trim().split(/\s+/), m = /^(\d+)(m?)$/.exec(cpu ?? '');
      if (!m) return [];
      const key = `${space}/${name}`, pod = this.used.get(key) ?? { pid: this.used.size + 2, cpu: 0 };
      pod.cpu += Number(m[1]) / (m[2] ? 1000 : 1) * (passed > 300 ? 0 : passed);
      this.used.set(key, pod);
      return [{ ...pod, parent: 0, group: null, tty: null, name: `Pod ${name}`, age: now / 1000 }];
    });
    this.news.push(...this.alarm?.look(procs, now, load) ?? []);
  }
}

/** The `kubectl` of this computer. Programs with a window do not get the search path of your terminal. */
export function kubectl(home: string, platform: NodeJS.Platform): Kubectl {
  const windows = platform === 'win32', folders = [...(process.env['PATH'] ?? '').split(delimiter), ...(windows ? ['C:\\Program Files\\Docker\\Docker\\resources\\bin'] : ['/usr/local/bin', '/opt/homebrew/bin', '/snap/bin', '/Applications/Docker.app/Contents/Resources/bin']), join(home, '.docker', 'bin'), join(home, '.orbstack', 'bin'), join(home, '.rd', 'bin')];
  const files = (process.env['KUBECONFIG'] || join(home, '.kube', 'config')).split(delimiter);
  return {
    run: args => new Promise(done => {
      const program = folders.filter(f => f).map(f => join(f, windows ? 'kubectl.exe' : 'kubectl')).find(f => existsSync(f));
      if (!program) { done(null); return; }
      // A cluster that is just starting, or broken, may take a question and never answer.
      execFile(program, args, { timeout: 10_000, maxBuffer: 32e6, windowsHide: true }, (e, out) => done(e ? null : out));
    }),
    changedAt: () => { const times = files.flatMap(f => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? []); return times.length ? Math.max(...times) : null; },
  };
}
