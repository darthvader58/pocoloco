import type { News } from './news.ts';

/** The columns that Poco asks `kubectl` for. It never asks for what is inside your containers. */
export const COLUMNS = ['KIND:.kind', 'SPACE:.metadata.namespace', 'NAME:.metadata.name', 'OWNERS:.metadata.ownerReferences[0].kind', 'OWNER:.metadata.ownerReferences[0].name', 'DONE:.status.conditions[?(@.status=="True")].type',
  'WAIT:.status.containerStatuses[*].state.waiting.reason', 'LAST:.status.containerStatuses[*].lastState.terminated.reason'].join(',');
/** `byClock` marks the jobs that start by themselves at certain times. */
export interface Row { kind: 'Job' | 'Pod'; key: string; name: string; byClock: boolean; done: string[]; wait: string[]; last: string[] }

export const parseRows = (text: string): Row[] => text.split('\n').flatMap((line): Row[] => {
  const [kind, space, name, owners, owner, done, wait, last, more] = line.trim().split(/\s+/);
  if ((kind !== 'Job' && kind !== 'Pod') || !last || more) return [];
  // The names of pods and of jobs that run by the clock end in something random.
  const called = owners === 'ReplicaSet' ? owner!.replace(/-[a-z0-9]+$/, '') : owners === '<none>' || owners === 'Node' ? name! : owner!;
  return [{ kind, key: kind === 'Job' ? `${space}/${name}` : `${space}/${called}`, name: called, done: done!.split(','), wait: wait!.split(','), last: last.split(','), byClock: owners === 'CronJob' }];
});

/** A pod that crashes all the time still runs for some minutes in between. */
const WELL = 10 * 60_000;

/** Notices when jobs of a cluster end, and when pods keep crashing. */
export class Cluster {
  private ended: Set<string> | null = null;
  private readonly crashing = new Map<string, number>();

  look(rows: readonly Row[], now: number): News[] {
    const { ended } = this, news: News[] = [], tell = (id: string, mood: News['mood'], text: string): void => { news.push({ id: `cluster.${id}`, mood, text }); };
    this.ended = new Set();
    for (const [key, at] of this.crashing) if (now - at > WELL) this.crashing.delete(key);
    for (const r of rows) {
      if (r.kind === 'Job') {
        const failed = r.done.includes('Failed');
        if (!failed && !r.done.includes('Complete')) continue;
        this.ended.add(r.key);
        if (!ended || ended.has(r.key)) continue;
        if (failed) tell(r.key, 'trouble', `Job ${r.name} failed.`); else if (!r.byClock) tell(r.key, 'done', `Job ${r.name} finished.`);
      } else if (r.wait.includes('CrashLoopBackOff')) {
        if (!this.crashing.has(r.key)) tell(r.key, 'trouble', `Pod ${r.name} keeps ${r.last.includes('OOMKilled') ? 'running out of memory' : 'crashing'}.`);
        this.crashing.set(r.key, now);
      }
    }
    return news;
  }
}

const HERE = new Set(['127.0.0.1', 'localhost', '[::1]', '0.0.0.0', 'kubernetes.docker.internal']);
/** The cluster that `kubectl` uses, but only if it runs on this computer and needs nothing from the internet. */
export function localContext(config: unknown): { name: string; server: string } | null {
  const c = config as { 'current-context'?: string; clusters?: { cluster?: { server?: string; 'proxy-url'?: string } }[]; users?: { user?: object }[] } | null;
  const name = c?.['current-context'], cluster = c?.clusters?.[0]?.cluster, user = c?.users?.[0]?.user ?? {}, server = cluster?.server;
  if (!name || !server || cluster['proxy-url'] || 'exec' in user || 'auth-provider' in user) return null;
  return URL.canParse(server) && HERE.has(new URL(server).hostname) ? { name, server } : null;
}
