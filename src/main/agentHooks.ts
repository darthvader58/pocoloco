import { randomUUID } from 'node:crypto';
import { constants, copyFile, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AGENTS, type AgentId, type AgentState } from '../core/agents.ts';

export type Outcome = { ok: true } | { ok: false; reason: string };
type Loose = Record<string, unknown>;
type Platform = NodeJS.Platform;
/** What an agent calls something that happens, what that means for Poco, and which kinds of it count. */
type Event = readonly [event: string, state: AgentState, matcher?: string];

interface Kit {
  /** Where the agent keeps its things, and the file for hooks in there. Without the folder, the agent is not installed. */
  folder: string[];
  windows?: string[];
  file: string[];
  /** The file belongs to Poco alone. Otherwise it also holds your settings. */
  alone?: true;
  /** The agent wants a plain list of hooks for each event, without groups. */
  plain?: true;
  version?: 1;
  events: readonly Event[];
  hook: (command: { here: string; posix: string; windows: string }, event: string, platform: Platform) => Loose;
}
const QUESTIONS = 'permission_prompt|elicitation_dialog';
const usual: Kit['hook'] = ({ here }) => ({ type: 'command', command: here, timeout: 5 });
/** Follows what each agent's own guide says about hooks. OpenCode has none and gets a plugin instead. */
const KITS: Record<Exclude<AgentId, 'other' | 'opencode'>, Kit> = {
  claude: {
    folder: ['.claude'], file: ['settings.json'], events: [['UserPromptSubmit', 'working'], ['Stop', 'done'], ['Notification', 'needs-you', QUESTIONS], ['SessionEnd', 'ended']],
    hook: ({ posix, windows }, _event, platform) => ({ type: 'command', ...(platform === 'win32' ? { command: windows, shell: 'powershell' } : { command: posix, shell: 'bash' }), async: true, timeout: 5 }),
  },
  codex: {
    folder: ['.codex'], file: ['hooks.json'], events: [['UserPromptSubmit', 'working'], ['Stop', 'done'], ['PermissionRequest', 'needs-you'], ['SessionEnd', 'ended']],
    hook: ({ here }, event) => ({ type: 'command', command: here, timeout: event === 'SessionEnd' ? 3 : 5, statusMessage: 'Telling Poco' }),
  },
  grok: { folder: ['.grok'], file: ['hooks', 'pocoloco.json'], alone: true, events: [['UserPromptSubmit', 'working'], ['Stop', 'done'], ['StopFailure', 'failed'], ['Notification', 'needs-you'], ['SessionEnd', 'ended']], hook: usual },
  cursor: { folder: ['.cursor'], file: ['hooks.json'], plain: true, version: 1, events: [['beforeSubmitPrompt', 'working'], ['stop', 'done'], ['sessionEnd', 'ended']], hook: ({ here }) => ({ command: here, timeout: 5 }) },
  gemini: {
    folder: ['.gemini'], file: ['settings.json'], events: [['BeforeAgent', 'working'], ['AfterAgent', 'done'], ['Notification', 'needs-you', 'ToolPermission'], ['SessionEnd', 'ended']],
    hook: ({ here }) => ({ type: 'command', name: 'pocoloco', command: here, timeout: 5000 }),
  },
  copilot: {
    folder: ['.copilot'], file: ['hooks', 'pocoloco.json'], alone: true, plain: true, version: 1, events: [['userPromptSubmitted', 'working'], ['agentStop', 'done'], ['notification', 'needs-you', QUESTIONS], ['sessionEnd', 'ended']],
    hook: ({ posix, windows }) => ({ type: 'command', bash: posix, powershell: windows, timeoutSec: 5 }),
  },
  devin: { folder: ['.config', 'devin'], windows: ['AppData', 'Roaming', 'devin'], file: ['config.json'], events: [['UserPromptSubmit', 'working'], ['Stop', 'done'], ['PermissionRequest', 'needs-you'], ['SessionEnd', 'ended']], hook: usual },
};

/** Where an agent is installed, and which file Poco changes there. Other tools need none. */
export function placeOf(id: AgentId, home: string, platform: Platform): { folder: string; file: string } | null {
  if (id === 'other') return null;
  const kit = id === 'opencode' ? { folder: ['.config', 'opencode'], file: ['plugins', 'pocoloco.js'] } as const : KITS[id];
  const folder = join(home, ...(platform === 'win32' && 'windows' in kit && kit.windows || kit.folder));
  return { folder, file: join(folder, ...kit.file) };
}

// What the hooks run

const ABOUT = `# Notes what a coding agent is doing, so that Poco can tell you: one word for each session, and nothing else.
# It prints nothing, because some agents would add that to the conversation.
# Devin and Cursor run the hooks of Claude Code as well, and so does Grok, which calls its session sessionId.`;
const NOTE_SH = `#!/bin/sh
${ABOUT}
exec 2>/dev/null
LC_ALL=C; export LC_ALL
dir="\${0%/*}/agents"
input=$(cat)
[ -d "$dir" ] || exit 0
key='session_?[iI]d|conversation_id'
if [ "$1" = claude ]; then
  [ -z "$DEVIN_PROJECT_DIR" ] || exit 0
  case "$input" in *'"cursor_version"'*) exit 0;; esac
  key=session_id
fi
id=$(printf '%s\\n' "$input" | sed -nE 's/.*"('"$key"')" *: *"([A-Za-z0-9_-]{1,100})".*/\\2/p' | head -n 1)
[ -z "$id" ] || echo "$2" > "$dir/$1.$id"
exit 0
`;
const NOTE_PS1 = `${ABOUT}
param($agent, $state)
$text = [Console]::In.ReadToEnd()
$dir = Join-Path $env:USERPROFILE '.pocoloco\\agents'
$key = 'session_?id|conversation_id'
if ($agent -eq 'claude') {
  if ($env:DEVIN_PROJECT_DIR -or $text.Contains('"cursor_version"')) { return }
  $key = 'session_id'
}
if (($text -match ('"(?:' + $key + ')"\\s*:\\s*"([A-Za-z0-9_-]{1,100})"')) -and (Test-Path $dir)) {
  Set-Content -Path (Join-Path $dir ($agent + '.' + $Matches[1])) -Value $state -ErrorAction SilentlyContinue
}
`;
/** Runs in OpenCode, from version 1.18.29 on. Version 2 calls `setup`, and version 1 calls `server`. */
const plugin = (dir: string): string => `// Tells Poco what OpenCode is doing: one word for each session, and nothing else. See .pocoloco in your home folder.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = ${JSON.stringify(dir)};
const STATES = {
  'session.execution.started': 'working', 'session.execution.succeeded': 'done', 'session.execution.interrupted': 'done', 'session.execution.failed': 'failed',
  'permission.asked': 'needs-you', 'permission.replied': 'working', 'form.created': 'needs-you', 'form.replied': 'working', 'session.deleted': 'ended',
  'session.idle': 'done', 'session.error': 'failed',
};
const helpers = new Map();
/** \`parentOf\` tells which session a helper works for. Only the sessions that you talk to count. */
async function note(state, id, parentOf) {
  if (!state || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) return;
  if (!helpers.has(id)) helpers.set(id, Boolean(await Promise.resolve().then(() => parentOf(id)).catch(() => null)));
  if (helpers.get(id) || !existsSync(dir)) return;
  try { writeFileSync(join(dir, 'opencode.' + id), state + '\\n'); } catch { /* Poco is optional */ }
}

export default {
  id: 'pocoloco',
  setup(ctx) {
    const stop = new AbortController();
    (async () => {
      for await (const { type, data } of ctx.event.subscribe({ signal: stop.signal })) {
        // Version 2 also sends these two, but tells more with the others.
        if (type !== 'session.idle' && type !== 'session.error') await note(STATES[type], data?.sessionID ?? data?.form?.sessionID, async id => (await ctx.session.get({ sessionID: id }))?.parentID);
      }
    })().catch(() => {});
    return () => stop.abort();
  },
  async server({ client }) {
    return {
      async event({ event: { type, properties } }) {
        const state = type === 'session.status' ? { busy: 'working' }[properties?.status?.type] : STATES[type];
        await note(state, properties?.sessionID ?? properties?.info?.id, async id => (await client.session.get({ path: { id } }))?.data?.parentID);
      },
    };
  },
};
`;

/** What an agent runs when something happens. Once Poco's folder is gone it only reads what the agent sends, because some agents take it for a failure if nobody does. */
function commandFor(id: AgentId, state: AgentState, home: string, platform: Platform): { here: string; posix: string; windows: string } {
  const posix = `sh -c '[ ! -f "$0" ] || exec sh "$0" ${id} ${state}; cat >/dev/null' "$HOME/.pocoloco/note.sh"`;
  // Windows often forbids scripts, but not reading one and running its text.
  const script = `'${`${home}\\.pocoloco\\note.ps1`.replaceAll("'", "''")}'`, text = `if (Test-Path ${script}) { & ([scriptblock]::Create((Get-Content -Raw ${script}))) ${id} ${state} } else { [void][Console]::In.ReadToEnd() }`;
  // Claude Code starts PowerShell by itself. The others may use any shell.
  const windows = id === 'claude' ? text : `powershell -NoProfile -NonInteractive -Command "${text}"`;
  return { here: platform === 'win32' ? windows : posix, posix, windows };
}

// Changing an agent's settings

const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Poco 1.0 put the whole script into the hook. Your own hooks may write to Poco's folder too, and they stay. */
const isPocos = (h: unknown): boolean => isRecord(h) && Object.values(h).some(v => typeof v === 'string' && (/\.pocoloco[\\/]note\./.test(v) || (v.includes('.pocoloco/agents') && v.includes('session_id'))));

/** The entries of one event, or an error if the file holds something else there. */
function entriesOf(hooks: Loose, event: string): Loose[] {
  const entries = hooks[event] ?? [];
  if (!Array.isArray(entries) || !entries.every(isRecord)) throw new TypeError(`unexpected ${event} hooks`);
  return entries;
}
function hooksOf(settings: unknown): { rest: Loose; hooks: Loose } {
  if (!isRecord(settings)) throw new TypeError('unexpected settings');
  const { hooks = {} } = settings;
  if (!isRecord(hooks)) throw new TypeError('unexpected hooks');
  return { rest: settings, hooks };
}

/** Adds Poco's hooks to an agent's settings and keeps everything else. */
function addHooks(id: keyof typeof KITS, settings: unknown, home: string, platform: Platform): Loose {
  const kit = KITS[id], { rest, hooks } = hooksOf(removeHooks(settings)), next = { ...hooks };
  for (const [event, state, matcher] of kit.events) {
    const hook = kit.hook(commandFor(id, state, home, platform), event, platform), kind = matcher ? { matcher } : {};
    next[event] = [...entriesOf(hooks, event), kit.plain ? { ...kind, ...hook } : { ...kind, hooks: [hook] }];
  }
  return { ...(kit.version ? { version: kit.version } : {}), ...rest, hooks: next };
}

/** Takes out Poco's hooks and nothing else. */
function removeHooks(settings: unknown): Loose {
  const { rest, hooks } = hooksOf(settings), next = { ...hooks };
  const holdsPocos = (e: Loose): boolean => isPocos(e) || (Array.isArray(e['hooks']) && e['hooks'].some(isPocos));
  let found = false;
  for (const event of Object.keys(hooks)) {
    const entries = entriesOf(hooks, event);
    if (!entries.some(holdsPocos)) continue;
    found = true;
    const left = entries.flatMap(e => {
      if (!holdsPocos(e)) return [e];
      const others = Array.isArray(e['hooks']) ? e['hooks'].filter(h => !isPocos(h)) : [];
      return others.length ? [{ ...e, hooks: others }] : [];
    });
    if (left.length) next[event] = left; else delete next[event];
  }
  if (!found) return rest;
  const { hooks: _old, ...others } = rest;
  return Object.keys(next).length ? { ...rest, hooks: next } : others;
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);
/** The text of a file, or null if there is none. */
const read = (file: string): Promise<string | null> => readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });

/** Swaps the new file in, so that a crash cannot leave half a file, and a link in its place is replaced instead of followed. */
async function swapIn(file: string, make: (temporary: string) => Promise<void>): Promise<void> {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await make(temporary);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
const write = (file: string, text: string, mode: number): Promise<void> => swapIn(file, temporary => writeFile(temporary, text, { mode, flag: 'wx' }));
const failed = (file: string, e: unknown): Outcome => ({ ok: false, reason: `Poco could not change ${file}: ${e instanceof Error ? e.message : String(e)}` });

/** Reads the settings that you share with Poco, changes them, and saves them. */
async function rewrite(file: string, change: (settings: unknown) => Loose): Promise<Outcome> {
  try {
    // Many people keep this file elsewhere and link to it. The link has to stay.
    const target = await realpath(file).catch(() => file), before = await read(target);
    let after: string, mine = false;
    try {
      const settings: unknown = before === null ? {} : JSON.parse(before), changed = change(settings);
      if (JSON.stringify(changed) === JSON.stringify(settings)) return { ok: true };
      mine = JSON.stringify(removeHooks(settings)) === JSON.stringify(settings);
      after = `${JSON.stringify(changed, null, /\n([ \t]+)"/.exec(before ?? '')?.[1] ?? 2)}${before && !before.endsWith('\n') ? '' : '\n'}`;
    } catch {
      return { ok: false, reason: `Poco could not understand ${file}, so nothing was changed.` };
    }
    // Only a file without any of Poco's hooks is worth keeping.
    if (before !== null && mine) await swapIn(`${file}.before-poco`, temporary => copyFile(target, temporary, constants.COPYFILE_EXCL));
    await write(target, after, before === null ? 0o600 : (await stat(target)).mode & 0o777);
    return { ok: true };
  } catch (e) {
    return failed(file, e);
  }
}

/** Starts watching an agent. */
export async function connect(id: AgentId, home: string, platform: Platform): Promise<Outcome> {
  const place = placeOf(id, home, platform), dir = join(home, '.pocoloco', 'agents');
  if (place && !await exists(place.folder)) return { ok: false, reason: `${AGENTS.find(a => a.id === id)!.product} was not found on this computer.` };
  let done: Outcome = { ok: true };
  try {
    await mkdir(dir, { recursive: true });
    if (!place) return done;
    if (id === 'opencode' || KITS[id as keyof typeof KITS].alone) {
      const old = await read(place.file);
      if (old !== null && !old.includes('.pocoloco')) return { ok: false, reason: `${place.file} is not from Poco, so nothing was changed.` };
      await mkdir(dirname(place.file), { recursive: true });
      await write(place.file, id === 'opencode' ? plugin(dir) : `${JSON.stringify(addHooks(id as keyof typeof KITS, {}, home, platform), null, 2)}\n`, 0o600);
    } else done = await rewrite(place.file, s => addHooks(id as keyof typeof KITS, s, home, platform));
    const [name, script] = platform === 'win32' ? ['note.ps1', NOTE_PS1] : ['note.sh', NOTE_SH], file = join(home, '.pocoloco', name);
    if (done.ok && await read(file) !== script) await write(file, script, 0o600);
    return done;
  } catch (e) {
    return failed(place?.file ?? dir, e);
  }
}

/** Stops watching an agent, and takes out everything that Poco added there. */
export async function disconnect(id: AgentId, home: string, platform: Platform): Promise<Outcome> {
  const place = placeOf(id, home, platform);
  if (!place || !await exists(place.file)) return { ok: true };
  if (id !== 'opencode' && !KITS[id as keyof typeof KITS].alone) return rewrite(place.file, removeHooks);
  try {
    if ((await read(place.file))?.includes('.pocoloco')) await rm(place.file);
    return { ok: true };
  } catch (e) {
    return failed(place.file, e);
  }
}

/** Brings hooks from an older Poco up to date. Hooks that you took out by hand do not come back. */
export async function refresh(id: AgentId, home: string, platform: Platform): Promise<Outcome> {
  const place = placeOf(id, home, platform);
  if (place && !(await read(place.file).catch(() => null))?.includes('.pocoloco')) return { ok: true };
  return connect(id, home, platform);
}
