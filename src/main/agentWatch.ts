import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_IDS, AGENT_STATES, agentOf, Agents, type AgentId, type AgentState } from '../core/agents.ts';

const DAY = 24 * 60 * 60_000;

/** Reads what the agents' hooks wrote: one small file for each session, holding one word. */
export class AgentWatch {
  readonly agents = new Agents();
  private readonly dir: string;
  private readonly seen = new Map<string, number>();
  /** The agents that were already watched the last time. */
  private known = new Set<AgentId>();

  constructor(dir: string) { this.dir = dir; }

  /** Call about once a second. Files of agents that are not watched stay untouched. */
  read(now: number, watched: (id: AgentId) => boolean): void {
    const on = new Set(AGENT_IDS.filter(watched));
    this.agents.keep(id => on.has(id));
    let names: string[] = [];
    if (on.size) try { names = readdirSync(this.dir); } catch { /* the folder comes with the first agent */ }
    for (const name of names) { const id = agentOf(name); if (id && on.has(id)) this.look(name, now, !this.known.has(id)); }
    this.known = on;
  }

  private look(name: string, now: number, first: boolean): void {
    const file = join(this.dir, name);
    try {
      const { mtimeMs, size } = statSync(file);
      if (this.seen.get(name) === mtimeMs || size > 32) return;
      this.seen.set(name, mtimeMs);
      // Windows PowerShell puts something unseen between the letters.
      const state = readFileSync(file, 'utf8').replace(/[^\x20-\x7e]/g, '').trim() as AgentState;
      if (!AGENT_STATES.includes(state)) return;
      if (state === 'ended' || now - mtimeMs > DAY) { rmSync(file); this.seen.delete(name); }
      // Work that finished before Poco was watching is old news.
      if (!first || state === 'working' || state === 'needs-you') this.agents.report(name, state, mtimeMs);
    } catch { /* it is being written or was just removed */ }
  }
}
