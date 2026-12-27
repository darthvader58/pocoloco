import type { News } from './news.ts';

/** The coding agents that Poco knows. `name` is how Poco calls them, `product` is what it says on the box. */
export const AGENTS = [
  { id: 'claude', name: 'Claude', product: 'Claude Code' },
  { id: 'codex', name: 'Codex', product: 'Codex' },
  { id: 'grok', name: 'Grok', product: 'Grok Build' },
  { id: 'cursor', name: 'Cursor', product: 'Cursor, now the Grok desktop app' },
  { id: 'gemini', name: 'Gemini', product: 'Gemini CLI' },
  { id: 'copilot', name: 'Copilot', product: 'GitHub Copilot CLI' },
  { id: 'opencode', name: 'OpenCode', product: 'OpenCode' },
  { id: 'devin', name: 'Devin', product: 'Devin CLI' },
] as const;
/** `other` stands for every tool that notes its state by itself, such as Warp. */
export type AgentId = typeof AGENTS[number]['id'] | 'other';
export const AGENT_IDS: readonly AgentId[] = [...AGENTS.map(a => a.id), 'other'];

/** What a session of an agent is doing. */
export type AgentState = 'working' | 'done' | 'failed' | 'needs-you' | 'ended';
export const AGENT_STATES: readonly AgentState[] = ['working', 'done', 'failed', 'needs-you', 'ended'];

/** `codex.019a` is a session of Codex. Poco 1.0 only knew Claude Code and left out its name. */
const NAME = /^(?:([a-z][a-z0-9-]{0,19})\.)?[A-Za-z0-9_-]{1,100}$/;
/** Whose session it is, or null if that is no name of a session. */
export function agentOf(session: string): AgentId | null {
  const m = NAME.exec(session);
  if (!m) return null;
  return m[1] === undefined ? 'claude' : AGENTS.find(a => a.id === m[1])?.id ?? 'other';
}
function nameOf(session: string): string {
  const id = agentOf(session), known = AGENTS.find(a => a.id === id);
  if (known) return known.name;
  const word = session.split('.')[0]!.replaceAll('-', ' ');
  return word[0]!.toUpperCase() + word.slice(1);
}

/** A session without news for this long may have crashed. Agents often work for many minutes without any. */
const FORGET = 30 * 60_000;
const ASKING = 30_000;

/** Keeps track of all sessions of all agents. Times are in milliseconds. */
export class Agents {
  private readonly sessions = new Map<string, { state: AgentState; at: number }>();
  private readonly news = new Map<string, News>();

  report(session: string, state: AgentState, now: number): void {
    const before = this.sessions.get(session)?.state, name = nameOf(session);
    // Some agents also send a notice when they are done and wait for their next task.
    if (state === 'needs-you' && (before === 'done' || before === 'failed') && agentOf(session) !== 'other') return;
    // A question that was answered is no news, and neither is a task once the next one has begun.
    if (state === 'working' || this.asks(session)) this.news.delete(session);
    if (state === 'ended') { this.sessions.delete(session); return; }
    this.sessions.set(session, { state, at: now });
    if (state === 'done') this.news.set(session, { id: session, mood: 'done', text: `${name} is done!` });
    if (state === 'failed') this.news.set(session, { id: session, mood: 'trouble', text: `${name} ran into a problem.` });
    if (state === 'needs-you') this.news.set(session, { id: session, mood: 'question', text: `${name} is asking you something.` });
  }

  /** Whether a session is still waiting for your answer, as far as Poco knows. */
  asks(session: string): boolean { return this.sessions.get(session)?.state === 'needs-you'; }

  /** Forgets the sessions of agents that are not watched any more. */
  keep(watched: (id: AgentId) => boolean): void {
    for (const s of [...this.sessions.keys()]) if (!watched(agentOf(s)!)) { this.sessions.delete(s); this.news.delete(s); }
  }

  /** What Poco should show. A question only counts for a while, because nothing tells when you answered it. */
  current(now: number): 'working' | 'needs-you' | null {
    const busy = [...this.sessions.values()].filter(s => (s.state === 'working' || s.state === 'needs-you') && now - s.at < FORGET);
    if (busy.some(s => s.state === 'needs-you' && now - s.at < ASKING)) return 'needs-you';
    return busy.length ? 'working' : null;
  }

  /** What happened since the last time this was asked. */
  takeNews(): News[] {
    const news = [...this.news.values()];
    this.news.clear();
    return news;
  }
}
