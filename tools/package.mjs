// Builds the installers for this system, passing on any options, and checks what went into them.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';

rmSync('release', { recursive: true, force: true });
await import('../build.mjs');
// Makes sure that Electron is there, because its license texts go into the Mac app.
await import('electron');
const builder = createRequire(import.meta.url).resolve('electron-builder/cli.js');
for (const args of [[builder, '--publish', 'never', ...process.argv.slice(2)], ['tools/contents.mjs']]) {
  const { status } = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}
