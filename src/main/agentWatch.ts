import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_IDS, AGENT_STATES, agentOf, Agents, type AgentId, type AgentState } from '../core/agents.ts';

const DAY = 24 * 60 * 60_000;
/** The longest file that can hold one word. */
const MOST = 32;
/** Windows does not know the last two. */
const { O_RDONLY, O_NONBLOCK = 0, O_NOFOLLOW = 0 } = constants;

/** Reads a small file, or gives back null. A pipe in its place would make Poco wait forever, so the file is checked again once it is open. */
function readWord(file: string): string | null {
  const open = openSync(file, O_RDONLY | O_NONBLOCK | O_NOFOLLOW);
  try {
    if (!fstatSync(open).isFile()) return null;
    const bytes = Buffer.alloc(MOST + 1), length = readSync(open, bytes);
    return length > MOST ? null : bytes.toString('utf8', 0, length);
  } finally {
    closeSync(open);
  }
}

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
    for (const name of names) {
      const id = agentOf(name);
      if (!id || !on.has(id)) continue;
      // Poco 1.0 left out the name of the agent. Its hooks may have been replaced in the middle of a session.
      const session = name.includes('.') ? name : `claude.${name}`;
      if (session === name || !names.includes(session)) this.look(name, session, now, !this.known.has(id));
      else try { rmSync(join(this.dir, name), { force: true }); } catch { /* next time */ }
    }
    this.known = on;
  }

  private look(name: string, session: string, now: number, first: boolean): void {
    const file = join(this.dir, name);
    try {
      const about = lstatSync(file), { mtimeMs } = about;
      if (this.seen.get(name) === mtimeMs || !about.isFile() || about.size > MOST) return;
      this.seen.set(name, mtimeMs);
      // Windows PowerShell puts something unseen between the letters.
      const state = (readWord(file) ?? '').replace(/[^\x20-\x7e]/g, '').trim() as AgentState;
      if (!AGENT_STATES.includes(state)) return;
      if (state === 'ended' || now - mtimeMs > DAY) { rmSync(file); this.seen.delete(name); }
      // Work that finished before Poco was watching is old news.
      if (!first || state === 'working' || state === 'needs-you') this.agents.report(session, state, mtimeMs);
    } catch { /* it is being written or was just removed */ }
  }
}
