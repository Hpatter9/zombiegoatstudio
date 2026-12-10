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

export type ArtStatus = 'needed' | 'generated' | 'approved' | 'in-game';

export interface ArtRequest {
  id: string;
  title: string;
  kind: string;
  size: string;
  notes: string;
  status: ArtStatus;
  taskId?: string;
  target: string;
  files: string[];
  createdAt: string;
  updatedAt: string;
  [extra: string]: unknown;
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
  | { kind: 'writeBrief'; base: string | null; text: string };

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
