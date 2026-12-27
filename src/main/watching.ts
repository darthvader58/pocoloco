import { join } from 'node:path';
import { AGENT_IDS, type AgentId } from '../core/agents.ts';
import { LongCommands } from '../core/commands.ts';
import { NewsDesk } from '../core/news.ts';
import type { Settings } from '../core/settings.ts';
import { connect, disconnect, refresh } from './agentHooks.ts';
import { AgentWatch } from './agentWatch.ts';
import type { ProcessList } from './processes.ts';

/** How often running programs are listed. Nobody waits for the second. */
const LIST_EVERY = 10_000;

/** Keeps an eye on everything that you asked Poco to watch, and puts what happened on the news desk. */
export class Watching {
  readonly desk = new NewsDesk();
  /** Why an agent could not be connected, if that failed. */
  problem = '';
  private readonly o: { home: string; platform: NodeJS.Platform; processes: ProcessList };
  private readonly folder: AgentWatch;
  private commands = new LongCommands();
  private listedAt = -Infinity;
  private listing = false;

  constructor(o: Watching['o']) {
    this.o = o;
    this.folder = new AgentWatch(join(o.home, '.pocoloco', 'agents'));
  }

  /** What the agents are doing, for as long as that is worth showing. */
  state(now: number): 'working' | 'needs-you' | null { return this.folder.agents.current(now); }

  /** Call about once a second. */
  look(now: number, { watch }: Settings): void {
    const { agents } = this.folder;
    this.folder.read(now, id => watch.agents[id]);
    this.desk.add(agents.takeNews());
    this.desk.drop(n => n.mood === 'question' && !agents.asks(n.id));
    if (!watch.commands) { this.commands = new LongCommands(); this.listedAt = -Infinity; this.o.processes.stop(); return; }
    if (this.listing || now - this.listedAt < LIST_EVERY) return;
    this.listing = true;
    this.listedAt = now;
    const { commands } = this;
    void this.o.processes.read().then(list => { if (list && commands === this.commands) this.desk.add(commands.look(list, watch.commandMinutes)); }).finally(() => { this.listing = false; });
  }

  /** Connects and disconnects agents after a change of the settings. Gives back the ones that could not be connected. */
  async change(before: Settings, after: Settings): Promise<AgentId[]> {
    const { home, platform } = this.o, failed: AgentId[] = [];
    for (const id of AGENT_IDS) {
      const on = after.watch.agents[id];
      if (on === before.watch.agents[id]) continue;
      const result = await (on ? connect : disconnect)(id, home, platform);
      this.problem = result.ok ? '' : result.reason;
      if (!result.ok) failed.push(id);
    }
    return failed;
  }

  /** Brings the hooks of an older Poco up to date. */
  async start({ watch }: Settings): Promise<void> {
    for (const id of AGENT_IDS) if (watch.agents[id]) await refresh(id, this.o.home, this.o.platform);
  }

  stop(): void { this.o.processes.stop(); }
}
