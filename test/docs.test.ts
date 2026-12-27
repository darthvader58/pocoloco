import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { parseClip } from '../src/core/clip.ts';
import { SHORTCUTS } from '../src/core/shortcuts.ts';
import { loadClips } from '../src/main/clips.ts';

const readme = readFileSync('README.md', 'utf8'), guide = readFileSync('docs/make-an-animation.md', 'utf8');
const clips = [...loadClips('clips', m => { throw new Error(m); }).values()];

test('the README names every trick and every shortcut', () => {
  for (const c of clips) expect(readme, c.id).toContain(`**${c.name}**`);
  for (const s of SHORTCUTS) expect(readme, s.name).toContain(`| ${s.letter} | ${s.name} |`);
});
test('the animations in the guide work', () => {
  const blocks = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map(m => JSON.parse(m[1]!) as unknown);
  expect(blocks.length).toBeGreaterThanOrEqual(3);
  for (const b of blocks) expect(parseClip(b)).toMatchObject({ ok: true });
});

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string; scripts: Record<string, string> };
const documents = [...readdirSync('.'), ...readdirSync('docs').map(f => `docs/${f}`), ...readdirSync('.github').map(f => `.github/${f}`)].filter(f => f.endsWith('.md'));
/** The name that GitHub gives a heading, so that links can jump to it. */
const jump = (heading: string): string => heading.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
const jumps = (file: string): string[] => [...readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gm)].map(m => jump(m[1]!));

test.each(documents)('every place that %s links to exists', file => {
  const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, ''), folder = file.includes('/') ? dirname(file) : '.';
  for (const m of text.matchAll(/\]\((?!https?:)([^)\s]+)\)|(?:src|srcset|href)="(?!https?:)([^"]+)"/g)) {
    const [path, part] = (m[1] ?? m[2]!).split('#') as [string, string?], target = path ? join(folder, path) : file;
    expect(existsSync(target), `${target} exists`).toBe(true);
    if (part) expect(jumps(target), `${target} has a part called ${part}`).toContain(part);
  }
});
const commands = (text: string): string[] => [...text.matchAll(/npm run ([\w-]+(?::[\w-]+)*)/g)].map(m => m[1]!);
test('a command is read with its whole name', () => {
  expect(commands('`npm run check-types`, `npm run test:e2e_2 -- --slow` and npm run sheet: it draws.')).toEqual(['check-types', 'test:e2e_2', 'sheet']);
});
test.each(documents)('every command in %s exists', file => {
  for (const name of commands(readFileSync(file, 'utf8'))) expect(Object.keys(manifest.scripts), file).toContain(name);
});
test('everything that helps people to take part is there', () => {
  for (const f of ['CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md', 'CHANGELOG.md', 'CLA.md', 'LICENSE', '.github/pull_request_template.md']) expect(existsSync(f), f).toBe(true);
  expect(readFileSync('CODE_OF_CONDUCT.md', 'utf8')).not.toContain('INSERT');
});
test('the pull request template asks for the agreement, and nobody has agreed yet', () => {
  const template = readFileSync('.github/pull_request_template.md', 'utf8'), check = readFileSync('.github/workflows/agreement.yml', 'utf8');
  const asked = new RegExp(/grep -qE '([^']+)'/.exec(check)![1]!.replaceAll('[[:space:]]', '\\s'), 'm');
  expect(asked.test(template)).toBe(false);
  expect(asked.test(template.replace(/- \[ \] (I agree)/, '- [x] $1'))).toBe(true);
  expect(asked.test('- [x] I agree to the contributor agreement (CLA.md)')).toBe(true);
  for (const other of ['- [x] Fix CLA.md formatting', '- [x] I do not agree to the contributor agreement (CLA.md)', '- [ ] I agree to the contributor agreement (CLA.md)']) expect(asked.test(other), other).toBe(false);
});
test('no check uses pull_request_target, which GitHub does not start in public projects', () => {
  for (const f of readdirSync('.github/workflows')) expect(readFileSync(`.github/workflows/${f}`, 'utf8'), f).not.toMatch(/^\s*pull_request_target:/m);
});
test('the changelog tells what is new in this version', () => {
  expect(readFileSync('CHANGELOG.md', 'utf8')).toContain(`## [${manifest.version}] - 20`);
});
