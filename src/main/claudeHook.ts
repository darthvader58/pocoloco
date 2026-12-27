import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AgentState } from '../core/agents.ts';

export type Outcome = { ok: true } | { ok: false; reason: string };
type Loose = Record<string, unknown>;

/** Part of every command, so that Poco's hooks can be found again. */
const MARK = '.pocoloco/agents';
const EVENTS: readonly { event: string; state: AgentState; matcher?: string }[] = [
  { event: 'UserPromptSubmit', state: 'working' },
  { event: 'Stop', state: 'done' },
  { event: 'Notification', state: 'needs-you', matcher: 'permission_prompt|elicitation_dialog' },
  { event: 'SessionEnd', state: 'ended' },
];
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Notes one word for the session, and nothing else. It prints nothing, because Claude Code would
 * add that to the conversation, and it does nothing once Poco's folder is gone.
 */
const command = (state: AgentState, windows: boolean): string => (windows
  ? `$i=[Console]::In.ReadToEnd(); $d=Join-Path $env:USERPROFILE '${MARK}'; if (($i -match '"session_id"\\s*:\\s*"([A-Za-z0-9-]{1,100})"') -and (Test-Path $d)) { Set-Content -Path (Join-Path $d $Matches[1]) -Value '${state}' -ErrorAction SilentlyContinue }`
  : `{ id=$(sed -n 's/.*"session_id" *: *"\\([A-Za-z0-9-]\\{1,100\\}\\)".*/\\1/p' | head -n 1); d="$HOME/${MARK}"; if [ -n "$id" ] && [ -d "$d" ]; then echo ${state} > "$d/$id"; fi; } 2>/dev/null; exit 0`);

/** The hook groups of one event, or an error if the file holds something else there. */
function groupsOf(hooks: Loose, event: string): Loose[] {
  const groups = hooks[event] ?? [];
  if (!Array.isArray(groups) || !groups.every(isRecord)) throw new TypeError(`unexpected ${event} hooks`);
  return groups;
}
function hooksOf(settings: unknown): { rest: Loose; hooks: Loose } {
  if (!isRecord(settings)) throw new TypeError('unexpected settings');
  const { hooks = {} } = settings;
  if (!isRecord(hooks)) throw new TypeError('unexpected hooks');
  return { rest: settings, hooks };
}

/** Adds Poco's hooks to Claude Code's settings and keeps everything else. */
export function addHooks(settings: unknown, platform: NodeJS.Platform): object {
  const { rest, hooks } = hooksOf(removeHooks(settings)), windows = platform === 'win32', next = { ...hooks };
  for (const { event, state, matcher } of EVENTS) {
    const hook = { type: 'command', command: command(state, windows), shell: windows ? 'powershell' : 'bash', async: true, timeout: 5 };
    next[event] = [...groupsOf(hooks, event), { ...(matcher ? { matcher } : {}), hooks: [hook] }];
  }
  return { ...rest, hooks: next };
}

/** Takes out Poco's hooks and nothing else. */
export function removeHooks(settings: unknown): object {
  const { rest, hooks } = hooksOf(settings), next = { ...hooks };
  const isPocos = (h: unknown): boolean => isRecord(h) && typeof h['command'] === 'string' && h['command'].includes(MARK);
  let found = false;
  for (const event of Object.keys(hooks)) {
    const groups = groupsOf(hooks, event);
    if (!groups.some(g => Array.isArray(g['hooks']) && g['hooks'].some(isPocos))) continue;
    found = true;
    const left = groups.flatMap(g => {
      if (!Array.isArray(g['hooks']) || !g['hooks'].some(isPocos)) return [g];
      const others = g['hooks'].filter(h => !isPocos(h));
      return others.length ? [{ ...g, hooks: others }] : [];
    });
    if (left.length) next[event] = left; else delete next[event];
  }
  if (!found) return rest;
  const { hooks: _old, ...others } = rest;
  return Object.keys(next).length ? { ...rest, hooks: next } : others;
}

/** Reads the settings, changes them, and swaps the new file in, so that a crash cannot leave half a file. */
async function rewrite(home: string, change: (settings: unknown) => object): Promise<Outcome> {
  const file = join(home, '.claude', 'settings.json');
  try {
    // Many people keep this file elsewhere and link to it. The link has to stay.
    const target = await realpath(file).catch(() => file);
    const before = await readFile(target, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
    let after: string;
    try {
      const settings: unknown = before === null ? {} : JSON.parse(before), changed = change(settings);
      if (JSON.stringify(changed) === JSON.stringify(settings)) return { ok: true };
      after = `${JSON.stringify(changed, null, /\n([ \t]+)"/.exec(before ?? '')?.[1] ?? 2)}\n`;
    } catch {
      return { ok: false, reason: `Poco could not understand ${file}, so nothing was changed.` };
    }
    if (before !== null && !before.includes(MARK)) await copyFile(target, `${file}.before-poco`);
    const mode = before === null ? 0o600 : (await stat(target)).mode & 0o777, temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, after, { mode });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: `Poco could not change ${file}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

export async function installHook(home: string, platform: NodeJS.Platform): Promise<Outcome> {
  if (!await exists(join(home, '.claude'))) return { ok: false, reason: 'Claude Code was not found on this computer.' };
  const done = await rewrite(home, s => addHooks(s, platform));
  if (done.ok) await mkdir(join(home, MARK), { recursive: true });
  return done;
}

export async function uninstallHook(home: string): Promise<Outcome> {
  if (!await exists(join(home, '.claude', 'settings.json'))) return { ok: true };
  return rewrite(home, removeHooks);
}
