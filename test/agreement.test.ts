import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { agreementFile, agreementPage, agreementText, agrees, judge, versionOf, type Commit, type Request } from '../tools/agreement.ts';

const ann = { login: 'Ann', id: 1 }, bob = { login: 'bob', id: 2 }, owner = { login: 'darthvader58', id: 3 };
const yes = (login: string, version = '1.1'): string => agreementText(login, version, '2026-12-27');
const commit = (author: Commit['author'], message = 'feat: a new trick'): Commit => ({ sha: 'abcdef1234567890', author, message });

/** A pull request by Ann. `main` says which files are there already, and which accounts wrote them. */
function ask(change: Partial<Request> = {}, offered: Record<string, string> = {}, main: Record<string, { text: string; by: number[] }> = {}) {
  const request: Request = { owner: owner.login, version: '1.1', opener: ann, commits: [commit(change.opener ?? ann)], files: ['clips/nap.json', ...Object.keys(offered)], ...change };
  return judge(request, {
    offered: async path => offered[path] ?? null,
    inMain: async path => main[path]?.text ?? null,
    writers: async path => main[path]?.by ?? [],
  });
}
const fine = { missing: [], problems: [], unclear: [] };

test('somebody who has not agreed is asked to', async () => {
  expect(await ask()).toEqual({ ...fine, missing: [ann] });
});
test('agreeing takes one file, in the first pull request', async () => {
  expect(await ask({}, { 'agreements/ann.md': yes('Ann') })).toEqual(fine);
  expect(await ask({}, {}, { 'agreements/ann.md': { text: yes('Ann'), by: [1] } })).toEqual(fine);
});
test('only the exact words count', () => {
  const text = yes('Ann');
  expect(agrees(text, 'ann', '1.1')).toBe(true);
  expect(agrees(text.replaceAll('\n', '\r\n').trimEnd(), 'Ann', '1.1')).toBe(true);
  for (const gap of ['\n', '\n\n\n', ' \n \n']) expect(agrees(text.replace('\n\n', gap), 'Ann', '1.1'), JSON.stringify(gap)).toBe(true);
  for (const other of [
    null, '', text.replace('everything I contribute', 'everything I contribute, except code'), text.replace('agree', 'do not agree'),
    `${text}\nThis does not count for section 4.`, `<!--\n${text}\n-->`, `\`\`\`\n${text}\n\`\`\``, `~~${text.trim()}~~`, text.replace('2026-12-27', 'never'),
    text.replace('Ann', 'bob'), text.replace('1.1', '1.0'), text.replace('1.1', '1x1'),
  ]) expect(agrees(other, 'Ann', '1.1'), String(other)).toBe(false);
});
test('a new version of the agreement needs a new yes', async () => {
  expect((await ask({ version: '1.2' }, {}, { 'agreements/ann.md': { text: yes('Ann'), by: [1] } })).missing).toEqual([ann]);
});
test('taking the own agreement away does not count as agreeing', async () => {
  const r = await ask({ files: ['agreements/ann.md'] }, {}, { 'agreements/ann.md': { text: yes('Ann'), by: [1] } });
  expect(r.missing).toEqual([ann]);
});
test('everybody whose work is in it has to agree, also when the maintainer opens it', async () => {
  expect(await ask({ commits: [commit(ann), commit(bob), commit(bob)] }, { 'agreements/ann.md': yes('Ann') })).toEqual({ ...fine, missing: [bob] });
  expect(await ask({ opener: owner, commits: [commit(owner), commit(bob)] })).toEqual({ ...fine, missing: [bob] });
  expect(await ask({ opener: owner, commits: [commit(owner), commit(bob)] }, {}, { 'agreements/bob.md': { text: yes('bob'), by: [2] } })).toEqual(fine);
});
test('co-authors count too', async () => {
  const with_ = (line: string) => ask({ opener: owner, commits: [commit(owner, `feat: a trick\n\n${line}`)] });
  expect((await with_('Co-authored-by: Bob <2+bob@users.noreply.github.com>')).missing).toEqual([bob]);
  expect(await with_('co-authored-by: Bob <bob@example.com>')).toEqual({ ...fine, unclear: ['abcdef1'] });
  for (const tool of ['Claude <noreply@anthropic.com>', 'Copilot <198982749+Copilot@users.noreply.github.com>', 'coderabbitai[bot] <136622811+coderabbitai[bot]@users.noreply.github.com>'])
    expect(await with_(`Co-Authored-By: ${tool}`), tool).toEqual(fine);
});
test('nobody can agree for somebody else', async () => {
  const forged = await ask({ commits: [commit(ann), commit(bob)] }, { 'agreements/ann.md': yes('Ann'), 'agreements/bob.md': yes('bob') });
  expect(forged.missing).toEqual([bob]);
  expect(forged.problems).toHaveLength(1);
});
test('an account that took over an old name has not agreed', async () => {
  expect((await ask({ opener: { login: 'Ann', id: 99 } }, {}, { 'agreements/ann.md': { text: yes('Ann'), by: [1] } })).missing).toEqual([{ login: 'Ann', id: 99 }]);
});
test('a commit without an account is a problem, because nobody has agreed for it', async () => {
  const r = await ask({ commits: [commit(ann), commit(null)] }, { 'agreements/ann.md': yes('Ann') });
  expect(r.problems.join()).toContain('abcdef1');
});
test('only the maintainer changes the agreement and its check', async () => {
  for (const file of ['CLA.md', 'tools/agreement.ts', '.github/workflows/agreement.yml']) {
    expect((await ask({ files: ['agreements/ann.md', file] }, { 'agreements/ann.md': yes('Ann') })).problems, file).toHaveLength(1);
    expect(await ask({ opener: owner, files: [file] }), file).toEqual(fine);
  }
});
test('updates by Dependabot need no agreement, but other programs that open a pull request do', async () => {
  const bot = (login: string) => ({ login, id: 9, type: 'Bot' });
  expect(await ask({ opener: bot('dependabot[bot]') })).toEqual(fine);
  expect((await ask({ opener: bot('other[bot]') })).missing).toHaveLength(1);
});

test('the link fills in the file, whatever the branch is called', () => {
  const link = agreementPage('ann/pocoloco', 'feat/a (new) [trick]#1', 'Ann', '1.1', '2026-12-27'), url = new URL(link);
  expect(link).not.toMatch(/[()\[\]<>\s]/);
  expect(decodeURIComponent(url.pathname)).toBe('/ann/pocoloco/new/feat/a (new) [trick]#1');
  expect(Object.fromEntries(url.searchParams)).toEqual({ filename: 'agreements/ann.md', value: yes('Ann') });
});

test('the agreement and the guide show exactly the words that the check looks for', () => {
  const version = versionOf(readFileSync('CLA.md', 'utf8'));
  for (const file of ['CLA.md', 'CONTRIBUTING.md']) {
    const text = readFileSync(file, 'utf8'), shown = /```md\n([\s\S]*?)```/.exec(text.replace(/^ {3}/gm, ''))?.[1];
    expect(shown, file).toBe(agreementText('your-name', version, 'YYYY-MM-DD'));
    expect(text, file).toContain(agreementFile('your-name'));
  }
});
test('the check may read, but not change anything', () => {
  const check = readFileSync('.github/workflows/agreement.yml', 'utf8');
  expect(check).toContain('node tools/agreement.ts');
  expect(check).toMatch(/^permissions:$/m);
  expect(check).not.toContain('write');
});
