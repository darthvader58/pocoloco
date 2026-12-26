import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
const shared = { bundle: true, logLevel: 'warning', target: 'es2023' };
await Promise.all([
  build({ ...shared, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.mjs', platform: 'node', format: 'esm', external: ['electron', 'uiohook-napi'] }),
  build({ ...shared, entryPoints: { 'pet-preload': 'src/preload/pet.ts' }, outdir: 'dist', outExtension: { '.js': '.cjs' }, platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...shared, entryPoints: ['src/renderer/pet.ts'], outdir: 'dist', platform: 'browser', format: 'iife' }),
]);
for (const file of ['pet.html', 'pet.css']) cpSync(`src/renderer/${file}`, `dist/${file}`);
cpSync('clips', 'dist/clips', { recursive: true });
