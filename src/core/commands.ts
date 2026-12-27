import type { News } from './news.ts';

/** One running program. `age` and `cpu` are in seconds. Windows knows no groups and no terminals, so there both are null. */
export interface Proc { pid: number; parent: number; group: number | null; tty: string | null; name: string; age: number; cpu: number }

export const words = (text: string): Set<string> => new Set(text.split(/\s+/));
const SHELLS = words('sh bash zsh fish dash ksh tcsh csh nu xonsh elvish pwsh powershell cmd');
/** They only start something else, which is what you are waiting for. */
const WRAPPERS = words('sudo doas su login time env nice caffeinate');
/** Programs that stay open until you leave them. */
const YOURS = words(`vi vim nvim nano emacs emacsclient hx micro less more most man bat top htop btop atop k9s lazygit lazydocker tig watch ssh mosh mosh-client
  telnet tmux screen zellij script claude codex grok gemini copilot opencode devin amp aider goose droid auggie kiro kiro-cli cursor-agent agy crush qwen warp oz`);
/** On Windows, only what one of these started was started by you. */
const TERMINALS = words('explorer windowsterminal openconsole conhost warp code code-insiders cursor windsurf wezterm-gui alacritty hyper tabby mintty conemuc conemuc64 idea64 pycharm64 webstorm64 goland64 rider64 clion64');

/** The name of a program, without its folder and without the dash of a login shell. */
export const plain = (p: Proc): string => p.name.replace(/^.*[\\/]/, '').replace(/^-/, '').replace(/\.exe$/i, '');
const is = (set: Set<string>, p: Proc): boolean => set.has(plain(p).toLowerCase());
export const isShell = (p: Proc): boolean => is(SHELLS, p);
export const isWrapper = (p: Proc): boolean => is(WRAPPERS, p);
/** What `sudo` and the like have started. */
export function firstCommand(p: Proc, procs: readonly Proc[]): Proc {
  for (let i = 0; i < 5 && isWrapper(p); i++) { const kid = procs.find(k => k.parent === p.pid); if (!kid) break; p = kid; }
  return p;
}

/** Writes a time as `2 hours 5 minutes`. */
export function long(seconds: number): string {
  const all = Math.floor(seconds / 60), hours = Math.floor(all / 60), minutes = all % 60, some = (n: number, unit: string) => (n ? [`${n} ${unit}${n === 1 ? '' : 's'}`] : []);
  return [...some(hours, 'hour'), ...some(minutes, 'minute')].join(' ');
}

/** Notices when a command that ran for a long time in a terminal has ended. It only knows the names of programs. */
export class LongCommands {
  private running = new Map<number, { name: string; age: number; shell: number }>();

  /** Shows what is running now, and gives back what ended since the last time. `limit` is in minutes. */
  look(procs: readonly Proc[], limit: number): News[] {
    const by = new Map(procs.map(p => [p.pid, p])), kids = new Map<number, Proc[]>(), next: LongCommands['running'] = new Map(), news: News[] = [];
    for (const p of procs) { const all = kids.get(p.parent); if (all) all.push(p); else kids.set(p.parent, [p]); }
    const up = (p: Proc): Proc | undefined => (p.parent === p.pid ? undefined : by.get(p.parent));
    /** A shell that runs a script keeps what it starts in its own group. One that you type in does not. */
    const script = (p: Proc): boolean => is(SHELLS, p) && p.group === p.pid && (kids.get(p.pid) ?? []).some(k => k.group === p.group);
    /** The first shell of the terminal if you type in this one, or null if a program is using it. */
    const typedIn = (shell: Proc): Proc | null => {
      if (!is(SHELLS, shell) || script(shell) || (shell.group !== null && shell.tty === null)) return null;
      let first = shell, p = up(shell), steps = 0;
      for (; p && steps++ < 50 && (is(WRAPPERS, p) || (is(SHELLS, p) && !script(p))); p = up(p)) if (is(SHELLS, p)) first = p;
      if (shell.group === null && !(p && is(TERMINALS, p))) return null;
      for (; p && steps++ < 50; p = up(p)) if (is(SHELLS, p) && p.tty === shell.tty) return null;
      return first;
    };
    /** What to call a command, or null if nobody waits for it. */
    const name = (p: Proc): string | null => {
      const what = firstCommand(p, procs);
      if (is(SHELLS, what)) return script(what) ? 'A script' : null;
      return is(YOURS, what) ? null : plain(what);
    };
    for (const p of procs) {
      const before = this.running.get(p.pid);
      if (before && p.age >= before.age - 2) { next.set(p.pid, { ...before, age: p.age }); continue; }
      const shell = up(p);
      if (!shell || (p.group !== null && (p.group !== p.pid || p.tty !== shell.tty))) continue;
      const first = typedIn(shell), called = first && name(p);
      if (called) next.set(p.pid, { name: called, age: p.age, shell: first.pid });
    }
    for (const [pid, c] of this.running) {
      // When the terminal was closed, you ended the command yourself.
      const same = next.get(pid), ended = !same || same.age < c.age - 2;
      if (ended && c.age >= limit * 60 && by.has(c.shell)) news.push({ id: `command.${pid}`, mood: 'done', text: `${c.name} finished after ${long(c.age)}.` });
    }
    this.running = next;
    return news;
  }
}
