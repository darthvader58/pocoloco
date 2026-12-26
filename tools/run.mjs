// Builds the app and runs it, passing on any options. Linux runs through X11, because Wayland does not let apps place windows.
import { spawnSync } from 'node:child_process';
import electron from 'electron';

await import('../build.mjs');
const options = process.platform === 'linux' ? ['--ozone-platform=x11'] : [];
if (process.env['CI'] && process.platform === 'linux') options.push('--no-sandbox');
const { status } = spawnSync(electron, ['.', ...options, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(status ?? 1);
