// What a project is and how busy it is, read from the repo itself: name, description, tech, icon, recent commits and
// open pull requests. Works the same for a folder on this PC and a repo on GitHub, through a RepoReader.
// Plain Node: the icon is shrunk by a function passed in, so this can be tested without Electron.

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  commitDays,
  detectDescription,
  detectName,
  detectTech,
  detectType,
  findGodotProject,
  iconCandidates,
  maybeIcon,
  parseGodot,
  parsePackageJson,
  titleFromSlug,
  type RepoFacts,
} from '../shared/detect';
import type { ProjectInsight, ProjectJson, RepoCommit, RepoPull } from '../shared/types';
import type { GitHubClient } from './github';

export interface RepoReader {
  /** Changes whenever the repo's content does (a commit sha), or null when there is no cheap way to tell. */
  stamp(): Promise<string | null>;
  /** File paths relative to the root, with / separators. */
  list(): Promise<string[]>;
  read(rel: string): Promise<string | null>;
  bytes(rel: string): Promise<Buffer | null>;
  /** The newest commits (up to 100), newest first. */
  commits(): Promise<RepoCommit[]>;
  pulls(): Promise<RepoPull[] | null>;
  /** Open issues not counting pull requests, and the repo's web address, when known. */
  meta(): Promise<Meta>;
  /**
   * Every image (plus project.godot and .gdignore files) in folders `keepDir` accepts, for the art view. `partial` is
   * set when the repo was too big to list whole.
   */
  listArt(keepDir: (name: string) => boolean): Promise<{ files: string[]; partial: boolean }>;
  /** An image's bytes, up to MAX_IMAGE_BYTES. */
  image(rel: string): Promise<Buffer | null>;
  /** Names a file's content, when that is cheap to know (a GitHub blob sha), for caching. */
  contentKey(rel: string): Promise<string | null>;
}

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const ART_FILE = /\.(png|jpe?g|webp|gif|svg|bmp)$|(^|\/)(project\.godot|\.gdignore)$/i;

export interface Meta {
  openIssues?: number;
  url?: string;
  description?: string;
  /** A folder only: GitHub's branch head is a commit the folder doesn't have. */
  behind?: boolean;
}

/** Turns icon bytes into a small data: URL, or null if it can't. */
export type IconMaker = (bytes: Buffer, ext: string) => string | null;

const MAX_ICON_BYTES = 3 * 1024 * 1024;
const WEEK = 7 * 86_400_000;

/** Reads everything the app shows about a repo. Parts that fail are left out, and the first failure is reported. */
export async function readInsight(reader: RepoReader, project: ProjectJson | null, baseName: string, makeIcon: IconMaker, now = new Date()): Promise<ProjectInsight> {
  let problem: string | undefined;
  const soft = async <T>(p: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await p;
    } catch (e) {
      problem ??= (e as Error).message;
      return fallback;
    }
  };

  const paths = await soft(reader.list(), [] as string[]);
  const godotPath = findGodotProject(paths);
  // The files at the root are read directly too, in case the listing was cut short.
  const readmePath = paths.find((p) => /^readme(\.md|\.markdown|\.txt)?$/i.test(p)) ?? 'README.md';
  const [godotText, pkgText, readme] = await Promise.all([
    godotPath ? soft(reader.read(godotPath), null) : soft(reader.read('project.godot'), null),
    soft(reader.read('package.json'), null),
    soft(reader.read(readmePath), null),
  ]);
  const facts: RepoFacts = {
    godot: godotText ? parseGodot(godotText) : undefined,
    pkg: pkgText ? parsePackageJson(pkgText) : undefined,
    readme,
    paths,
  };

  // project.json wins once Hunter has named the project; the name made from the folder is only a placeholder.
  // A new project.json gets id = slug of the name and name = title of the folder or repo name, so a name that is
  // still the title of its own id (or of this folder's name) was never chosen by Hunter. Compared exactly, so
  // "SCRAPFALL" (id "scrapfall") counts as chosen.
  const placeholder = titleFromSlug(baseName);
  const own = project?.name?.trim();
  const fromId = typeof project?.id === 'string' && project.id ? titleFromSlug(project.id) : null;
  const untouched = !own || own === placeholder || own === fromId;
  const detected = detectName(facts);
  const detectedFrom = facts.godot?.name ? godotPath ?? 'project.godot' : facts.pkg?.title ? 'package.json' : readmePath;
  const name = untouched && detected ? detected : own || detected || placeholder;
  const detectedType = detectType(facts);
  const type = untouched && paths.length ? detectedType : (project?.type ?? detectedType);

  const [commits, pulls, meta] = await Promise.all([soft(reader.commits(), [] as RepoCommit[]), soft(reader.pulls(), null), soft(reader.meta(), {})]);

  let icon: string | undefined;
  let iconPath: string | undefined;
  const explicit = typeof project?.icon === 'string' ? project.icon : undefined;
  const godotDir = godotPath?.includes('/') ? godotPath.slice(0, godotPath.lastIndexOf('/')) : '';
  // The icon project.json or project.godot names is tried first even if the listing missed it.
  const named = [explicit, facts.godot?.icon?.startsWith('res://') ? (godotDir ? godotDir + '/' : '') + facts.godot.icon.slice(6) : undefined];
  const tries = [...new Set([...named.filter((x): x is string => !!x), ...iconCandidates(paths, { explicit, godotIcon: facts.godot?.icon, godotDir })])];
  for (const rel of tries.slice(0, 5)) {
    const bytes = await soft(reader.bytes(rel), null);
    if (!bytes || bytes.length === 0 || bytes.length > MAX_ICON_BYTES) continue;
    const url = makeIcon(bytes, rel.slice(rel.lastIndexOf('.') + 1).toLowerCase());
    if (url) {
      icon = url;
      iconPath = rel;
      break;
    }
  }

  const tech = detectTech(facts);
  return {
    name,
    nameFromRepo: !!own && name !== own,
    nameSource: untouched && detected ? detectedFrom : '.studio/project.json',
    behind: meta.behind,
    type,
    typeFromRepo: !!project && type !== project.type,
    description: detectDescription(facts) ?? meta.description,
    icon,
    iconPath,
    tech,
    version: facts.pkg?.version && facts.pkg.version !== '0.0.0' ? facts.pkg.version : undefined,
    commits: commits.slice(0, 8).map((c) => ({ ...c, message: c.message.split(/\r?\n/)[0] })),
    commitDays: commitDays(
      commits.map((c) => c.date),
      now,
    ),
    commitsWeek: commits.filter((c) => now.getTime() - new Date(c.date).getTime() < WEEK).length,
    lastCommit: commits[0]?.date || undefined,
    pulls,
    openIssues: meta.openIssues !== undefined && pulls ? Math.max(0, meta.openIssues - pulls.length) : undefined,
    repoUrl: meta.url,
    problem,
  };
}

/** Folders never worth listing when looking for icons and manifests. */
const SKIP = new Set(['node_modules', '.git', '.godot', '.import', 'Pods', 'DerivedData', 'dist', 'out', 'build', 'release', '.venv', 'venv', '__pycache__', 'obj', 'bin', '.gradle', 'Library', 'Temp', '.next', 'coverage']);

/** Extensions that tell what a project is written in; one file of each is enough. */
const TELLING_EXT = /\.(cs|gd|py|html|ts|js)$/i;

/**
 * Lists the files of a folder that say what the project is: possible icons, project.godot, package.json, READMEs and
 * one file per telling extension. Goes level by level (files near the top first), skips build output and
 * dependencies, and stops after `maxFiles` kept files or `maxVisits` entries, so a huge art folder can't hide the rest.
 */
export async function listFolder(root: string, maxDepth = 6, maxFiles = 5000, maxVisits = 300_000): Promise<string[]> {
  const out: string[] = [];
  const seenExt = new Set<string>();
  let visits = 0;
  let level = [''];
  for (let depth = 0; depth <= maxDepth && level.length; depth++) {
    const next: string[] = [];
    for (const rel of level) {
      let entries: import('node:fs').Dirent[];
      try {
        entries = await fs.readdir(path.join(root, rel), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (++visits > maxVisits || out.length >= maxFiles) return out;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!SKIP.has(e.name) && !e.name.startsWith('.')) next.push(r);
        } else if (e.isFile()) {
          const ext = TELLING_EXT.exec(e.name)?.[1]?.toLowerCase();
          const keep = maybeIcon(r) || /^(project\.godot|package\.json)$/.test(e.name) || /^readme(\.\w+)?$/i.test(e.name) || (ext && !seenExt.has(ext));
          if (ext) seenExt.add(ext);
          if (keep) out.push(r);
        }
      }
    }
    level = next;
  }
  return out;
}

/** Commits from `git log` in a folder, newest first. No git, or not a repo: none. */
export function gitLog(root: string, max = 100): Promise<RepoCommit[]> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-C', root, 'log', '-n', String(max), '--format=%H%x1f%aI%x1f%an%x1f%s'],
      { timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve([]);
        resolve(
          stdout
            .split('\n')
            .filter(Boolean)
            .map((l) => {
              const [sha, date, author, message] = l.split('\x1f');
              return { sha, date, author, message: message ?? '' };
            }),
        );
      },
    );
  });
}

/** A project folder on this PC. Pull requests come from GitHub when the folder has a GitHub remote. */
export class FolderReader implements RepoReader {
  constructor(
    private readonly root: string,
    private readonly remote: { owner: string; repo: string } | null,
    private readonly client: GitHubClient | null,
    private readonly opts: { maxFiles?: number } = {},
  ) {}

  async stamp(): Promise<string | null> {
    return null;
  }
  list(): Promise<string[]> {
    return listFolder(this.root, 5, this.opts.maxFiles);
  }
  async read(rel: string): Promise<string | null> {
    return fs.readFile(path.join(this.root, ...rel.split('/')), 'utf8').catch(() => null);
  }
  async bytes(rel: string): Promise<Buffer | null> {
    return fs.readFile(path.join(this.root, ...rel.split('/'))).catch(() => null);
  }
  async listArt(keepDir: (name: string) => boolean): Promise<{ files: string[]; partial: boolean }> {
    const files: string[] = [];
    let visits = 0;
    let level = [''];
    while (level.length) {
      const next: string[] = [];
      for (const rel of level) {
        let entries: import('node:fs').Dirent[];
        try {
          entries = await fs.readdir(path.join(this.root, rel), { withFileTypes: true });
        } catch {
          continue;
        }
        for (const e of entries) {
          if (++visits > 400_000) return { files, partial: true };
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) {
            if (keepDir(e.name)) next.push(r);
          } else if (e.isFile() && ART_FILE.test(r)) files.push(r);
        }
      }
      level = next;
    }
    return { files, partial: false };
  }
  async image(rel: string): Promise<Buffer | null> {
    const full = path.resolve(this.root, ...rel.split('/'));
    // Only files inside the project folder.
    if (!full.startsWith(path.resolve(this.root) + path.sep)) return null;
    try {
      const st = await fs.stat(full);
      if (!st.isFile() || st.size > MAX_IMAGE_BYTES) return null;
      return await fs.readFile(full);
    } catch {
      return null;
    }
  }
  async contentKey(): Promise<string | null> {
    return null;
  }
  async commits(): Promise<RepoCommit[]> {
    const list = await gitLog(this.root);
    const base = this.remote ? `https://github.com/${this.remote.owner}/${this.remote.repo}/commit/` : null;
    return base ? list.map((c) => ({ ...c, url: base + c.sha })) : list;
  }
  async pulls(): Promise<RepoPull[] | null> {
    if (!this.remote || !this.client) return null;
    return this.client.openPulls(this.remote.owner, this.remote.repo);
  }
  async meta(): Promise<Meta> {
    if (!this.remote) return {};
    if (!this.client) return { url: `https://github.com/${this.remote.owner}/${this.remote.repo}` };
    const r = await this.client.repo(this.remote.owner, this.remote.repo);
    const head = await this.client.head(this.remote.owner, this.remote.repo, r.defaultBranch).catch(() => null);
    const has = head ? await hasCommit(this.root, head) : null;
    const behind = has === null ? undefined : !has;
    return { openIssues: r.openIssues, url: r.url, description: r.description || undefined, behind };
  }
}

const git = (root: string, args: string[]) =>
  new Promise<boolean>((resolve) => execFile('git', ['-C', root, ...args], { timeout: 5000, windowsHide: true }, (err) => resolve(!err)));

/** Whether a folder's git repo has a commit (on any branch). Null when git or the repo can't be used. */
export async function hasCommit(root: string, sha: string): Promise<boolean | null> {
  if (!(await git(root, ['rev-parse', '--git-dir']))) return null;
  return git(root, ['cat-file', '-e', `${sha}^{commit}`]);
}

/** A repo on GitHub, read at the branch head. The file tree is fetched once per head. */
type TreeEntry = { head: string; files: Map<string, { sha: string; size: number }>; complete: boolean; art?: { files: string[]; partial: boolean } };
/** File lists by repo, kept across readers: a commit's files never change, and a big repo costs many requests. */
const trees = new Map<string, TreeEntry>();

export class GitHubReader implements RepoReader {
  private get treeFor(): TreeEntry | null {
    return trees.get(`${this.owner}/${this.repo}`.toLowerCase()) ?? null;
  }
  private set treeFor(t: TreeEntry) {
    trees.set(`${this.owner}/${this.repo}`.toLowerCase(), t);
  }

  constructor(
    private readonly client: GitHubClient,
    private readonly owner: string,
    private readonly repo: string,
    private readonly branch: string,
    private readonly getHead: () => Promise<string>,
  ) {}

  stamp(): Promise<string | null> {
    return this.getHead();
  }

  private async tree(): Promise<Map<string, { sha: string; size: number }>> {
    const head = await this.getHead();
    if (this.treeFor?.head !== head) {
      const files = new Map<string, { sha: string; size: number }>();
      let complete = false;
      try {
        const t = await this.client.tree(this.owner, this.repo, head);
        for (const f of t.files) files.set(f.path, { sha: f.sha, size: f.size });
        complete = !t.truncated;
      } catch {
        // A big repo's whole tree can time out or be refused: read the top folders one by one instead.
      }
      if (!complete) await this.walk(head, files);
      this.treeFor = { head, files, complete };
    }
    return this.treeFor.files;
  }

  /** Lists the root and the folders under it, a few levels deep, the way listFolder does on a PC. */
  private async walk(head: string, files: Map<string, { sha: string; size: number }>, maxDepth = 2, maxFolders = 60): Promise<void> {
    let level: { rel: string; sha: string }[] = [{ rel: '', sha: head }];
    let folders = 0;
    for (let depth = 0; depth <= maxDepth && level.length; depth++) {
      const next: { rel: string; sha: string }[] = [];
      for (const { rel, sha } of level) {
        if (++folders > maxFolders) return;
        // The root failing means the repo can't be read at all; a subfolder failing is skipped.
        const entries = depth === 0 ? await this.client.folder(this.owner, this.repo, sha) : await this.client.folder(this.owner, this.repo, sha).catch(() => []);
        for (const e of entries) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.type === 'tree') {
            if (!SKIP.has(e.name) && !e.name.startsWith('.')) next.push({ rel: r, sha: e.sha });
          } else if (!files.has(r)) files.set(r, { sha: e.sha, size: e.size });
        }
      }
      level = next;
    }
  }

  async list(): Promise<string[]> {
    return [...(await this.tree()).keys()];
  }
  async read(rel: string): Promise<string | null> {
    const b = await this.bytes(rel);
    return b ? b.toString('utf8') : null;
  }
  async bytes(rel: string): Promise<Buffer | null> {
    const files = await this.tree();
    const f = files.get(rel);
    if (f) return f.size > MAX_ICON_BYTES ? null : this.client.blob(this.owner, this.repo, f.sha);
    // Not in a partial listing: ask for the file by its path.
    if (this.treeFor?.complete) return null;
    const b = await this.client.fileBytes(this.owner, this.repo, rel, this.treeFor!.head);
    return b && b.length <= MAX_ICON_BYTES ? b : null;
  }
  async listArt(keepDir: (name: string) => boolean): Promise<{ files: string[]; partial: boolean }> {
    const files = await this.tree();
    const entry = this.treeFor!;
    if (!entry.complete) {
      // The whole tree wasn't available: walk the folders that can hold art, as deep as they go.
      entry.art ??= await this.walkArt(entry.head, keepDir);
      return entry.art;
    }
    const ok = (p: string) => p.split('/').slice(0, -1).every(keepDir);
    return { files: [...files.keys()].filter((p) => ART_FILE.test(p) && ok(p)), partial: false };
  }

  private async walkArt(head: string, keepDir: (name: string) => boolean, maxFolders = 1500): Promise<{ files: string[]; partial: boolean }> {
    const files: string[] = [];
    const known = this.treeFor!.files;
    let level: { rel: string; sha: string }[] = [{ rel: '', sha: head }];
    let folders = 0;
    while (level.length) {
      const next: { rel: string; sha: string }[] = [];
      for (const { rel, sha } of level) {
        if (++folders > maxFolders) return { files, partial: true };
        const entries = await this.client.folder(this.owner, this.repo, sha).catch(() => null);
        if (!entries) {
          if (!rel) throw new Error('GitHub would not list the repo.');
          continue;
        }
        for (const e of entries) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.type === 'tree') {
            if (keepDir(e.name)) next.push({ rel: r, sha: e.sha });
          } else if (ART_FILE.test(r)) {
            files.push(r);
            if (!known.has(r)) known.set(r, { sha: e.sha, size: e.size });
          }
        }
      }
      level = next;
    }
    return { files, partial: false };
  }

  async image(rel: string): Promise<Buffer | null> {
    const f = (await this.tree()).get(rel);
    if (f) return f.size > MAX_IMAGE_BYTES ? null : this.client.blob(this.owner, this.repo, f.sha);
    if (this.treeFor?.complete) return null;
    const b = await this.client.fileBytes(this.owner, this.repo, rel, this.treeFor!.head);
    return b && b.length <= MAX_IMAGE_BYTES ? b : null;
  }
  async contentKey(rel: string): Promise<string | null> {
    return (await this.tree()).get(rel)?.sha ?? null;
  }

  commits(): Promise<RepoCommit[]> {
    return this.client.commits(this.owner, this.repo, this.branch);
  }
  pulls(): Promise<RepoPull[] | null> {
    return this.client.openPulls(this.owner, this.repo);
  }
  async meta(): Promise<Meta> {
    const r = await this.client.repo(this.owner, this.repo);
    return { openIssues: r.openIssues, url: r.url, description: r.description || undefined };
  }
}

/**
 * Insights cached per project. An entry is reused while the repo's stamp is unchanged and it is younger than `maxAge`
 * (pull requests and issues change without a commit, so entries still expire).
 */
export class InsightCache<T = ProjectInsight> {
  private entries = new Map<string, { stamp: string | null; at: number; value: T }>();
  private running = new Map<string, Promise<T>>();

  constructor(private readonly maxAge = 3 * 60_000) {}

  async get(key: string, reader: Pick<RepoReader, 'stamp'>, build: () => Promise<T>): Promise<T> {
    const stamp = await reader.stamp().catch(() => null);
    const hit = this.entries.get(key);
    if (hit && hit.stamp === stamp && Date.now() - hit.at < this.maxAge) return hit.value;
    let run = this.running.get(key);
    if (!run) {
      run = build().finally(() => this.running.delete(key));
      this.running.set(key, run);
    }
    const value = await run;
    this.entries.set(key, { stamp, at: Date.now(), value });
    return value;
  }

  /** Forgets a project, so the next read is fresh (after a local file change or an edit to project.json). */
  drop(key: string): void {
    this.entries.delete(key);
  }
}
