/** What a Claude Code session is doing. */
export type AgentState = 'working' | 'done' | 'needs-you' | 'ended';
export const AGENT_STATES: readonly AgentState[] = ['working', 'done', 'needs-you', 'ended'];

/** A session without news for this long may have crashed. Claude Code often works for many minutes without any. */
const FORGET = 30 * 60_000;
const ASKING = 30_000;

/** Keeps track of all Claude Code sessions. Times are in milliseconds. */
export class Agents {
  private readonly sessions = new Map<string, { state: AgentState; at: number }>();
  private done = false;
  private asked = false;

  report(session: string, state: AgentState, now: number): void {
    if (state === 'ended') { this.sessions.delete(session); return; }
    this.sessions.set(session, { state, at: now });
    if (state === 'done') this.done = true;
    if (state === 'needs-you') this.asked = true;
  }

  /** What Poco should show. A question only counts for a while, because nothing tells when you answered it. */
  current(now: number): 'working' | 'needs-you' | null {
    const busy = [...this.sessions.values()].filter(s => s.state !== 'done' && now - s.at < FORGET);
    if (busy.some(s => s.state === 'needs-you' && now - s.at < ASKING)) return 'needs-you';
    return busy.length ? 'working' : null;
  }

  /** Whether a session finished since the last time this was asked. */
  takeDone(): boolean {
    const { done } = this;
    this.done = false;
    return done;
  }

  /** Whether a session asked you something since the last time this was asked. */
  takeAsk(): boolean {
    const { asked } = this;
    this.asked = false;
    return asked;
  }
}
