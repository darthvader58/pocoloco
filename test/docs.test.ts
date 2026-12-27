import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseClip } from '../src/core/clip.ts';
import { SHORTCUTS } from '../src/core/shortcuts.ts';
import { loadClips } from '../src/main/clips.ts';

const readme = readFileSync('README.md', 'utf8'), guide = readFileSync('docs/make-an-animation.md', 'utf8');
const clips = [...loadClips('clips', m => { throw new Error(m); }).values()];

test('the README names every trick, their number and every shortcut', () => {
  for (const c of clips) expect(readme, c.id).toContain(`**${c.name}**`);
  expect(readme).toContain(`${clips.length} animations`);
  for (const s of SHORTCUTS) expect(readme, s.name).toContain(`| ${s.letter} | ${s.name} |`);
});
test('the animations in the guide work', () => {
  const blocks = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map(m => JSON.parse(m[1]!) as unknown);
  expect(blocks.length).toBeGreaterThanOrEqual(3);
  for (const b of blocks) expect(parseClip(b)).toMatchObject({ ok: true });
});
test.each(['README.md', 'CONTRIBUTING.md', 'docs/make-an-animation.md'])('every file that %s links to exists', file => {
  const text = readFileSync(file, 'utf8'), folder = file.includes('/') ? 'docs/' : '';
  const links = [...text.matchAll(/\]\((?!https?:|#)([^)#]+)|src="(?!https?:)([^"]+)"/g)].map(m => m[1] ?? m[2]!);
  expect(links.length).toBeGreaterThan(0);
  for (const l of links) expect(existsSync(folder + l), l).toBe(true);
});
