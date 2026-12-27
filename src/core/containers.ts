import { long } from './commands.ts';
import type { News } from './news.ts';

/** What Docker says about a container, as far as Poco needs it. */
export interface DockerEvent { Type?: string; Action?: string; Actor?: { ID?: string; Attributes?: Record<string, string> } }
interface Life { startedAt: number | null; stoppedAt: number; memory: boolean; attached: boolean }
interface End extends Life { id: string; name: string; at: number; code: number; seconds: number | null }

/** Stopping a container by hand can take a while. */
const STOPPING = 5 * 60_000;
/** When all of Docker ends, its containers end first. That is no news. */
const HOLD = 3000;
const AGAIN = 30 * 60_000;

/** Finds out which containers finished or crashed, and which ones you stopped yourself. Times are in milliseconds. */
export class Containers {
  private readonly lives = new Map<string, Life>();
  private readonly told = new Map<string, number>();
  private ends: End[] = [];

  report(event: DockerEvent, now: number): void {
    const id = event?.Actor?.ID, more = event?.Actor?.Attributes, name = more?.['name'];
    if (event?.Type !== 'container' || !id || !name || name.startsWith('k8s_')) return;
    const life = this.lives.get(id) ?? { startedAt: null, stoppedAt: -Infinity, memory: false, attached: false };
    this.lives.set(id, life);
    if (event.Action === 'attach') life.attached = true;
    if (event.Action === 'start') life.startedAt = now;
    if (event.Action === 'kill') life.stoppedAt = now;
    if (event.Action === 'oom') life.memory = true;
    if (event.Action === 'stop') this.ends = this.ends.filter(e => e.id !== id);
    if (event.Action !== 'die') return;
    this.lives.delete(id);
    if (now - life.stoppedAt < STOPPING) return;
    const lasted = Number(more['execDuration'] ?? NaN), seconds = Number.isFinite(lasted) ? lasted : life.startedAt === null ? null : (now - life.startedAt) / 1000;
    this.ends.push({ ...life, id, name, at: now, code: Number(more['exitCode'] ?? 0), seconds });
  }

  /** What is new since the last time. Only work of at least this many minutes is news when it ends well. */
  take(now: number, minutes: number): News[] {
    const ripe = this.ends.filter(e => now - e.at >= HOLD), news: News[] = [];
    this.ends = this.ends.filter(e => now - e.at < HOLD);
    for (const { id, name, code, seconds, memory, attached } of ripe) {
      const short = seconds !== null && seconds < minutes * 60, tell = (mood: News['mood'], text: string): void => { news.push({ id: `container.${id}`, mood, text: `Container ${name} ${text}.` }); };
      if (code === 0 && !memory) { if (!short) tell('done', seconds === null ? 'finished' : `finished after ${long(seconds)}`); continue; }
      // What fails quickly in your own terminal, you see there.
      if ((attached && short) || now - (this.told.get(name) ?? -Infinity) < AGAIN) continue;
      this.told.set(name, now);
      tell('trouble', memory ? 'ran out of memory' : `stopped with an error (code ${code})`);
    }
    return news;
  }

  /** Docker itself has ended. */
  lost(): void { this.ends = []; this.lives.clear(); }
}
