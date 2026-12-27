import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_STATES, Agents, type AgentState } from '../core/agents.ts';

const DAY = 24 * 60 * 60_000;

/** Reads what the Claude Code hooks wrote: one small file for each session, holding one word. */
export class AgentWatch {
  readonly agents = new Agents();
  private readonly dir: string;
  private readonly seen = new Map<string, number>();
  private first = true;

  constructor(dir: string) { this.dir = dir; }

  /** Call about once a second. */
  read(now: number): void {
    let names: string[] = [];
    try { names = readdirSync(this.dir); } catch { /* the folder comes with the first install */ }
    for (const name of names) if (/^[A-Za-z0-9-]{1,100}$/.test(name)) this.look(name, now);
    this.first = false;
  }

  private look(name: string, now: number): void {
    const file = join(this.dir, name);
    try {
      const { mtimeMs, size } = statSync(file);
      if (this.seen.get(name) === mtimeMs || size > 32) return;
      this.seen.set(name, mtimeMs);
      const state = readFileSync(file, 'utf8').trim() as AgentState;
      if (!AGENT_STATES.includes(state)) return;
      if (state === 'ended' || now - mtimeMs > DAY) { rmSync(file); this.seen.delete(name); }
      // Work that finished before Poco was here is old news.
      if (!(this.first && state === 'done')) this.agents.report(name, state, mtimeMs);
    } catch { /* it is being written or was just removed */ }
  }
}
