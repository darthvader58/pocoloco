import { execFile } from 'node:child_process';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { addHooks, installHook, removeHooks, uninstallHook } from '../src/main/claudeHook.ts';

const mine = {
  model: 'opus', permissions: { allow: ['Bash(ls)'] },
  hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './check.sh' }] }] },
};
const original = `${JSON.stringify(mine, null, 2)}\n`;
const homeWith = (text: string | null) => {
  const home = mkdtempSync(join(tmpdir(), 'poco-home-')), file = join(home, '.claude', 'settings.json');
  mkdirSync(join(home, '.claude'));
  if (text !== null) writeFileSync(file, text);
  return { home, file, read: () => readFileSync(file, 'utf8') };
};
type Hooks = Record<string, { matcher?: string; hooks: Record<string, unknown>[] }[]>;
const hooksOf = (s: object): Hooks => (s as { hooks: Hooks }).hooks;

test('existing hooks survive install and removal', () => {
  expect(removeHooks(addHooks(mine, 'darwin'))).toEqual(mine);
  expect(hooksOf(addHooks(mine, 'darwin'))['Stop']).toHaveLength(2);
  expect(removeHooks(addHooks({}, 'linux'))).toEqual({});
});
test('installing twice changes nothing more', () => {
  const a = addHooks({}, 'darwin');
  expect(addHooks(a, 'darwin')).toEqual(a);
});
test('every hook runs in the background, briefly, in a shell that is there', () => {
  for (const platform of ['darwin', 'linux', 'win32'] as const) {
    const hooks = hooksOf(addHooks({}, platform));
    expect(Object.keys(hooks)).toEqual(['UserPromptSubmit', 'Stop', 'Notification', 'SessionEnd']);
    expect(hooks['Notification']![0]!.matcher).toBe('permission_prompt|elicitation_dialog');
    for (const [group] of Object.values(hooks)) {
      expect(group!.hooks[0]).toMatchObject({ type: 'command', async: true, timeout: 5, shell: platform === 'win32' ? 'powershell' : 'bash' });
      expect(group!.hooks[0]!['command']).toContain('.pocoloco/agents');
    }
  }
});
test('a settings file that is not valid JSON is left alone', async () => {
  const { home, read } = homeWith('{ // mine\n');
  expect((await installHook(home, 'darwin')).ok).toBe(false);
  expect(read()).toBe('{ // mine\n');
});
test('settings of an unexpected kind are left alone', async () => {
  for (const text of ['[]', '{"hooks": 5}', '{"hooks": {"Stop": "x"}}', 'null']) {
    const { home, read } = homeWith(text);
    expect((await installHook(home, 'darwin')).ok, text).toBe(false);
    expect(read()).toBe(text);
  }
});
test('a backup is made first', async () => {
  const { home, file, read } = homeWith(original);
  expect(await installHook(home, 'darwin')).toEqual({ ok: true });
  expect(readFileSync(`${file}.before-poco`, 'utf8')).toBe(original);
  await installHook(home, 'darwin');
  expect(readFileSync(`${file}.before-poco`, 'utf8')).toBe(original);
  expect(await uninstallHook(home)).toEqual({ ok: true });
  expect(read()).toBe(original);
});
test('without Claude Code nothing is created', async () => {
  const home = mkdtempSync(join(tmpdir(), 'poco-home-'));
  const result = await installHook(home, 'darwin');
  expect(result).toMatchObject({ ok: false });
  expect(readdirSync(home)).toEqual([]);
  expect(await uninstallHook(home)).toEqual({ ok: true });
  expect(readdirSync(home)).toEqual([]);
});
test('Claude Code without a settings file gets one', async () => {
  const { home, read } = homeWith(null);
  expect(await installHook(home, 'darwin')).toEqual({ ok: true });
  expect(hooksOf(JSON.parse(read()) as object)['Stop']).toHaveLength(1);
});

const posix = process.platform !== 'win32';
test.runIf(posix)('a linked and private settings file stays linked and private', async () => {
  const { home, file } = homeWith(null), real = join(home, 'dotfiles.json');
  writeFileSync(real, original);
  chmodSync(real, 0o600);
  symlinkSync(real, file);
  await installHook(home, 'darwin');
  expect(lstatSync(file).isSymbolicLink()).toBe(true);
  expect(statSync(real).mode & 0o777).toBe(0o600);
  expect(readFileSync(real, 'utf8')).toContain('.pocoloco/agents');
});

const runHook = (home: string, event: string, input: object): Promise<string> => new Promise((done, fail) => {
  const command = hooksOf(addHooks({}, process.platform))[event]![0]!.hooks[0]!['command'] as string;
  const child = execFile('sh', ['-c', command], { env: { HOME: home, PATH: process.env['PATH'] } }, (e, out, err) => { if (e) fail(e); else done(out + err); });
  child.stdin!.end(JSON.stringify(input));
});
test.runIf(posix)('the real command saves only the state and prints nothing', async () => {
  const { home } = homeWith(original), agents = join(home, '.pocoloco', 'agents');
  await installHook(home, process.platform);
  const prompt = 'SECRET "session_id": "wrong" \n {"session_id":"wrong"}';
  expect(await runHook(home, 'UserPromptSubmit', { session_id: 'abc-1', prompt })).toBe('');
  expect(readdirSync(agents)).toEqual(['abc-1']);
  expect(readFileSync(join(agents, 'abc-1'), 'utf8').trim()).toBe('working');
  for (const [event, state] of [['Notification', 'needs-you'], ['Stop', 'done'], ['SessionEnd', 'ended']] as const) {
    expect(await runHook(home, event, { prompt, session_id: 'abc-1' })).toBe('');
    expect(readFileSync(join(agents, 'abc-1'), 'utf8').trim()).toBe(state);
  }
}, 30_000);
test.runIf(posix)('a strange session name writes nothing, and neither does a hook that outlived Poco', async () => {
  const { home } = homeWith(original);
  expect(await runHook(home, 'Stop', { session_id: 'abc-1' })).toBe('');
  expect(readdirSync(home)).toEqual(['.claude']);
  await installHook(home, process.platform);
  for (const session_id of ['../../evil', 'a b', '', '$(touch evil)', 'x'.repeat(5000)]) expect(await runHook(home, 'Stop', { session_id })).toBe('');
  expect(readdirSync(join(home, '.pocoloco', 'agents'))).toEqual([]);
  expect(readdirSync(home).sort()).toEqual(['.claude', '.pocoloco']);
}, 30_000);
test('your own formatting is kept, and a file without Poco in it is not touched', async () => {
  const tabs = JSON.stringify(mine, null, '\t'), { home, file, read } = homeWith(tabs);
  const before = statSync(file).mtimeMs;
  expect(await uninstallHook(home)).toEqual({ ok: true });
  expect(statSync(file).mtimeMs).toBe(before);
  await installHook(home, 'darwin');
  expect(read()).toContain('\n\t"model"');
});
test('the Windows command uses the folder that Poco watches, also when the home drive is somewhere else', () => {
  const command = hooksOf(addHooks({}, 'win32'))['Stop']![0]!.hooks[0]!['command'] as string;
  expect(command).toContain('$env:USERPROFILE');
  expect(command).not.toMatch(/\$HOME\b/i);
});
test.runIf(!posix)('on Windows the real command saves only the state and prints nothing', async () => {
  const { home } = homeWith(original), agents = join(home, '.pocoloco', 'agents');
  await installHook(home, 'win32');
  const command = hooksOf(addHooks({}, 'win32'))['Stop']![0]!.hooks[0]!['command'] as string;
  const out = await new Promise<string>((done, fail) => {
    const env = { ...process.env, USERPROFILE: home, HOMEDRIVE: 'C:', HOMEPATH: '\\' };
    const child = execFile('powershell', ['-NoProfile', '-Command', command], { env }, (e, o, err) => { if (e) fail(e); else done(o + err); });
    child.stdin!.end(JSON.stringify({ session_id: 'abc-1', prompt: 'SECRET "session_id": "wrong"' }));
  });
  expect(out.trim()).toBe('');
  expect(readdirSync(agents)).toEqual(['abc-1']);
  expect(readFileSync(join(agents, 'abc-1'), 'utf8').trim()).toBe('done');
}, 30_000);
