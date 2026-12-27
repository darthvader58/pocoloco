import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { readdir, readFile, readlink } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Proc } from '../core/commands.ts';

/** Lists the running programs, by name only. `read` gives null if that did not work this time. `every` is how many milliseconds should pass between two looks. */
export interface ProcessList { read(): Promise<Proc[] | null>; stop(): void; readonly every: number }

/** Reads times such as `1-02:03:04` and `12:34.56`. */
const seconds = (time: string): number => {
  const [days, clock] = time.includes('-') ? time.split('-') as [string, string] : ['0', time];
  return Number(days) * 86_400 + clock.split(':').reduce((all, part) => all * 60 + Number(part), 0);
};

export const fromPs = (text: string): Proc[] => text.split('\n').flatMap(line => {
  const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+([\d:-]+)\s+([\d:.-]+)\s+(.+?)\s*$/.exec(line);
  return m ? [{ pid: Number(m[1]), parent: Number(m[2]), group: Number(m[3]), tty: m[4]!.startsWith('?') ? null : m[4]!, age: seconds(m[5]!), cpu: seconds(m[6]!), name: m[7]!.split('/').pop()! }] : [];
});

/** Linux counts processor time in hundredths of a second. `uptime` is in seconds. */
export function fromStat(text: string, uptime: number): Proc | null {
  const open = text.indexOf('('), close = text.lastIndexOf(')'), f = text.slice(close + 2).split(' ');
  if (open < 0 || f.length < 20) return null;
  const tty = f[4]!;
  return { pid: parseInt(text, 10), parent: Number(f[1]), group: Number(f[2]), tty: tty === '0' ? null : tty, name: text.slice(open + 1, close), age: uptime - Number(f[19]) / 100, cpu: (Number(f[11]) + Number(f[12])) / 100 };
}

export const fromWindows = (text: string): Proc[] => text.split(/\r?\n/).flatMap(line => {
  const [pid, parent, age, cpu, name] = line.split('\t');
  return name && Number(pid) > 0 ? [{ pid: Number(pid), parent: Number(parent), group: null, tty: null, age: Number(age), cpu: Number(cpu), name }] : [];
});

const mac: ProcessList = {
  every: 10_000,
  // Some countries write a comma instead of a point.
  read: () => new Promise(done => { execFile('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,tty=,etime=,time=,comm='], { env: { LC_ALL: 'C' }, timeout: 10_000, maxBuffer: 16e6 }, (e, out) => done(e ? null : fromPs(out))); }),
  stop() {},
};

/** On Linux, programs made with Node all call themselves "MainThread". Then the name of their file says more. */
const named = async (p: Proc | null): Promise<Proc | null> => (p && /^(node-)?MainThread$/.test(p.name) ? { ...p, name: await readlink(`/proc/${p.pid}/exe`).then(f => basename(f).replace(/ \(deleted\)$/, ''), () => 'node') } : p);

const linux: ProcessList = {
  every: 10_000,
  async read() {
    try {
      const [names, uptime] = await Promise.all([readdir('/proc'), readFile('/proc/uptime', 'utf8')]);
      // A program can end while the list is being read.
      const all = await Promise.all(names.filter(n => /^\d+$/.test(n)).map(n => readFile(`/proc/${n}/stat`, 'utf8').then(t => named(fromStat(t, parseFloat(uptime))), () => null)));
      return all.filter(p => p !== null);
    } catch { return null; }
  },
  stop() {},
};

const END = '--';
/** Starting PowerShell takes long, so one stays open and answers each time it gets a line. Numbers are written the same way in every country. */
const ASK = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$c = [Globalization.CultureInfo]::InvariantCulture
$line = '{0}{5}{1}{5}{2:0.0}{5}{3:0.00}{5}{4}{6}'
while ($null -ne [Console]::In.ReadLine()) {
  $now = Get-Date
  $out = New-Object Text.StringBuilder
  foreach ($p in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate,KernelModeTime,UserModeTime) {
    $age = if ($p.CreationDate) { ($now - $p.CreationDate).TotalSeconds } else { 0 }
    [void]$out.Append([string]::Format($c, $line, $p.ProcessId, $p.ParentProcessId, $age, ($p.KernelModeTime + $p.UserModeTime) / 1e7, $p.Name, [char]9, [char]10))
  }
  [Console]::Out.Write($out.ToString() + '${END}' + [char]10)
  [Console]::Out.Flush()
}`;
function windows(): ProcessList {
  let shell: ChildProcess | null = null, text = '', answer: ((list: Proc[] | null) => void) | null = null;
  const finish = (list: Proc[] | null): void => { const tell = answer; answer = null; text = ''; tell?.(list); };
  const open = (): ChildProcess => {
    const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ASK], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    child.stdout!.setEncoding('utf8').on('data', (part: string) => { text += part; if (text.trimEnd().endsWith(`\n${END}`)) finish(fromWindows(text)); });
    child.stdin!.on('error', () => {});
    const gone = (): void => { if (shell === child) { shell = null; finish(null); } };
    child.on('error', gone).on('exit', gone);
    return child;
  };
  return {
    // Here one look takes about 0.1 seconds of processor time, ten times as much as elsewhere.
    every: 30_000,
    read: () => new Promise(done => {
      if (answer) { done(null); return; }
      answer = done;
      shell ??= open();
      shell.stdin!.write('\n');
    }),
    stop() { const child = shell; shell = null; child?.kill(); finish(null); },
  };
}

export const processList = (platform: NodeJS.Platform): ProcessList => (platform === 'win32' ? windows() : platform === 'linux' ? linux : mac);
