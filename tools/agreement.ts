// Looks whether everybody whose work is in a pull request has agreed to CLA.md. GitHub runs it for every pull request.
import { appendFileSync, readFileSync } from 'node:fs';

export interface Account { login: string; id: number; type?: string }
export interface Commit { sha: string; author: Account | null; message: string }
export interface Request { owner: string; version: string; opener: Account; commits: Commit[]; files: string[] }
/** Where agreements are: `offered` reads the pull request, `inMain` the main version, and `writers` tells which accounts wrote a file there. */
export interface Places {
  offered(path: string): Promise<string | null>;
  inMain(path: string): Promise<string | null>;
  writers(path: string): Promise<number[]>;
}
export interface Verdict { missing: Account[]; problems: string[]; unclear: string[] }

export const versionOf = (agreement: string): string => /^Version (\d+\.\d+),/m.exec(agreement)![1]!;
export const agreementFile = (login: string): string => `agreements/${login.toLowerCase()}.md`;
export const agreementText = (login: string, version: string, date: string): string =>
  `I, ${login}, agree to version ${version} of the contributor agreement of Pocoloco, for everything I contribute.\n\nDate: ${date}\n`;

/** Only the exact words count, so that nobody can agree with an exception. Empty lines and capital letters make no difference. */
export function agrees(text: string | null, login: string, version: string): boolean {
  const plain = (t: string): string => t.trim().replace(/\s*\n\s*/g, '\n').toLowerCase();
  const said = plain(text ?? ''), date = /\ndate: (\d{4}-\d\d-\d\d)$/.exec(said)?.[1];
  return !!date && said === plain(agreementText(login, version, date));
}

const RESERVED = ['CLA.md', 'tools/agreement.ts', '.github/workflows/agreement.yml'];
const isTool = (a: Account): boolean => a.type === 'Bot' || a.login.endsWith('[bot]') || a.login.toLowerCase() === 'copilot';

export async function judge(r: Request, places: Places): Promise<Verdict> {
  const problems: string[] = [], unclear: string[] = [], people = new Map<string, Account>();
  const add = (a: Account): void => { if (a.login !== r.owner && !people.has(a.login.toLowerCase())) people.set(a.login.toLowerCase(), a); };
  if (r.opener.login !== 'dependabot[bot]') add(r.opener);
  for (const c of r.commits) {
    const sha = c.sha.slice(0, 7);
    if (!c.author) problems.push(`GitHub cannot tell whose work commit ${sha} is. Please add the email address of that commit to your GitHub account, under Settings, Emails.`);
    else if (!isTool(c.author)) add(c.author);
    for (const [, email] of c.message.matchAll(/^co-authored-by:.*<([^<>\s]+)>\s*$/gim)) {
      const known = /^(\d+)\+(.+)@users\.noreply\.github\.com$/i.exec(email!);
      if (known) { const a = { login: known[2]!, id: Number(known[1]) }; if (!isTool(a)) add(a); }
      else if (!/^no-?reply@/i.test(email!)) unclear.push(sha);
    }
  }
  const own = agreementFile(r.opener.login);
  if (r.opener.login !== r.owner) {
    // GitHub knows for sure who opens a pull request. The name on a commit can be made up.
    if (r.files.some(f => f.startsWith('agreements/') && f !== own)) problems.push(`Everybody agrees for themselves, in a pull request that they open. Please only add ${own} here.`);
    if (r.files.some(f => RESERVED.includes(f))) problems.push('Only the maintainer changes the agreement and its check. Please open an issue instead.');
  }
  const missing: Account[] = [];
  for (const a of people.values()) {
    const path = agreementFile(a.login), offered = path === own && r.files.includes(path);
    const text = offered ? await places.offered(path) : await places.inMain(path);
    if (!agrees(text, a.login, r.version) || !(offered || (await places.writers(path)).includes(a.id))) missing.push(a);
  }
  return { missing, problems, unclear };
}

/** The page on GitHub where the file is already filled in. */
export const agreementPage = (repo: string, branch: string, login: string, version: string, date: string): string =>
  `https://github.com/${repo}/new/${encodeURIComponent(branch).replaceAll('%2F', '/').replace(/[()]/g, c => c === '(' ? '%28' : '%29')}?${new URLSearchParams({ filename: agreementFile(login), value: agreementText(login, version, date) })}`;

async function main(): Promise<void> {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8')) as {
    repository: { full_name: string; owner: { login: string } };
    pull_request: { number: number; user: Account; base: { ref: string }; head: { ref: string; repo: { full_name: string } | null } };
  };
  const { repository, pull_request: pr } = event, token = process.env.GITHUB_TOKEN;
  const get = async (path: string, type = 'json'): Promise<Response | null> => {
    const answer = await fetch(`https://api.github.com/repos/${repository.full_name}/${path}`, { headers: { accept: `application/vnd.github.${type}`, ...(token && { authorization: `Bearer ${token}` }) } });
    if (!answer.ok && answer.status !== 404) throw new Error(`GitHub answered ${answer.status} for ${path}`);
    return answer.ok ? answer : null;
  };
  const list = async <T>(path: string): Promise<T[]> => {
    const all: T[] = [];
    for (let n = 1; ; n++) {
      const some = await (await get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${n}`))!.json() as T[];
      all.push(...some);
      if (some.length < 100) return all;
    }
  };
  const read = async (path: string, ref: string): Promise<string | null> => (await get(`contents/${path}?ref=${encodeURIComponent(ref)}`, 'raw+json'))?.text() ?? null;

  const version = versionOf(readFileSync('CLA.md', 'utf8')), base = pr.base.ref, today = new Date().toISOString().slice(0, 10);
  const commits = await list<{ sha: string; author: Account | null; commit: { message: string } }>(`pulls/${pr.number}/commits`);
  const files = await list<{ filename: string; previous_filename?: string }>(`pulls/${pr.number}/files`);
  const verdict = await judge({
    owner: repository.owner.login, version, opener: pr.user,
    commits: commits.map(c => ({ sha: c.sha, author: c.author?.login ? c.author : null, message: c.commit.message })),
    files: files.flatMap(f => f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]),
  }, {
    offered: path => read(path, `refs/pull/${pr.number}/head`),
    inMain: path => read(path, base),
    writers: async path => (await list<{ author: Account | null }>(`commits?path=${path}&sha=${encodeURIComponent(base)}`)).flatMap(c => c.author?.id ?? []),
  });
  // GitHub lists no more than this, so somebody could be left out.
  if (commits.length >= 250 || files.length >= 3000) verdict.problems.push('This pull request is too big to check. Please split it into smaller ones.');

  const lines = verdict.missing.map(a => a.login === pr.user.login && pr.head.repo
    ? `@${a.login}, please read the [contributor agreement](https://github.com/${repository.full_name}/blob/${base}/CLA.md). If you agree, [add your file](${agreementPage(pr.head.repo.full_name, pr.head.ref, a.login, version, today)}): everything is filled in, and you only need to commit it. You do this once.`
    : `@${a.login} has work in this pull request, and has to agree too, by [adding their own file](${agreementPage(repository.full_name, base, a.login, version, today)}). Once it is in, please run this check again.`);
  for (const a of verdict.missing) console.log(`::error::${a.login} has not agreed to version ${version} of the contributor agreement yet. The summary of this check has a link that fills in the file.`);
  for (const p of verdict.problems) console.log(`::error::${p}`);
  for (const sha of verdict.unclear) console.log(`::warning::Commit ${sha} names a co-author without telling their GitHub account. The maintainer needs to ask whether they agree.`);
  const failed = verdict.missing.length + verdict.problems.length > 0;
  const summary = ['## Contributor agreement', ...lines, ...verdict.problems, ...(failed ? [] : ['Everybody whose work is in here has agreed. Thank you!'])].join('\n\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  process.exitCode = failed ? 1 : 0;
}
if (import.meta.main) await main();
