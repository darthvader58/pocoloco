import { firstCommand, isShell, isWrapper, plain, words, type Proc } from './commands.ts';
import type { News } from './news.ts';

/** `cores` is how many busy processor cores are too many, and `minutes` for how long. */
export interface Limits { cores: number; minutes: number; ignored: readonly string[] }
/** One app or command that is busy right now. Times are in milliseconds, and `work` is in seconds of one core. */
interface Heat { name: string; command: boolean; since: number; low: number | null; work: number; warned: boolean }

/** They start everything else, so what they started does not belong to them. */
const LAUNCHERS = words(`launchd systemd init kthreadd explorer services wininit winlogon svchost sihost userinit runtimebroker gnome-shell plasmashell kwin_x11 kwin_wayland
  xfce4-session xfce4-panel cinnamon sway hyprland i3 dockerd containerd containerd-shim-runc-v2 tmux screen zellij`);
/** Docker and similar apps on a Mac or on Windows do all their work in one of these. */
const MACHINES = /^(com\.apple\.Virtualization\.VirtualMachine|vmmem(WSL)?|qemu-system-.*)$/i;
export const MACHINE = 'A virtual machine';
/** Shorter breaks do not count as calm. */
const CALM = 60_000;
const AGAIN = 30 * 60_000;

/** Notices when an app or a command keeps many processor cores busy for long, and when it stops doing that. */
export class LoadAlarm {
  private readonly kind: string;
  private last: { at: number; procs: Map<number, Proc> } | null = null;
  private readonly heat = new Map<number, Heat>();
  private readonly told = new Map<string, number>();

  /** `kind` keeps the news of different alarms apart. */
  constructor(kind = 'command') { this.kind = kind; }

  /** The programs that Poco warned about in the last half hour. */
  recent(now: number): string[] { return [...this.told].filter(([, at]) => now - at < AGAIN).map(([name]) => name); }

  /** Shows what is running now, and gives back what is new since the last time. */
  look(procs: readonly Proc[], now: number, { cores, minutes, ignored }: Limits): News[] {
    const by = new Map(procs.map(p => [p.pid, p])), { last } = this, passed = last ? (now - last.at) / 1000 : 0;
    this.last = { at: now, procs: by };
    // The computer slept, or this is the first look.
    if (!last || passed <= 0 || passed > 60) { for (const [pid, h] of this.heat) if (!h.warned) this.heat.delete(pid); return []; }

    /** The app or command that a program belongs to. */
    const top = (p: Proc): Proc => {
      for (let i = 0; i < 50; i++) {
        const parent = by.get(p.parent);
        // On Windows the number of a parent that is gone can belong to a younger program.
        if (!parent || parent.pid <= 1 || parent.pid === p.pid || parent.age < p.age - 2 || isShell(parent) || LAUNCHERS.has(plain(parent).toLowerCase())) break;
        p = parent;
      }
      return p;
    };
    const work = new Map<Proc, number>();
    for (const p of procs) {
      const before = last.procs.get(p.pid), same = before && p.age >= before.age - 2;
      const spent = same ? p.cpu - before.cpu : p.age <= passed + 2 ? p.cpu : 0;
      if (spent > 0) { const owner = top(p); work.set(owner, (work.get(owner) ?? 0) + spent); }
    }

    const news: News[] = [], tell = (pid: number, mood: News['mood'], text: string): void => { news.push({ id: `${this.kind}.${pid}`, mood, text }); };
    for (const [pid, h] of this.heat) {
      const p = by.get(pid), before = last.procs.get(pid);
      if (p && !(before && p.age < before.age - 2)) continue;
      this.heat.delete(pid);
      // An app is closed by you. A command ends by itself.
      if (h.warned && h.command && !ignored.includes(h.name)) tell(pid, 'done', `${h.name} is finished.`);
    }
    for (const p of procs) {
      const spent = work.get(p) ?? 0, busy = spent / passed >= cores;
      let h = this.heat.get(p.pid);
      if (!h && !busy) continue;
      const shell = by.get(p.parent);
      const name = plain(isWrapper(p) ? firstCommand(p, procs) : p);
      h ??= { name: MACHINES.test(name) ? MACHINE : name, command: shell !== undefined && isShell(shell), since: now - passed * 1000, low: null, work: 0, warned: false };
      if (ignored.includes(h.name)) { this.heat.delete(p.pid); continue; }
      this.heat.set(p.pid, h);
      h.work += spent;
      h.low = busy ? null : h.low ?? now;
      if (h.low !== null && now - h.low >= CALM) {
        this.heat.delete(p.pid);
        if (h.warned) tell(p.pid, 'calm', `${h.name} has calmed down.`);
      } else if (busy && !h.warned && now - h.since >= minutes * 60_000 && now - (this.told.get(h.name) ?? -Infinity) >= AGAIN) {
        const average = Math.max(1, Math.round(h.work / ((now - h.since) / 1000)));
        h.warned = true;
        this.told.set(h.name, now);
        tell(p.pid, 'hot', `${h.name} has kept about ${average} processor core${average === 1 ? '' : 's'} busy for ${minutes} minute${minutes === 1 ? '' : 's'}.`);
      }
    }
    return news;
  }
}
