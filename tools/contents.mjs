// Checks that the packaged app holds only what belongs in it, so that no private file is ever published.
import { extractFile, listPackage } from '@electron/asar';
import { globSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';

const packages = globSync('release/**/app.asar');
if (packages.length === 0) throw new Error('There is no packaged app in release/.');
let wrong = 0;
for (const file of packages) {
  const names = listPackage(file).map(n => n.replaceAll('\\', '/'));
  const strange = names.filter(n => !/^\/(dist|licenses|LICENSE|THIRD-PARTY\.md|package\.json|node_modules)(\/|$)/.test(n) || /^\/node_modules\/(?!(uiohook-napi|node-gyp-build)(\/|$))/.test(n));
  const systems = new Set(names.map(n => /prebuilds\/([a-z0-9]+)-/.exec(n)?.[1]).filter(Boolean));
  const outside = extractFile(file, 'package.json').toString().includes('/Users/') || systems.size !== 1;
  console.log(`${file}: ${names.length} files, key library for ${[...systems].join(', ')}`);
  // Electron's own license texts lie beside the app on Windows and Linux, and in its resources on a Mac.
  const around = [dirname(file), dirname(dirname(file))].flatMap(d => readdirSync(d));
  const missing = [...['/LICENSE', '/THIRD-PARTY.md', '/licenses/lgpl-3.0.txt', '/licenses/gpl-3.0.txt'].filter(n => !names.includes(n)),
    ...['LICENSE.electron.txt', 'LICENSES.chromium.html'].filter(n => !around.includes(n))];
  for (const n of missing) console.error(`  is missing: ${n}`);
  for (const n of strange.slice(0, 10)) console.error(`  does not belong here: ${n}`);
  if (strange.length || missing.length || outside) wrong++;
}
process.exit(wrong ? 1 : 0);
