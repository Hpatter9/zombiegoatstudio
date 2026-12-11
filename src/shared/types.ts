// Types shared by the main process, the preload bridge and the renderer.

export type ProjectType = 'game' | 'app';

export interface ProjectLink {
  label: string;
  url: string;
}

/** `.studio/project.json`. Unknown keys are kept as they are when the file is written back. */
export interface ProjectJson {
  id: string;
  name: string;
  type: ProjectType;
  color: string;
  assetsDir: string;
  sharedAssetRepos: string[];
  links: ProjectLink[];
  [extra: string]: unknown;
}

/** A request in .studio/art/requests.json, the app's first format (see src/shared/art.ts for what is read now). */
export type ArtStatusJson = 'needed' | 'generated' | 'approved' | 'in-game';

export interface ArtRequestJson {
  id: string;
  title: string;
  kind: string;
  size: string;
  notes: string;
  status: ArtStatusJson;
  taskId?: string;
  target: string;
  files: string[];
  createdAt: string;
  updatedAt: string;
  [extra: string]: unknown;
}

/** A project's art requests, from every request list found in its repo. */
export interface ProjectArtRequests {
  requests: import('./art').ArtRequest[];
  /** The files they were read from. */
  files: string[];
  counts: Record<import('./art').ArtStatus, number>;
  problem?: string;
}

/** The images a project's game ships (see gameImages in src/shared/art.ts). */
export interface ProjectArtImages {
  /** The folders searched: a Godot project's folder, or src, public, assets… '' is the repo root. */
  roots: string[];
  images: string[];
  /** The repo was too big to list whole, so some images may be missing. */
  partial: boolean;
}

/** A GitHub repo and the branch whose Studio files the app reads and writes. */
export interface GitHubRef {
  owner: string;
  repo: string;
  branch: string;
}

/**
 * A project Hunter has registered. Stored in app settings, not in the repo.
 * `path` is the folder, or `github:owner/repo` for a project read from GitHub.
 */
export interface RegisteredProject {
  path: string;
  addedAt: string;
  github?: GitHubRef;
}

/** A shared asset library (such as chronos-assets): a target for art, not a project. */
export interface AssetLibrary {
  path: string;
  name: string;
  addedAt: string;
}

export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface TodayItem {
  projectPath: string;
  taskId: string;
  addedAt: string;
}

/** App-only settings, kept in the app's user-data folder. */
export interface AppSettings {
  version: 1;
  projects: RegisteredProject[];
  assetLibraries: AssetLibrary[];
  inboxDir: string;
  today: TodayItem[];
  window: WindowState;
  /** The GitHub token pasted into the app, encrypted with the OS key store (base64). Absent when using the GitHub CLI. */
  githubToken?: string;
  /** Claude cloud sessions started from the app, newest first. */
  cloudSessions: CloudSessionRecord[];
  /** Where Claude Code is, when Hunter set it by hand. */
  claudePath?: string;
}

/** A Claude Code cloud session the app started, and the messages the app sent it. */
export interface CloudSessionRecord {
  id: string;
  url: string;
  projectPath: string;
  title: string;
  startedAt: string;
  /** What it was started from, if anything. */
  taskId?: string;
  requestId?: string;
  messages: { at: string; text: string }[];
}

/** Whether the app can start Claude sessions on Hunter's subscription. */
export interface ClaudeSetup {
  /** Claude Code's path, when found. */
  path: string | null;
  version: string | null;
  /** How Claude Code is signed in: with a Claude account (the subscription), with an API key, or not at all. */
  login: 'claude-account' | 'api-key' | 'none' | 'unknown';
  /** The account's email or plan, when Claude Code says. */
  account?: string;
  /** An Anthropic API key or other billing setting is set on this PC; the app removes it for the sessions it starts. */
  apiKeyOnPc: boolean;
  /** What to do, when the app can't start sessions yet. */
  problem?: string;
}

export interface RepoCommit {
  sha: string;
  /** First line only. */
  message: string;
  /** ISO time. */
  date: string;
  author: string;
  url?: string;
}

export interface RepoPull {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  branch: string;
}

/** What the app reads from the repo itself, beyond the Studio files. */
export interface ProjectInsight {
  /** The name to show: project.json's, unless that is still the one made from the folder or repo name. */
  name: string;
  /** True when `name` came from the repo and differs from project.json. */
  nameFromRepo: boolean;
  /** The file the name was read from, like "game/project.godot" or ".studio/project.json". */
  nameSource: string;
  /** A folder project only: GitHub has commits this folder doesn't have yet (it needs a pull). */
  behind?: boolean;
  type: ProjectType;
  typeFromRepo: boolean;
  description?: string;
  /** A small image of the project's icon, as a data: URL. */
  icon?: string;
  /** Where the icon came from, relative to the repo root. */
  iconPath?: string;
  /** Engine and main libraries, like "Godot 4.7", "C#". */
  tech: string[];
  version?: string;
  /** Newest first, at most 8. */
  commits: RepoCommit[];
  /** Commits per day for the last 14 days, oldest first. */
  commitDays: number[];
  commitsWeek: number;
  /** Newest commit time (ISO), if any were found. */
  lastCommit?: string;
  /** Open pull requests, or null when they can't be read (no GitHub). */
  pulls: RepoPull[] | null;
  /** Open issues not counting pull requests, when known. */
  openIssues?: number;
  /** A link to the repo or the README on GitHub, when there is one. */
  repoUrl?: string;
  /** Set when part of the repo could not be read. */
  problem?: string;
}

/** What a home card shows for one project. */
export interface ProjectSummary {
  path: string;
  /** Set for a project read from GitHub instead of a folder. */
  github?: GitHubRef & { url: string };
  /** False when the folder has gone missing (or the GitHub repo can't be reached). */
  found: boolean;
  project: ProjectJson | null;
  /** Problems reading the project's files, in plain words. */
  problems: string[];
  nowLine: string | null;
  nextTask: { id: string; title: string } | null;
  /** The first line under Blocked in STATUS.md, or null. */
  blocked: string | null;
  tasks: { open: number; done: number; review: number; now: number };
  lastLogDate: string | null;
  /** The newest few log entries. */
  recentLog: { date: string; title: string }[];
  openArt: number;
  runningSession: boolean;
  /** Read from the repo separately (it is slower); filled in by the window. */
  insight?: ProjectInsight;
}

export interface RegisterResult {
  ok: boolean;
  /** Why it failed, when it did. */
  error?: string;
  /** Files the registration created (relative to the project root). Existing files are never touched. */
  created: string[];
  summary?: ProjectSummary;
}

/** The text of a project's editable files, or null for a file that is missing. */
export interface ProjectFiles {
  status: string | null;
  backlog: string | null;
  log: string | null;
  brief: string | null;
}

/**
 * One change to a project's files. The main process applies it to the file as it is on disk at that moment,
 * so an edit made in a text editor meanwhile is never lost.
 */
export type ProjectEdit =
  | { kind: 'setDone'; id: string; done: boolean }
  | { kind: 'addTask'; group: string; title: string; notes?: string }
  | { kind: 'editTask'; id: string; title: string; tags: string[]; notes: string }
  | { kind: 'moveTask'; id: string; group: string; beforeId?: string }
  | { kind: 'setStatusSection'; name: string; body: string }
  | { kind: 'addLogEntry'; title: string; bullets: string[] }
  /** Replaces CLAUDE.md whole. `base` is the text the edit started from; it is refused if the file changed since. */
  | { kind: 'writeBrief'; base: string | null; text: string }
  /** Sets fields in .studio/project.json, changing only their lines. `icon` is a path in the repo. */
  | { kind: 'setDetails'; fields: { name?: string; type?: ProjectType; color?: string; icon?: string } };

export interface EditResult {
  ok: boolean;
  error?: string;
  files: ProjectFiles;
}

/** Whether the app can reach GitHub, and how it got its token. */
export interface GitHubStatus {
  connected: boolean;
  login?: string;
  /** Where the token came from: pasted into the app, or the GitHub CLI (`gh auth token`). */
  via?: 'app' | 'gh-cli';
  error?: string;
  /** Something worth knowing even though it worked. */
  note?: string;
}

export interface GitHubRepoChoice {
  fullName: string;
  owner: string;
  repo: string;
  defaultBranch: string;
  private: boolean;
  pushedAt: string;
  description: string;
  /** Already registered as a project. */
  added: boolean;
}
