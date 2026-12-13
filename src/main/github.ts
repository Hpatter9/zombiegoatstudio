// A small GitHub REST client: just what the app needs to read and write a repo's Studio files.
// Plain fetch, no Electron, so it can be tested against a fake server.

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The file changed on GitHub since it was read. */
export class ConflictError extends GitHubError {}

export interface RepoInfo {
  owner: string;
  repo: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  url: string;
  pushedAt: string;
  description: string;
  openIssues: number;
}

export interface RemoteFile {
  text: string;
  sha: string;
}

function toRepo(r: any): RepoInfo {
  return {
    owner: r.owner?.login ?? String(r.full_name).split('/')[0],
    repo: r.name,
    fullName: r.full_name,
    defaultBranch: r.default_branch,
    private: !!r.private,
    url: r.html_url,
    pushedAt: r.pushed_at ?? '',
    description: r.description ?? '',
    // GitHub counts open pull requests as issues too.
    openIssues: typeof r.open_issues_count === 'number' ? r.open_issues_count : 0,
  };
}

const enc = encodeURIComponent;
/** A file path for a URL: each part encoded, slashes kept. */
const filePath = (p: string) => p.split('/').map(enc).join('/');

export class GitHubClient {
  constructor(
    private readonly token: string,
    private readonly base = process.env.ZGS_GITHUB_API || 'https://api.github.com',
  ) {}

  /** The token, for git commands that read a private repo (passed in their environment, never written down). */
  get accessToken(): string {
    return this.token;
  }

  private async req<T>(method: string, path: string, body?: unknown, timeoutMs = 60_000): Promise<T> {
    const res = await fetch(this.base + path, {
      method,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'zombie-mafia-studios',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return undefined as T;
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.message ? String(data.message) : `HTTP ${res.status}`;
      if (res.status === 409 || (res.status === 422 && /sha|fast forward/i.test(msg))) throw new ConflictError(msg, res.status);
      if (res.status === 401) throw new GitHubError('GitHub did not accept the token. Connect GitHub again.', 401);
      if (res.status === 403 && /rate limit/i.test(msg)) throw new GitHubError('GitHub rate limit reached. Try again in a few minutes.', 403);
      throw new GitHubError(msg, res.status);
    }
    return data as T;
  }

  async login(): Promise<string> {
    return (await this.req<any>('GET', '/user')).login;
  }

  /** Repos the token can see, most recently pushed first. */
  async listRepos(): Promise<RepoInfo[]> {
    const out: RepoInfo[] = [];
    for (let page = 1; page <= 5; page++) {
      const batch = await this.req<any[]>('GET', `/user/repos?per_page=100&sort=pushed&page=${page}`);
      out.push(...batch.map(toRepo));
      if (batch.length < 100) break;
    }
    return out;
  }

  async repo(owner: string, repo: string): Promise<RepoInfo> {
    return toRepo(await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}`));
  }

  /** The commit a branch points at. */
  async head(owner: string, repo: string, branch: string): Promise<string> {
    const r = await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}/git/ref/heads/${filePath(branch)}`);
    return r.object.sha;
  }

  /** A text file at a branch, or null when it isn't there. */
  async getFile(owner: string, repo: string, path: string, branch: string): Promise<RemoteFile | null> {
    try {
      const r = await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}/contents/${filePath(path)}?ref=${enc(branch)}`);
      if (Array.isArray(r) || r.type !== 'file') return null;
      return { text: Buffer.from(r.content ?? '', 'base64').toString('utf8'), sha: r.sha };
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  }

  /**
   * Writes one file as one commit. `sha` is the version it replaces (from getFile); without one the file must not exist.
   * Throws ConflictError if the file changed or appeared in the meantime.
   */
  async putFile(owner: string, repo: string, path: string, opts: { text: string; sha?: string; message: string; branch: string }): Promise<string> {
    const r = await this.req<any>('PUT', `/repos/${enc(owner)}/${enc(repo)}/contents/${filePath(path)}`, {
      message: opts.message,
      content: Buffer.from(opts.text, 'utf8').toString('base64'),
      branch: opts.branch,
      ...(opts.sha ? { sha: opts.sha } : {}),
    });
    return r.content.sha;
  }

  /** Adds several new files in a single commit on top of the branch. Fails with ConflictError if the branch moved. */
  async commitFiles(owner: string, repo: string, branch: string, files: Record<string, string>, message: string): Promise<void> {
    const R = `/repos/${enc(owner)}/${enc(repo)}`;
    const parent = await this.head(owner, repo, branch);
    const commit = await this.req<any>('GET', `${R}/git/commits/${parent}`);
    const tree = await this.req<any>('POST', `${R}/git/trees`, {
      base_tree: commit.tree.sha,
      tree: Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
    });
    const created = await this.req<any>('POST', `${R}/git/commits`, { message, tree: tree.sha, parents: [parent] });
    await this.req('PATCH', `${R}/git/refs/heads/${filePath(branch)}`, { sha: created.sha, force: false });
  }
  /** Branches whose names start with a prefix (e.g. "claude/"), with the commit each points at. */
  async branchesStartingWith(owner: string, repo: string, prefix: string): Promise<{ branch: string; sha: string }[]> {
    const refs = await this.req<any[]>('GET', `/repos/${enc(owner)}/${enc(repo)}/git/matching-refs/heads/${filePath(prefix)}`);
    return refs.map((r) => ({ branch: String(r.ref).replace(/^refs\/heads\//, ''), sha: r.object.sha }));
  }

  /** A commit's message and date. */
  async commitInfo(owner: string, repo: string, sha: string): Promise<{ message: string; date: string }> {
    const c = await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}/git/commits/${sha}`);
    return { message: c.message ?? '', date: c.committer?.date ?? c.author?.date ?? '' };
  }

  /** Every file in a commit's tree, with its blob sha and size. `truncated` is set when GitHub cut a huge tree short. */
  async tree(owner: string, repo: string, sha: string): Promise<{ files: { path: string; sha: string; size: number }[]; truncated: boolean }> {
    // A huge repo's whole tree can be slow or refused; the caller falls back to reading folder by folder.
    const t = await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}/git/trees/${enc(sha)}?recursive=1`, undefined, 25_000);
    const files = (t.tree ?? []).filter((e: any) => e.type === 'blob').map((e: any) => ({ path: e.path, sha: e.sha, size: e.size ?? 0 }));
    return { files, truncated: !!t.truncated };
  }

  /** One folder of a tree (not recursive): its files and subfolders, by name. `sha` is a commit or tree sha. */
  async folder(owner: string, repo: string, sha: string): Promise<{ name: string; type: 'blob' | 'tree'; sha: string; size: number }[]> {
    const t = await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}/git/trees/${enc(sha)}`);
    return (t.tree ?? [])
      .filter((e: any) => e.type === 'blob' || e.type === 'tree')
      .map((e: any) => ({ name: e.path, type: e.type, sha: e.sha, size: e.size ?? 0 }));
  }

  /** A file's raw bytes at a commit, by path. Null if there is no such file. */
  async fileBytes(owner: string, repo: string, path: string, ref: string): Promise<Buffer | null> {
    try {
      const r = await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}/contents/${filePath(path)}?ref=${enc(ref)}`);
      if (Array.isArray(r) || r.type !== 'file') return null;
      // Files over 1 MB come without content; their blob has it.
      if (r.encoding === 'base64' || (r.content && r.encoding !== 'none')) return Buffer.from(r.content ?? '', 'base64');
      return r.sha ? this.blob(owner, repo, r.sha) : null;
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  }

  /** A blob's raw bytes. */
  async blob(owner: string, repo: string, sha: string): Promise<Buffer> {
    const b = await this.req<any>('GET', `/repos/${enc(owner)}/${enc(repo)}/git/blobs/${enc(sha)}`);
    return Buffer.from(b.content ?? '', b.encoding === 'base64' ? 'base64' : 'utf8');
  }

  /** The newest commits on a branch (at most 100), newest first. */
  async commits(owner: string, repo: string, branch: string): Promise<{ sha: string; message: string; date: string; author: string; url: string }[]> {
    const list = await this.req<any[]>('GET', `/repos/${enc(owner)}/${enc(repo)}/commits?sha=${enc(branch)}&per_page=100`);
    return list.map((c) => ({
      sha: c.sha,
      message: c.commit?.message ?? '',
      date: c.commit?.committer?.date ?? c.commit?.author?.date ?? '',
      author: c.commit?.author?.name ?? c.author?.login ?? '',
      url: c.html_url ?? '',
    }));
  }

  /** Open pull requests, newest first. */
  async openPulls(owner: string, repo: string): Promise<{ number: number; title: string; url: string; draft: boolean; branch: string }[]> {
    const prs = await this.req<any[]>('GET', `/repos/${enc(owner)}/${enc(repo)}/pulls?state=open&per_page=50`);
    return prs.map((p) => ({ number: p.number, title: p.title, url: p.html_url, draft: !!p.draft, branch: p.head?.ref ?? '' }));
  }
}

/** "owner/repo", a github.com URL, or "git@github.com:owner/repo.git" → owner and repo. */
export function parseRepoRef(input: string): { owner: string; repo: string } | null {
  const s = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = /^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:)?([\w.-]+)\/([\w.-]+)$/i.exec(s);
  return m ? { owner: m[1], repo: m[2] } : null;
}
