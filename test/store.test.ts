import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { DEFAULTS } from '../src/core/settings.ts';
import { Store } from '../src/main/store.ts';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'poco-')); });

test('a broken file is set aside, not deleted', async () => {
  await writeFile(join(dir, 'settings.json'), '{oops');
  expect(new Store(dir).get()).toEqual(DEFAULTS);
  expect(await readFile(join(dir, 'settings.broken.json'), 'utf8')).toBe('{oops');
});

test('changes are still there after a restart', async () => {
  const a = new Store(dir);
  a.patch({ name: 'Mina' });
  await a.flush();
  expect(new Store(dir).get().name).toBe('Mina');
});

test('many quick changes end with the last one and leave no stray files', async () => {
  const a = new Store(dir);
  for (let i = 0; i <= 50; i++) a.patch({ name: `n${i}` });
  await Promise.all([a.flush(), a.flush()]);
  a.patch({ name: 'last' });
  await a.flush();
  expect(new Store(dir).get().name).toBe('last');
  expect(await readdir(dir)).toEqual(['settings.json']);
});

test('a missing folder is created', async () => {
  const a = new Store(join(dir, 'deep', 'er'));
  a.patch({ name: 'Mina' });
  await a.flush();
  expect(new Store(join(dir, 'deep', 'er')).get().name).toBe('Mina');
});

test('a folder that cannot be written does not crash Poco', async () => {
  await writeFile(join(dir, 'file'), 'x');
  const problems: string[] = [];
  const a = new Store(join(dir, 'file', 'inside'), m => problems.push(m));
  a.patch({ name: 'Mina' });
  await a.flush();
  expect(a.get().name).toBe('Mina');
  expect(problems).toHaveLength(1);
});
