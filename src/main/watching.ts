import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { AGENT_IDS, type AgentId } from '../core/agents.ts';
import { LongCommands, type Proc } from '../core/commands.ts';
import { LoadAlarm, MACHINE, type Limits } from '../core/load.ts';
import { NewsDesk, type News } from '../core/news.ts';
import type { Settings } from '../core/settings.ts';
import { connect, disconnect, refresh } from './agentHooks.ts';
import { AgentWatch } from './agentWatch.ts';
import type { DockerWatch } from './docker.ts';
import type { KubeWatch } from './kubernetes.ts';
import type { ProcessList } from './processes.ts';

interface Sources {
  home: string;
  platform: NodeJS.Platform;
  processes: ProcessList;
  docker: Pick<DockerWatch, 'connected' | 'look' | 'recent' | 'stop'>;
  kubernetes: Pick<KubeWatch, 'note' | 'look' | 'recent' | 'stop'>;
  /** How many processor cores this computer has. */
  cores?: number;
}

/** Keeps an eye on everything that you asked Poco to watch, and puts what happened on the news desk. */
export class Watching {
  readonly desk = new NewsDesk();
  /** Why an agent could not be connected, if that failed. */
  problem = '';
  private readonly o: Sources;
  private readonly folder: AgentWatch;
  private commands: LongCommands | null = null;
  private alarm: LoadAlarm | null = null;
  private listedAt = -Infinity;
  private listing = false;
  private wants = { docker: false, kubernetes: false };

  constructor(o: Sources) {
    this.o = o;
    this.folder = new AgentWatch(join(o.home, '.pocoloco', 'agents'));
  }

  /** Why there is nothing to see right now, although you switched it on. */
  get notes(): { docker: string; kubernetes: string } {
    const { docker, kubernetes } = this.o;
    return { docker: this.wants.docker && !docker.connected ? 'Docker is not running on this computer. Poco notices when it starts.' : '', kubernetes: this.wants.kubernetes ? kubernetes.note : '' };
  }

  /** What the agents are doing, for as long as that is worth showing. */
  state(now: number): 'working' | 'needs-you' | null { return this.folder.agents.current(now); }

  /** The programs, containers and pods that Poco warned about in the last half hour. */
  recent(now: number): string[] { return [...this.alarm?.recent(now) ?? [], ...this.o.docker.recent(now), ...this.o.kubernetes.recent(now)]; }

  /** Call about once a second. */
  look(now: number, { watch }: Settings): void {
    const { agents } = this.folder;
    this.wants = watch;
    this.folder.read(now, id => watch.agents[id]);
    this.desk.add(agents.takeNews());
    this.desk.drop(n => n.mood === 'question' && !agents.asks(n.id));
    const { docker, kubernetes } = this.o, cores = (this.o.cores ?? availableParallelism()) * watch.loadPercent / 100;
    const limits: Limits = { cores, minutes: watch.loadMinutes, ignored: watch.ignored }, load = watch.load ? limits : null;
    if (watch.docker) this.tell(docker.look(now, { minutes: watch.commandMinutes, load })); else docker.stop();
    if (watch.kubernetes) this.tell(kubernetes.look(now, load)); else kubernetes.stop();
    this.commands = watch.commands ? this.commands ?? new LongCommands() : null;
    this.alarm = watch.load ? this.alarm ?? new LoadAlarm() : null;
    if (!watch.commands && !watch.load) { this.listedAt = -Infinity; this.o.processes.stop(); return; }
    if (this.listing || now - this.listedAt < this.o.processes.every) return;
    this.listing = true;
    this.listedAt = now;
    void this.o.processes.read().then(list => { if (list) this.compare(list, now, limits, watch.commandMinutes); }).finally(() => { this.listing = false; });
  }

  /** Finds out what is new in the list of running programs. */
  private compare(list: Proc[], now: number, limits: Limits, commandMinutes: number): void {
    // Poco knows which container it is, and that says more.
    const ignored = this.o.docker.connected ? [...limits.ignored, MACHINE] : limits.ignored;
    this.tell(this.alarm?.look(list, now, { ...limits, ignored }) ?? []);
    // If a busy command ends, this tells more and takes the place of the other news.
    this.tell(this.commands?.look(list, commandMinutes) ?? []);
  }

  private tell(news: readonly News[]): void {
    const { desk } = this;
    for (const n of news) {
      // Nobody has heard the warning yet, so there is nothing to take back.
      if (n.mood === 'calm' && desk.has(n.id)) desk.drop(x => x.id === n.id); else desk.add([n]);
    }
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

  stop(): void { for (const x of [this.o.processes, this.o.docker, this.o.kubernetes]) x.stop(); }
}
