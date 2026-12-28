// Builds the app and runs it, passing on any options. `--app=path` runs a packaged copy instead. Linux runs through X11, because Wayland does not let apps place windows.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import electron from 'electron';

const args = process.argv.slice(2).filter(a => !a.startsWith('--app='));
const app = process.argv.find(a => a.startsWith('--app='))?.slice(6);
if (!app) await import('../build.mjs');
const options = process.platform === 'linux' ? ['--ozone-platform=x11'] : [];
if (process.env['CI'] && process.platform === 'linux') options.push('--no-sandbox');

/** Runs the app and gives back its exit code and what it printed. Problems are shown with the name of the part. */
const run = (args, part) => new Promise(done => {
  let text = '';
  // The start-up test keeps its settings in a new folder of its own, which nobody needs afterwards.
  const folder = args.some(a => a.startsWith('--smoke')) ? mkdtempSync(join(tmpdir(), 'pocoloco-smoke-')) : null;
  const child = spawn(app ?? electron, [...(app ? [] : ['.']), ...options, ...args, ...(folder ? [`--folder=${folder}`] : [])], { stdio: part ? ['inherit', 'pipe', 'pipe'] : 'inherit' });
  child.stdout?.on('data', d => { text += d; });
  if (child.stderr) createInterface(child.stderr).on('line', line => console.error(`${part}: ${line}`));
  child.on('close', status => {
    if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    done({ status: status ?? 1, text });
  });
});

if (args.length === 1 && args[0] === '--smoke') {
  // The parts do not depend on each other, so they run at the same time. GitHub's small computers manage two.
  const names = ['clips', 'small', 'large', 'nap', 'visit', 'touch', 'words', 'settings', 'time', 'recover'], parts = [], left = [...names.entries()];
  const lane = async () => { for (let next; (next = left.shift());) parts[next[0]] = await run([`--smoke=${next[1]}`], next[1]); };
  await Promise.all(Array.from({ length: process.env['CI'] ? 2 : names.length }, lane));
  const results = parts.map(p => JSON.parse(p.text.trim().split('\n').at(-1) || '{"errors":1}'));
  const sum = key => results.reduce((n, r) => n + (r[key] ?? 0), 0);
  console.log(JSON.stringify({ clips: results[0].clips, errors: sum('errors'), blocked: sum('blocked'), napCpu: results[3].napCpu }));
  process.exit(parts.every(p => p.status === 0) ? 0 : 1);
}
process.exit((await run(args)).status);
