// The bridge between the renderer and the main process. The renderer has no file or process
// access of its own; everything goes through these calls.

import type { ProjectClaude } from './claude';
import type { TodayEntry } from './today';
import type { ClaudeSetup, CloudSessionRecord, ProjectArtImages, ProjectArtRequests, ProjectInsight } from './types';
import type { AssetLibrary, EditResult, GitHubRepoChoice, GitHubStatus, ProjectEdit, ProjectFiles, ProjectSummary, RegisterResult } from './types';

export interface StudioApi {
  /** Every registered project's card, in the order they were added. */
  listProjects(): Promise<ProjectSummary[]>;
  /** Asks for a folder and registers it. Resolves with `ok: false, error: 'cancelled'` if the picker is closed. */
  addProject(): Promise<RegisterResult>;
  /** Forgets a project. Its files are left exactly as they are. */
  removeProject(projectPath: string): Promise<void>;
  listLibraries(): Promise<AssetLibrary[]>;
  addLibrary(): Promise<{ ok: boolean; error?: string; library?: AssetLibrary }>;
  removeLibrary(libraryPath: string): Promise<void>;
  /** Opens the folder in Explorer. */
  openFolder(folderPath: string): Promise<void>;
  /** STATUS.md, BACKLOG.md, LOG.md and CLAUDE.md of a registered project. */
  readProjectFiles(projectPath: string): Promise<ProjectFiles>;
  /** Applies one edit to a registered project's files, and gives back the files as they now are. */
  editProject(projectPath: string, edit: ProjectEdit): Promise<EditResult>;
  /** Whether GitHub is connected, and as whom. */
  githubStatus(): Promise<GitHubStatus>;
  /** Checks a personal access token with GitHub and saves it, encrypted. */
  githubConnect(token: string): Promise<GitHubStatus>;
  /** Forgets the saved token. */
  githubDisconnect(): Promise<void>;
  githubListRepos(): Promise<GitHubRepoChoice[]>;
  /** Registers a GitHub repo (owner/name or a github.com link) as a project, on its default branch unless one is given. */
  addGithubProject(repo: string, branch?: string): Promise<RegisterResult>;
  /** What Claude is doing in each project, in the cloud, keyed by project path. */
  claudeActivity(): Promise<Record<string, ProjectClaude>>;
  /** Whether Claude Code is installed and signed in with Hunter's Claude account, so sessions use his subscription. */
  claudeSetup(): Promise<ClaudeSetup>;
  /** Asks where claude.exe is (or, with clear, goes back to looking for it). Null if the dialog was cancelled. */
  claudeChoosePath(clear?: boolean): Promise<ClaudeSetup | null>;
  /** Cloud sessions the app started, newest first. */
  cloudSessions(): Promise<CloudSessionRecord[]>;
  /** Starts a Claude Code cloud session on a project's repo with a prompt. Takes up to a minute or two. */
  cloudStart(projectPath: string, prompt: string, from?: { taskId?: string; requestId?: string }): Promise<CloudSessionRecord>;
  /** Sends a follow-up message to a session the app started. Gives back the session list. */
  cloudSend(sessionId: string, message: string): Promise<CloudSessionRecord[]>;
  /** Takes a session off the app's list (the session itself is not touched). */
  cloudForget(sessionId: string): Promise<CloudSessionRecord[]>;
  /** Every project's art requests, from the request lists in its repo, keyed by project path. */
  artRequests(): Promise<Record<string, ProjectArtRequests>>;
  /**
   * The images a project's game ships, by path in the repo. Show one with artUrl(projectPath, image) as an <img> src.
   */
  artImages(projectPath: string): Promise<ProjectArtImages | null>;
  /** What each project's repo says about it (real name, icon, tech, commits, pull requests), keyed by project path. */
  insights(): Promise<Record<string, ProjectInsight>>;
  /** Forgets what was read from one project's repo, so the next insights() reads it again. */
  refreshInsight(projectPath: string): Promise<void>;
  /** The Today list, each task read from its project's backlog. */
  today(): Promise<TodayEntry[]>;
  /** Adds a backlog task to Today (once). Each Today call gives back the list as it now is. */
  todayAdd(projectPath: string, taskId: string): Promise<TodayEntry[]>;
  todayRemove(projectPath: string, taskId: string): Promise<TodayEntry[]>;
  /** Moves an item up (-1) or down (1). */
  todayMove(projectPath: string, taskId: string, delta: number): Promise<TodayEntry[]>;
  /** Empties Today, or takes off only the tasks ticked in their backlog. */
  todayClear(which: 'done' | 'all'): Promise<TodayEntry[]>;
  /** Called when the Today list changes. Returns a function that stops listening. */
  onTodayChanged(listener: () => void): () => void;
  /** Called with a project's path whenever its Studio files change on disk. Returns a function that stops listening. */
  onProjectChanged(listener: (projectPath: string) => void): () => void;
}

/** Events the main process sends to the renderer. */
export const EVENTS = {
  projectChanged: 'projects:changed',
  todayChanged: 'today:changed',
} as const;

export const CHANNELS = {
  listProjects: 'projects:list',
  addProject: 'projects:add',
  removeProject: 'projects:remove',
  listLibraries: 'libraries:list',
  addLibrary: 'libraries:add',
  removeLibrary: 'libraries:remove',
  openFolder: 'shell:openFolder',
  readProjectFiles: 'project:readFiles',
  editProject: 'project:edit',
  githubStatus: 'github:status',
  githubConnect: 'github:connect',
  githubDisconnect: 'github:disconnect',
  githubListRepos: 'github:listRepos',
  addGithubProject: 'github:addProject',
  claudeActivity: 'claude:activity',
  insights: 'projects:insights',
  artRequests: 'art:requests',
  claudeSetup: 'claude:setup',
  claudeChoosePath: 'claude:choosePath',
  cloudSessions: 'cloud:sessions',
  cloudStart: 'cloud:start',
  cloudSend: 'cloud:send',
  cloudForget: 'cloud:forget',
  artImages: 'art:images',
  refreshInsight: 'projects:refreshInsight',
  today: 'today:list',
  todayAdd: 'today:add',
  todayRemove: 'today:remove',
  todayMove: 'today:move',
  todayClear: 'today:clear',
} as const satisfies Record<Exclude<keyof StudioApi, 'onProjectChanged' | 'onTodayChanged'>, string>;

/** The address an <img> loads one of a project's images from (served by the main process). */
export function artUrl(projectPath: string, image: string): string {
  return `studio-art://image/?p=${encodeURIComponent(projectPath)}&f=${encodeURIComponent(image)}`;
}
