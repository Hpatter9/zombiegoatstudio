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

/** A project folder Hunter has registered. Stored in app settings, not in the repo. */
export interface RegisteredProject {
  path: string;
  addedAt: string;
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
}

/** What a home card shows for one project. */
export interface ProjectSummary {
  path: string;
  /** False when the folder has gone missing since it was registered. */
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
