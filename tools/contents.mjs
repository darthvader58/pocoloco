// Checks that the packaged app holds only what belongs in it, so that no private file is ever published.
import { extractFile, listPackage } from '@electron/asar';
import { globSync } from 'node:fs';

const packages = globSync('release/**/app.asar');
if (packages.length === 0) throw new Error('There is no packaged app in release/.');
let wrong = 0;
for (const file of packages) {
  const names = listPackage(file).map(n => n.replaceAll('\\', '/'));
  const strange = names.filter(n => !/^\/(dist|LICENSE|package\.json|node_modules)(\/|$)/.test(n) || /^\/node_modules\/(?!(uiohook-napi|node-gyp-build)(\/|$))/.test(n));
  const systems = new Set(names.map(n => /prebuilds\/([a-z0-9]+)-/.exec(n)?.[1]).filter(Boolean));
  const outside = extractFile(file, 'package.json').toString().includes('/Users/') || systems.size !== 1;
  console.log(`${file}: ${names.length} files, key library for ${[...systems].join(', ')}`);
  for (const n of strange.slice(0, 10)) console.error(`  does not belong here: ${n}`);
  if (strange.length || outside) wrong++;
}
process.exit(wrong ? 1 : 0);
