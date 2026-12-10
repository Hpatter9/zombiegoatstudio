// What Claude is working on, per project: local Claude Code sessions on this PC, and claude/ branches on GitHub.
// Plain Node (no Electron), so it can be tested.

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cloudState, githubRemote, insideFolder, parseSession, sessionLink, type CloudBranch, type LocalSession, type ProjectClaude } from '../shared/claude';
import type { RegisteredProject } from '../shared/types';
import type { GitHubClient } from './github';

/** Claude Code's settings folder: CLAUDE_CONFIG_DIR, or ~/.claude. */
export function claudeHome(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 256 * 1024;
/** Sessions older than this are not looked at. */
const MAX_AGE_MS = 14 * 24 * 3600_000;

async function readEdges(file: string, size: number): Promise<{ head: string; tail: string }> {
  const fh = await fs.open(file, 'r');
  try {
    const headBuf = Buffer.alloc(Math.min(size, HEAD_BYTES));
    await fh.read(headBuf, 0, headBuf.length, 0);
    if (size <= HEAD_BYTES) {
      const t = headBuf.toString('utf8');
      return { head: t, tail: t };
    }
    const tailLen = Math.min(size, TAIL_BYTES);
    const tailBuf = Buffer.alloc(tailLen);
    await fh.read(tailBuf, 0, tailLen, size - tailLen);
    return { head: headBuf.toString('utf8'), tail: tailBuf.toString('utf8') };
  } finally {
    await fh.close();
  }
}

/** Parsed sessions, kept while the file's size and time are unchanged. */
const parsed = new Map<string, { key: string; session: LocalSession | null }>();

/** Every recent Claude Code session on this PC, newest first. */
export async function scanLocalSessions(home = claudeHome(), now = Date.now()): Promise<LocalSession[]> {
  const root = path.join(home, 'projects');
  let dirs: string[];
  try {
    dirs = await fs.readdir(root);
  } catch {
    return [];
  }
  const out: LocalSession[] = [];
  for (const d of dirs) {
    let files: string[];
    try {
      files = (await fs.readdir(path.join(root, d))).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const f of files) {
      const file = path.join(root, d, f);
      try {
        const st = await fs.stat(file);
        if (now - st.mtimeMs > MAX_AGE_MS) continue;
        const key = `${st.size}:${st.mtimeMs}`;
        let hit = parsed.get(file);
        if (!hit || hit.key !== key) {
          const { head, tail } = await readEdges(file, st.size);
          hit = { key, session: parseSession(f.replace(/\.jsonl$/, ''), head, tail, st.mtimeMs, now) };
          parsed.set(file, hit);
        }
        // The state depends on the clock, so work it out again from the cached text's times.
        if (hit.session) out.push(restate(hit.session, now));
      } catch {
        // A log being written or rotated; try again next time.
      }
    }
  }
  return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

function restate(s: LocalSession, now: number): LocalSession {
  const age = now - Date.parse(s.lastAt);
  if (age > 24 * 3600_000) return { ...s, state: 'idle' };
  if (s.state === 'working' && age > 3 * 60_000) return { ...s, state: 'waiting' };
  return s;
}

/** The git config for a folder (or the repo it sits in), following worktrees. */
async function gitConfigFor(folder: string): Promise<string | null> {
  let dir = path.resolve(folder);
  for (;;) {
    const dotGit = path.join(dir, '.git');
    try {
      const st = await fs.stat(dotGit);
      if (st.isDirectory()) return await fs.readFile(path.join(dotGit, 'config'), 'utf8');
      const m = /^gitdir:\s*(.+)$/m.exec(await fs.readFile(dotGit, 'utf8'));
      if (!m) return null;
      const gitdir = path.resolve(dir, m[1].trim());
      let common = gitdir;
      try {
        common = path.resolve(gitdir, (await fs.readFile(path.join(gitdir, 'commondir'), 'utf8')).trim());
      } catch {
        // Not a worktree.
      }
      return await fs.readFile(path.join(common, 'config'), 'utf8');
    } catch {
      const up = path.dirname(dir);
      if (up === dir) return null;
      dir = up;
    }
  }
}

const remotes = new Map<string, { owner: string; repo: string } | null>();
/** The GitHub repo a folder belongs to, if it has a GitHub remote. Cached. */
export async function remoteOf(folder: string): Promise<{ owner: string; repo: string } | null> {
  if (!remotes.has(folder)) {
    const cfg = await gitConfigFor(folder).catch(() => null);
    remotes.set(folder, cfg ? githubRemote(cfg) : null);
  }
  return remotes.get(folder)!;
}

const sameRepo = (a: { owner: string; repo: string } | null, b: { owner: string; repo: string } | null) =>
  !!a && !!b && a.owner.toLowerCase() === b.owner.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase();

/** The GitHub repo a project's cloud activity is read from. */
async function repoOf(p: RegisteredProject): Promise<{ owner: string; repo: string } | null> {
  return p.github ? { owner: p.github.owner, repo: p.github.repo } : remoteOf(p.path);
}

/** Local sessions for one project: run in its folder, or (for a GitHub project) in any clone of its repo. */
export async function sessionsFor(p: RegisteredProject, all: LocalSession[], limit = 8): Promise<LocalSession[]> {
  const out: LocalSession[] = [];
  const want = p.github ? { owner: p.github.owner, repo: p.github.repo } : null;
  for (const s of all) {
    if (out.length >= limit) break;
    if (!p.github ? insideFolder(s.cwd, p.path) : sameRepo(await remoteOf(s.cwd), want)) out.push(s);
  }
  return out;
}

const commits = new Map<string, { message: string; date: string }>();
const cloudCache = new Map<string, { at: number; value: { cloud: CloudBranch[]; note: string | null } }>();
const CLOUD_TTL = 40_000;

/** The repo's claude/ branches, newest push first, each with its last commit and any open pull request. */
export async function cloudBranches(client: GitHubClient, owner: string, repo: string, now = Date.now(), limit = 10): Promise<CloudBranch[]> {
  const [refs, pulls] = await Promise.all([client.branchesStartingWith(owner, repo, 'claude/'), client.openPulls(owner, repo).catch(() => [])]);
  // Refs come back by name, not date, so each branch's commit is looked up once (cached by sha: commits never change).
  const infos = await Promise.all(
    refs.slice(-60).map(async (r) => {
      let c = commits.get(r.sha);
      if (!c) {
        c = await client.commitInfo(owner, repo, r.sha);
        commits.set(r.sha, c);
      }
      return { ...r, ...c };
    }),
  );
  return infos
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit)
    .map((b) => {
      const pr = pulls.find((p) => p.branch === b.branch);
      return {
        branch: b.branch,
        sha: b.sha,
        message: b.message.split('\n')[0],
        date: b.date,
        url: `https://github.com/${owner}/${repo}/tree/${b.branch.split('/').map(encodeURIComponent).join('/')}`,
        sessionUrl: sessionLink(b.message),
        state: cloudState(b.date, now),
        pr: pr ? { number: pr.number, title: pr.title, url: pr.url, draft: pr.draft } : null,
      };
    });
}

/** Both views for every project, keyed by project path. */
export async function claudeActivity(projects: RegisteredProject[], client: GitHubClient | null, opts: { home?: string; now?: number } = {}): Promise<Record<string, ProjectClaude>> {
  const now = opts.now ?? Date.now();
  const all = await scanLocalSessions(opts.home, now);
  const out: Record<string, ProjectClaude> = {};
  await Promise.all(
    projects.map(async (p) => {
      const repo = await repoOf(p);
      const local = await sessionsFor(p, all);
      let cloud: CloudBranch[] = [];
      let note: string | null = null;
      if (!repo) note = 'This folder has no GitHub remote, so there are no cloud sessions to show.';
      else if (!client) note = 'Connect GitHub (Add project → Repo on GitHub) to see cloud sessions.';
      else {
        const key = `${repo.owner}/${repo.repo}`.toLowerCase();
        const hit = cloudCache.get(key);
        if (hit && now - hit.at < CLOUD_TTL) ({ cloud, note } = hit.value);
        else {
          try {
            cloud = await cloudBranches(client, repo.owner, repo.repo, now);
          } catch (e) {
            note = `GitHub: ${(e as Error).message}`;
          }
          cloudCache.set(key, { at: now, value: { cloud, note } });
        }
      }
      out[p.path] = { local, cloud, repo: repo ? `${repo.owner}/${repo.repo}` : null, cloudNote: note };
    }),
  );
  return out;
}

/** Forgets cached GitHub answers, e.g. after reconnecting. */
export function clearCloudCache(): void {
  cloudCache.clear();
}
