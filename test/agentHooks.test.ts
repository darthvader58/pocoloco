import { execFile } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { AGENTS, type AgentId } from '../src/core/agents.ts';
import { connect, disconnect, placeOf, refresh } from '../src/main/agentHooks.ts';

type Loose = Record<string, any>;
const HERE = process.platform, posix = HERE !== 'win32';
/** These share a file with your own settings. The others look into a folder, where Poco has a file alone. */
const SHARED = ['claude', 'codex', 'cursor', 'gemini', 'devin'] as const, ALONE = ['grok', 'copilot', 'opencode'] as const;
const EVENTS: Record<string, string[]> = {
  claude: ['UserPromptSubmit', 'Stop', 'Notification', 'SessionEnd'], codex: ['UserPromptSubmit', 'Stop', 'PermissionRequest', 'SessionEnd'],
  grok: ['UserPromptSubmit', 'Stop', 'StopFailure', 'Notification', 'SessionEnd'], cursor: ['beforeSubmitPrompt', 'stop', 'sessionEnd'],
  gemini: ['BeforeAgent', 'AfterAgent', 'Notification', 'SessionEnd'], copilot: ['userPromptSubmitted', 'agentStop', 'notification', 'sessionEnd'],
  devin: ['UserPromptSubmit', 'Stop', 'PermissionRequest', 'SessionEnd'],
};
const mine = {
  model: 'opus', permissions: { allow: ['Bash(ls)'] },
  hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], stop: [{ command: 'say done' }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './check.sh' }] }] },
};
const original = `${JSON.stringify(mine, null, 2)}\n`;

/** A pretend home folder in which one agent is installed. */
const homeWith = (id: AgentId, text: string | null = null, platform: NodeJS.Platform = HERE) => {
  const home = mkdtempSync(join(tmpdir(), 'poco-home-')), { folder, file } = placeOf(id, home, platform)!;
  mkdirSync(folder, { recursive: true });
  if (text !== null) writeFileSync(file, text);
  return { home, file, folder, read: () => readFileSync(file, 'utf8'), json: () => JSON.parse(readFileSync(file, 'utf8')) as Loose };
};
/** The hook that Poco added for an event, whatever the agent wraps around it. */
const hookOf = (settings: Loose, event: string): Loose => {
  const last = settings['hooks'][event].at(-1) as Loose;
  return last['hooks']?.[0] ?? last;
};
const commandOf = (h: Loose): string => (posix ? h['bash'] ?? h['command'] : h['powershell'] ?? h['commandWindows'] ?? h['command']) as string;

test('Poco has a way to watch every agent that it knows', () => {
  expect([...SHARED, ...ALONE].sort()).toEqual(AGENTS.map(a => a.id).sort());
});
test.each(SHARED)('%s: your own settings survive connecting and disconnecting', async id => {
  const { home, file, read, json } = homeWith(id, original);
  expect(await connect(id, home, HERE)).toEqual({ ok: true });
  expect(readFileSync(`${file}.before-poco`, 'utf8')).toBe(original);
  expect(json()).toMatchObject({ model: 'opus', permissions: mine.permissions });
  expect(json()['hooks'].PreToolUse).toEqual(mine.hooks.PreToolUse);
  for (const event of EVENTS[id]!) expect(commandOf(hookOf(json(), event)), event).toContain('.pocoloco');
  const once = read();
  await connect(id, home, HERE);
  expect(read()).toBe(once);
  expect(readFileSync(`${file}.before-poco`, 'utf8')).toBe(original);
  expect(await disconnect(id, home, HERE)).toEqual({ ok: true });
  expect(JSON.parse(read())).toEqual(id === 'cursor' ? { version: 1, ...mine } : mine);
});
test.each(SHARED)('%s: a file that Poco does not understand is left alone', async id => {
  for (const text of ['{ // mine\n', '[]', '{"hooks": 5}', `{"hooks": {"${EVENTS[id]![1]}": "x"}}`, 'null']) {
    const { home, read } = homeWith(id, text);
    const result = await connect(id, home, HERE);
    expect(result, text).toMatchObject({ ok: false, reason: expect.stringContaining('nothing was changed') });
    expect(read()).toBe(text);
  }
});
test.each([...SHARED, ...ALONE])('%s: nothing is created where it is not installed', async id => {
  const home = mkdtempSync(join(tmpdir(), 'poco-home-')), { product } = AGENTS.find(a => a.id === id)!;
  expect(await connect(id, home, HERE)).toEqual({ ok: false, reason: `${product} was not found on this computer.` });
  expect(await disconnect(id, home, HERE)).toEqual({ ok: true });
  expect(readdirSync(home)).toEqual([]);
});
test.each([...SHARED, ...ALONE])('%s: without a file of its own it gets one', async id => {
  const { home, file } = homeWith(id);
  expect(await connect(id, home, HERE)).toEqual({ ok: true });
  expect(existsSync(file)).toBe(true);
  expect(existsSync(`${file}.before-poco`)).toBe(false);
});
test.each(ALONE)('%s: Poco’s file goes again, and somebody else’s stays', async id => {
  const { home, file } = homeWith(id), neighbor = join(dirname(file), 'mine.json');
  await connect(id, home, HERE);
  writeFileSync(neighbor, '{}');
  expect(await disconnect(id, home, HERE)).toEqual({ ok: true });
  expect(readdirSync(dirname(file))).toEqual(['mine.json']);
  writeFileSync(file, 'I wrote this');
  expect(await connect(id, home, HERE)).toMatchObject({ ok: false });
  await disconnect(id, home, HERE);
  expect(readFileSync(file, 'utf8')).toBe('I wrote this');
});
test('each agent gets its hooks in the form that it knows', async () => {
  const hooks = async (id: AgentId, event: string, platform = HERE) => { const h = homeWith(id, null, platform); await connect(id, h.home, platform); return { group: h.json()['hooks'][event].at(-1) as Loose, hook: hookOf(h.json(), event), all: h.json() }; };
  expect((await hooks('claude', 'Notification')).group['matcher']).toBe('permission_prompt|elicitation_dialog');
  expect((await hooks('claude', 'Stop', 'darwin')).hook).toMatchObject({ type: 'command', async: true, timeout: 5, shell: 'bash' });
  expect((await hooks('claude', 'Stop', 'win32')).hook).toMatchObject({ shell: 'powershell' });
  expect((await hooks('codex', 'SessionEnd')).hook).toMatchObject({ type: 'command', timeout: 3 });
  expect((await hooks('gemini', 'Notification')).group['matcher']).toBe('ToolPermission');
  expect((await hooks('gemini', 'AfterAgent')).hook).toMatchObject({ type: 'command', timeout: 5000 });
  expect((await hooks('cursor', 'stop')).all['version']).toBe(1);
  const { all, hook } = await hooks('copilot', 'agentStop');
  expect(all['version']).toBe(1);
  expect(hook).toMatchObject({ type: 'command', timeoutSec: 5 });
  expect(Object.keys(hook).sort()).toEqual(['bash', 'powershell', 'timeoutSec', 'type']);
});
test('Devin keeps its settings somewhere else on Windows', () => {
  expect(placeOf('devin', 'C:\\Users\\mina', 'win32')!.file).toContain('AppData');
  expect(placeOf('devin', '/home/mina', 'linux')!.file).toBe(join('/home/mina', '.config', 'devin', 'config.json'));
});
test('other tools only need the folder', async () => {
  const home = mkdtempSync(join(tmpdir(), 'poco-home-'));
  expect(placeOf('other', home, HERE)).toBeNull();
  expect(await connect('other', home, HERE)).toEqual({ ok: true });
  expect(existsSync(join(home, '.pocoloco', 'agents'))).toBe(true);
  expect(await disconnect('other', home, HERE)).toEqual({ ok: true });
});
test('hooks from Poco 1.0 are replaced, and your own notes to Poco stay', async () => {
  const old = { type: 'command', command: `{ id=$(sed -n 's/.*"session_id" *: *//p'); d="$HOME/.pocoloco/agents"; echo done > "$d/$id"; }` }, own = { type: 'command', command: 'echo done > ~/.pocoloco/agents/deploy.1' };
  const { home, json } = homeWith('claude', JSON.stringify({ hooks: { Stop: [{ hooks: [old] }, { hooks: [own] }] } }));
  await refresh('claude', home, HERE);
  expect(json()['hooks'].Stop).toHaveLength(2);
  expect(json()['hooks'].Stop[0]).toEqual({ hooks: [own] });
  expect(commandOf(hookOf(json(), 'Stop'))).toContain('note');
  await disconnect('claude', home, HERE);
  expect(json()).toEqual({ hooks: { Stop: [{ hooks: [own] }] } });
});
test('hooks that you took out yourself do not come back at the next start', async () => {
  const { home, read } = homeWith('codex', original);
  await refresh('codex', home, HERE);
  expect(read()).toBe(original);
});
test('your own formatting is kept, and a file without Poco in it is not touched', async () => {
  const { home, file, read } = homeWith('claude', JSON.stringify(mine, null, '\t')), before = statSync(file).mtimeMs;
  expect(await disconnect('claude', home, HERE)).toEqual({ ok: true });
  expect(statSync(file).mtimeMs).toBe(before);
  await connect('claude', home, HERE);
  expect(read()).toContain('\n\t"model"');
});
test.runIf(posix)('a linked and private settings file stays linked and private', async () => {
  const { home, file } = homeWith('claude'), real = join(home, 'dotfiles.json');
  writeFileSync(real, original);
  chmodSync(real, 0o600);
  symlinkSync(real, file);
  await connect('claude', home, HERE);
  expect(lstatSync(file).isSymbolicLink()).toBe(true);
  expect(statSync(real).mode & 0o777).toBe(0o600);
  expect(readFileSync(real, 'utf8')).toContain('.pocoloco');
});
test.runIf(posix)('a link that waits in place of the copy is not followed', async () => {
  const { home, file } = homeWith('claude', original), other = join(home, 'other');
  writeFileSync(other, 'precious');
  symlinkSync(other, `${file}.before-poco`);
  expect(await connect('claude', home, HERE)).toEqual({ ok: true });
  expect(readFileSync(other, 'utf8')).toBe('precious');
  expect(readFileSync(`${file}.before-poco`, 'utf8')).toBe(original);
});
test.runIf(posix)('settings that are kept in the place of the copy are not lost', async () => {
  const { home, file, json } = homeWith('claude');
  writeFileSync(`${file}.before-poco`, original);
  symlinkSync(`${file}.before-poco`, file);
  expect(await connect('claude', home, HERE)).toEqual({ ok: true });
  expect(json()).toMatchObject({ model: 'opus', permissions: mine.permissions });
  expect(commandOf(hookOf(json(), 'Stop'))).toContain('.pocoloco');
});

/** Runs a hook the way an agent does, and gives back everything it printed. */
const run = (home: string, command: string, input: object, o: { shell?: string; env?: NodeJS.ProcessEnv } = {}): Promise<string> => new Promise((done, fail) => {
  const shell = o.shell ?? (posix ? 'sh' : 'powershell'), args = shell === 'cmd' ? ['/d', '/s', '/c', `"${command}"`] : shell === 'powershell' ? ['-NoProfile', '-Command', command] : ['-c', command];
  const env = { ...process.env, HOME: home, USERPROFILE: home, HOMEDRIVE: 'C:', HOMEPATH: '\\', ...o.env };
  const child = execFile(shell, args, { env, windowsVerbatimArguments: shell === 'cmd' }, (e, out, err) => { if (e) fail(e); else done((out + err).trim()); });
  // An agent may take it for a failure if a hook does not read what it sends.
  child.stdin!.on('error', fail).end(JSON.stringify(input));
});
const notes = (home: string): Record<string, string> => {
  const dir = join(home, '.pocoloco', 'agents');
  return Object.fromEntries((existsSync(dir) ? readdirSync(dir) : []).map(f => [f, readFileSync(join(dir, f), 'utf8').trim()]));
};
/** How each agent names its session, and what else it sends. The prompt tries to look like a name. */
const prompt = 'SECRET "session_id": "wrong" \n {"sessionId":"wrong"}';
const INPUT: Record<string, Loose> = {
  claude: { session_id: 'abc-1', prompt }, codex: { prompt, session_id: 'abc-1' }, grok: { hookEventName: 'Stop', sessionId: 'abc-1', prompt },
  cursor: { conversation_id: 'abc-1', cursor_version: '2.0', prompt }, gemini: { session_id: 'abc-1', prompt }, copilot: { sessionId: 'abc-1', prompt }, devin: { session_id: 'abc-1', prompt_id: 'p', prompt },
};
const STATES = ['working', 'done'] as const;
test.each(Object.keys(EVENTS) as AgentId[])('%s: the real command notes one word and prints nothing', async id => {
  const { home, json } = homeWith(id);
  await connect(id, home, HERE);
  for (const [i, state] of STATES.entries()) {
    expect(await run(home, commandOf(hookOf(json(), EVENTS[id]![i]!)), INPUT[id]!)).toBe('');
    expect(notes(home)).toEqual({ [`${id}.abc-1`]: state });
  }
  expect(await run(home, commandOf(hookOf(json(), 'sessionEnd' in json()['hooks'] ? 'sessionEnd' : 'SessionEnd')), INPUT[id]!)).toBe('');
  expect(notes(home)).toEqual({ [`${id}.abc-1`]: 'ended' });
}, 60_000);
test('other agents that read Claude’s hooks are not mistaken for Claude', async () => {
  const { home, json } = homeWith('claude');
  await connect('claude', home, HERE);
  const stop = commandOf(hookOf(json(), 'Stop'));
  await run(home, stop, INPUT['grok']!);
  await run(home, stop, { ...INPUT['cursor'], session_id: 'abc-1' });
  await run(home, stop, INPUT['devin']!, { env: { DEVIN_PROJECT_DIR: home } });
  expect(notes(home)).toEqual({});
  await run(home, stop, INPUT['claude']!);
  expect(notes(home)).toEqual({ 'claude.abc-1': 'done' });
}, 60_000);
test('Codex shows a name for the hooks when it asks whether to allow them', async () => {
  const { home, json } = homeWith('codex');
  await connect('codex', home, HERE);
  for (const event of ['UserPromptSubmit', 'Stop', 'PermissionRequest', 'SessionEnd']) expect(hookOf(json(), event)).toMatchObject({ statusMessage: 'Telling Poco' });
});
test.each(['', '\n'])('switching off leaves a file as it was, down to its last character (%j)', async end => {
  const { home } = homeWith('codex'), { file } = placeOf('codex', home, HERE)!, text = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] } }, null, 4) + end;
  writeFileSync(file, text);
  await connect('codex', home, HERE);
  expect(readFileSync(file, 'utf8')).toContain('.pocoloco');
  await disconnect('codex', home, HERE);
  expect(readFileSync(file, 'utf8')).toBe(text);
});
test('strange session names write nothing, and neither does a hook that outlived Poco', async () => {
  const { home, json } = homeWith('codex');
  await connect('codex', home, HERE);
  const stop = commandOf(hookOf(json(), 'Stop'));
  for (const session_id of ['../../evil', 'a b', '', '$(touch evil)', 'x'.repeat(5000)]) expect(await run(home, stop, { session_id })).toBe('');
  expect(notes(home)).toEqual({});
  // Longer than what fits into a pipe, so that nobody can miss it if the hook stops reading.
  const long = { session_id: 'abc-1', prompt: 'x'.repeat(300_000) };
  rmSync(join(home, '.pocoloco', 'agents'), { recursive: true });
  expect(await run(home, stop, long)).toBe('');
  expect(readdirSync(join(home, '.pocoloco'))).toHaveLength(1);
  rmSync(join(home, '.pocoloco'), { recursive: true });
  expect(await run(home, stop, long)).toBe('');
  expect(existsSync(join(home, '.pocoloco'))).toBe(false);
}, 60_000);
test('the command works in every shell that an agent may use', async () => {
  const { home, json } = homeWith('codex'), stop = (await connect('codex', home, HERE), commandOf(hookOf(json(), 'Stop')));
  const there = (shell: string) => new Promise<boolean>(done => { execFile(shell, [shell === 'cmd' ? '/c' : posix ? '-c' : '-Command', 'exit 0'], e => done(!e)); });
  let tried = 0;
  for (const shell of posix ? ['sh', 'bash', 'zsh', 'fish', 'dash'] : ['cmd', 'powershell', 'pwsh']) {
    if (!await there(shell)) continue;
    tried++;
    expect(await run(home, stop, { session_id: shell }, { shell }), shell).toBe('');
    expect(notes(home)[`codex.${shell}`], shell).toBe('done');
  }
  expect(tried).toBeGreaterThan(1);
}, 60_000);

/** Loads the file for OpenCode the way OpenCode does, and sends it events. */
const openCode = async () => {
  const { home, file } = homeWith('opencode');
  await connect('opencode', home, HERE);
  const copy = join(home, 'plugin.mjs');
  writeFileSync(copy, readFileSync(file, 'utf8'));
  const plugin = (await import(/* @vite-ignore */ pathToFileURL(copy).href) as { default: Loose }).default;
  return { home, plugin, settled: () => new Promise(r => setTimeout(r, 60)) };
};
test('OpenCode: the plugin follows sessions, and leaves out the helpers of a session', async () => {
  const { home, plugin, settled } = await openCode(), stopped: string[] = [];
  const send: ((e: Loose | null) => void)[] = [], queue: Loose[] = [];
  const next = () => new Promise<Loose | null>(r => { const e = queue.shift(); if (e) r(e); else send.push(r); });
  const say = (e: Loose) => { const r = send.shift(); if (r) r(e); else queue.push(e); };
  const stop = plugin['setup']({
    event: { subscribe: async function* () { for (let e; (e = await next());) yield e; stopped.push('stream'); } },
    session: { get: async ({ sessionID }: Loose) => ({ id: sessionID, ...(sessionID === 'ses_helper' ? { parentID: 'ses_1' } : {}) }) },
  }) as () => void;
  say({ type: 'session.execution.started', data: { sessionID: 'ses_1' } });
  say({ type: 'session.execution.started', data: { sessionID: 'ses_helper' } });
  say({ type: 'session.execution.succeeded', data: { sessionID: 'ses_helper' } });
  await settled();
  expect(notes(home)).toEqual({ 'opencode.ses_1': 'working' });
  for (const [event, state] of [[{ type: 'permission.asked', data: { sessionID: 'ses_1' } }, 'needs-you'], [{ type: 'permission.replied', data: { sessionID: 'ses_1' } }, 'working'], [{ type: 'form.created', data: { form: { sessionID: 'ses_1' } } }, 'needs-you'],
    [{ type: 'session.execution.failed', data: { sessionID: 'ses_1' } }, 'failed'], [{ type: 'session.execution.succeeded', data: { sessionID: 'ses_1' } }, 'done'], [{ type: 'session.deleted', data: { sessionID: 'ses_1' } }, 'ended']] as const) {
    say(event);
    await settled();
    expect(notes(home), event.type).toEqual({ 'opencode.ses_1': state });
  }
  say({ type: 'session.execution.succeeded', data: { sessionID: '../evil' } });
  say({ type: 'session.renamed', data: {} });
  await settled();
  expect(Object.keys(notes(home))).toEqual(['opencode.ses_1']);
  expect(typeof stop).toBe('function');
  stop();
});
test('OpenCode 1 is understood as well, and a plugin that outlived Poco does nothing', async () => {
  const { home, plugin, settled } = await openCode();
  const { event } = await plugin['server']({ client: { session: { get: async () => ({ data: {} }) } } }) as { event: (o: Loose) => Promise<void> };
  await event({ event: { type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } } });
  await settled();
  expect(notes(home)).toEqual({ 'opencode.ses_1': 'working' });
  await event({ event: { type: 'session.idle', properties: { sessionID: 'ses_1' } } });
  await settled();
  expect(notes(home)).toEqual({ 'opencode.ses_1': 'done' });
  rmSync(join(home, '.pocoloco'), { recursive: true });
  await event({ event: { type: 'session.idle', properties: { sessionID: 'ses_1' } } });
  await settled();
  expect(existsSync(join(home, '.pocoloco'))).toBe(false);
});
