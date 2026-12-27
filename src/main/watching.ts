import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { AGENT_IDS, type AgentId } from '../core/agents.ts';
import { LongCommands, type Proc } from '../core/commands.ts';
import { LoadAlarm } from '../core/load.ts';
import { NewsDesk } from '../core/news.ts';
import type { Settings } from '../core/settings.ts';
import { connect, disconnect, refresh } from './agentHooks.ts';
import { AgentWatch } from './agentWatch.ts';
import type { ProcessList } from './processes.ts';

/** Keeps an eye on everything that you asked Poco to watch, and puts what happened on the news desk. */
export class Watching {
  readonly desk = new NewsDesk();
  /** Why an agent could not be connected, if that failed. */
  problem = '';
  private readonly o: { home: string; platform: NodeJS.Platform; processes: ProcessList; cores?: number };
  private readonly folder: AgentWatch;
  private commands: LongCommands | null = null;
  private alarm: LoadAlarm | null = null;
  private listedAt = -Infinity;
  private listing = false;

  constructor(o: Watching['o']) {
    this.o = o;
    this.folder = new AgentWatch(join(o.home, '.pocoloco', 'agents'));
  }

  /** What the agents are doing, for as long as that is worth showing. */
  state(now: number): 'working' | 'needs-you' | null { return this.folder.agents.current(now); }

  /** The programs that Poco warned about in the last half hour. */
  recent(now: number): string[] { return this.alarm?.recent(now) ?? []; }

  /** Call about once a second. */
  look(now: number, { watch }: Settings): void {
    const { agents } = this.folder;
    this.folder.read(now, id => watch.agents[id]);
    this.desk.add(agents.takeNews());
    this.desk.drop(n => n.mood === 'question' && !agents.asks(n.id));
    this.commands = watch.commands ? this.commands ?? new LongCommands() : null;
    this.alarm = watch.load ? this.alarm ?? new LoadAlarm() : null;
    if (!watch.commands && !watch.load) { this.listedAt = -Infinity; this.o.processes.stop(); return; }
    if (this.listing || now - this.listedAt < this.o.processes.every) return;
    this.listing = true;
    this.listedAt = now;
    void this.o.processes.read().then(list => { if (list) this.compare(list, now, watch); }).finally(() => { this.listing = false; });
  }

  /** Finds out what is new in the list of running programs. */
  private compare(list: Proc[], now: number, watch: Settings['watch']): void {
    const { desk } = this, cores = (this.o.cores ?? availableParallelism()) * watch.loadPercent / 100;
    for (const n of this.alarm?.look(list, now, { cores, minutes: watch.loadMinutes, ignored: watch.ignored }) ?? []) {
      // Nobody has heard the warning yet, so there is nothing to take back.
      if (n.mood === 'calm' && desk.has(n.id)) desk.drop(x => x.id === n.id); else desk.add([n]);
    }
    // If a busy command ends, this tells more and takes the place of the other news.
    desk.add(this.commands?.look(list, watch.commandMinutes) ?? []);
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
