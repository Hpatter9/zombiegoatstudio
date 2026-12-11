// What Claude is working on, per project: the claude/ branches its cloud sessions push to on GitHub.
// Plain Node (no Electron), so it can be tested.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { cloudState, githubRemote, sessionLink, type CloudBranch, type ProjectClaude } from '../shared/claude';
import type { RegisteredProject } from '../shared/types';
import type { GitHubClient } from './github';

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

/** The GitHub repo a project's cloud activity is read from. */
async function repoOf(p: RegisteredProject): Promise<{ owner: string; repo: string } | null> {
  return p.github ? { owner: p.github.owner, repo: p.github.repo } : remoteOf(p.path);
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

/** Cloud activity for every project, keyed by project path. */
export async function claudeActivity(projects: RegisteredProject[], client: GitHubClient | null, opts: { now?: number } = {}): Promise<Record<string, ProjectClaude>> {
  const now = opts.now ?? Date.now();
  const out: Record<string, ProjectClaude> = {};
  await Promise.all(
    projects.map(async (p) => {
      const repo = await repoOf(p);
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
      out[p.path] = { cloud, repo: repo ? `${repo.owner}/${repo.repo}` : null, cloudNote: note };
    }),
  );
  return out;
}

/** Forgets cached GitHub answers, e.g. after reconnecting. */
export function clearCloudCache(): void {
  cloudCache.clear();
}
