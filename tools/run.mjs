// Builds the app and runs it, passing on any options. `--app=path` runs a packaged copy instead. Linux runs through X11, because Wayland does not let apps place windows.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';

const args = process.argv.slice(2).filter(a => !a.startsWith('--app='));
const app = process.argv.find(a => a.startsWith('--app='))?.slice(6);
if (!app) await import('../build.mjs');
const options = process.platform === 'linux' ? ['--ozone-platform=x11'] : [];
if (process.env['CI'] && process.platform === 'linux') options.push('--no-sandbox');

/** Runs the app and gives back its exit code and what it printed. */
const run = (args, quiet) => new Promise(done => {
  let text = '';
  const child = spawn(app ?? electron, [...(app ? [] : ['.']), ...options, ...args], { stdio: ['inherit', quiet ? 'pipe' : 'inherit', 'inherit'] });
  child.stdout?.on('data', d => { text += d; });
  child.on('close', status => {
    // The start-up test keeps its settings in a folder of its own, which nobody needs afterwards.
    rmSync(join(tmpdir(), `pocoloco-smoke-${child.pid}`), { recursive: true, force: true, maxRetries: 5 });
    done({ status: status ?? 1, text });
  });
});

if (args.length === 1 && args[0] === '--smoke') {
  // The parts do not depend on each other, so they run at the same time.
  const parts = await Promise.all(['clips', 'small', 'large', 'nap', 'visit', 'touch', 'words', 'settings', 'time', 'recover'].map(p => run([`--smoke=${p}`], true)));
  const results = parts.map(p => JSON.parse(p.text.trim().split('\n').at(-1) || '{"errors":1}'));
  const sum = key => results.reduce((n, r) => n + (r[key] ?? 0), 0);
  console.log(JSON.stringify({ clips: results[0].clips, errors: sum('errors'), blocked: sum('blocked'), napCpu: results[3].napCpu }));
  process.exit(parts.every(p => p.status === 0) ? 0 : 1);
}
process.exit((await run(args, false)).status);
