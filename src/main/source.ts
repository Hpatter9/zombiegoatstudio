// Where a project's files live: a folder on this computer, or a branch of a GitHub repo.
// The summary, page and edit code only ever goes through this interface.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { GitHubRef } from '../shared/types';
import { writeAtomic } from './fsAtomic';
import { ConflictError, GitHubClient, GitHubError } from './github';

export interface ProjectSource {
  readonly kind: 'local' | 'github';
  /** The project's key in settings: a folder path, or `github:owner/repo`. */
  readonly key: string;
  /** Null when the project can be reached; otherwise the problem, in plain words. */
  check(): Promise<string | null>;
  /** A file's text, or null when it is missing. `fresh` skips any cache (used just before an edit). */
  read(rel: string, opts?: { fresh?: boolean }): Promise<string | null>;
  /** Replaces a file read just before. Throws ConflictError if it changed in between (GitHub only). */
  write(rel: string, text: string, message: string): Promise<void>;
}

export class LocalSource implements ProjectSource {
  readonly kind = 'local' as const;
  constructor(readonly key: string) {}

  private abs(rel: string): string {
    return path.join(this.key, ...rel.split('/'));
  }

  async check(): Promise<string | null> {
    try {
      return (await fs.stat(this.key)).isDirectory() ? null : 'The folder is missing.';
    } catch {
      return 'The folder is missing.';
    }
  }

  async read(rel: string): Promise<string | null> {
    try {
      return await fs.readFile(this.abs(rel), 'utf8');
    } catch {
      return null;
    }
  }

  async write(rel: string, text: string): Promise<void> {
    await writeAtomic(this.abs(rel), text);
  }
}

export function githubKey(owner: string, repo: string): string {
  return `github:${owner}/${repo}`.toLowerCase();
}

export function isGithubKey(key: string): boolean {
  return key.startsWith('github:');
}

interface Cache {
  head: string | null;
  checkedAt: number;
  files: Map<string, { text: string; sha: string } | null>;
}

/** Shared by every GitHubSource for the same repo, so the home screen and a project page don't fetch twice. */
const caches = new Map<string, Cache>();

/** How long a branch's head is trusted before asking GitHub again. */
const HEAD_TTL = 20_000;

export class GitHubSource implements ProjectSource {
  readonly kind = 'github' as const;
  readonly key: string;

  constructor(
    readonly ref: GitHubRef,
    private readonly client: GitHubClient | null,
  ) {
    this.key = githubKey(ref.owner, ref.repo);
  }

  private get cache(): Cache {
    let c = caches.get(this.key);
    if (!c) caches.set(this.key, (c = { head: null, checkedAt: 0, files: new Map() }));
    return c;
  }

  private gh(): GitHubClient {
    if (!this.client) throw new GitHubError('GitHub is not connected. Connect it from Add project → From GitHub.', 401);
    return this.client;
  }

  /** Asks GitHub for the branch head (at most every 20 s unless forced). True when it moved, which empties the cache. */
  async refresh(force = false): Promise<boolean> {
    const c = this.cache;
    if (!force && c.head && Date.now() - c.checkedAt < HEAD_TTL) return false;
    const head = await this.gh().head(this.ref.owner, this.ref.repo, this.ref.branch);
    c.checkedAt = Date.now();
    if (head === c.head) return false;
    const moved = c.head !== null;
    c.head = head;
    c.files.clear();
    return moved;
  }

  /** The branch head commit (checked at most every 20 s). */
  async headSha(): Promise<string> {
    await this.refresh();
    return this.cache.head!;
  }

  async check(): Promise<string | null> {
    if (!this.client) return 'GitHub is not connected.';
    try {
      await this.refresh();
      return null;
    } catch (e) {
      const err = e as GitHubError;
      if (err.status === 404) return `Can't see ${this.ref.owner}/${this.ref.repo} (branch ${this.ref.branch}) on GitHub. It may be private to another account, renamed, or the branch deleted.`;
      return `GitHub: ${err.message}`;
    }
  }

  async read(rel: string, opts?: { fresh?: boolean }): Promise<string | null> {
    const c = this.cache;
    if (!opts?.fresh) {
      await this.refresh();
      if (c.files.has(rel)) return c.files.get(rel)?.text ?? null;
    }
    const f = await this.gh().getFile(this.ref.owner, this.ref.repo, rel, this.ref.branch);
    c.files.set(rel, f);
    return f?.text ?? null;
  }

  async write(rel: string, text: string, message: string): Promise<void> {
    const c = this.cache;
    const before = c.files.get(rel);
    await this.gh().putFile(this.ref.owner, this.ref.repo, rel, { text, sha: before?.sha, message, branch: this.ref.branch });
    // Our own commit moved the head: read everything fresh next time.
    c.head = null;
    c.checkedAt = 0;
    c.files.clear();
  }

  /** Adds files that don't exist yet, in one commit. Returns what it added. */
  async createMissing(files: Record<string, string>, message: string): Promise<string[]> {
    const missing: Record<string, string> = {};
    for (const [rel, text] of Object.entries(files)) {
      if ((await this.read(rel, { fresh: true })) === null) missing[rel] = text;
    }
    const rels = Object.keys(missing);
    if (!rels.length) return [];
    await this.gh().commitFiles(this.ref.owner, this.ref.repo, this.ref.branch, missing, message);
    this.cache.head = null;
    this.cache.files.clear();
    return rels;
  }
}

export { ConflictError };
