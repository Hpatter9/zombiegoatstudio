// Registering a project folder and reading what its home card shows.
// Plain Node: no Electron here, so it can be tested with Vitest.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { blockedLine, lastLogDate, nextTask, openArtCount, readProjectJson, recentLog, slugify, statusNowLine, taskCounts } from '../shared/summary';
import type { ProjectJson, ProjectSummary } from '../shared/types';
import { createExclusive, exists } from './fsAtomic';

/** Colours handed to new projects in turn. */
export const PROJECT_COLORS = ['#e8794a', '#5fb3a1', '#8f7cf0', '#d9b44a', '#e06a8a', '#5a9fe0', '#9cc35a'];

export const STUDIO_FILES = [
  'CLAUDE.md',
  '.studio/project.json',
  '.studio/STATUS.md',
  '.studio/BACKLOG.md',
  '.studio/LOG.md',
  '.studio/art/STYLE.md',
  '.studio/art/requests.json',
  '.studio/art/refs/.gitkeep',
] as const;

export interface ScaffoldOptions {
  /** Starter text by path relative to the project root. `{{name}}` and `{{date}}` are filled in. */
  templates: Record<string, string>;
  /** Today's date, YYYY-MM-DD. */
  date: string;
  color: string;
  /** Project ids already registered, so a new one doesn't clash. */
  takenIds: string[];
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (m, k: string) => vars[k] ?? m);
}

/** A project's display name from its folder: "legends-of-the-fall" → "Legends of the fall". */
export function nameFromFolder(root: string): string {
  const base = path.basename(path.resolve(root)).replace(/[-_]+/g, ' ').trim();
  return base ? base[0].toUpperCase() + base.slice(1) : 'Project';
}

function uniqueId(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * Creates any Studio files the folder is missing. Files that already exist are never opened for writing.
 * Returns the paths it created, relative to the root.
 */
export async function scaffoldProject(root: string, opts: ScaffoldOptions): Promise<string[]> {
  const created: string[] = [];
  const projectPath = path.join(root, '.studio', 'project.json');
  let name = nameFromFolder(root);
  if (await exists(projectPath)) {
    try {
      name = readProjectJson(JSON.parse(await fs.readFile(projectPath, 'utf8')), name).name;
    } catch {
      // A broken project.json is left as it is; the card reports it.
    }
  } else {
    const project: ProjectJson = {
      id: uniqueId(slugify(name), opts.takenIds),
      name,
      type: 'game',
      color: opts.color,
      assetsDir: '',
      sharedAssetRepos: [],
      links: [],
    };
    if (await createExclusive(projectPath, JSON.stringify(project, null, 2) + '\n')) created.push('.studio/project.json');
  }
  const vars = { name, date: opts.date };
  for (const rel of STUDIO_FILES) {
    if (rel === '.studio/project.json') continue;
    const text = rel.endsWith('.gitkeep') ? '' : opts.templates[rel];
    if (text === undefined) continue;
    const target = path.join(root, ...rel.split('/'));
    if (await exists(target)) continue;
    if (rel.endsWith('.gitkeep')) {
      // refs/ only needs the .gitkeep if the folder has nothing else in it.
      const dir = path.dirname(target);
      if ((await exists(dir)) && (await fs.readdir(dir)).length > 0) continue;
    }
    if (await createExclusive(target, fill(text, vars))) created.push(rel);
  }
  return created;
}

async function readText(p: string): Promise<string | null> {
  try {
    return await fs.readFile(p, 'utf8');
  } catch {
    return null;
  }
}

/** Everything a home card shows, read fresh from the project's files. */
export async function readSummary(root: string): Promise<ProjectSummary> {
  const summary: ProjectSummary = {
    path: root,
    found: false,
    project: null,
    problems: [],
    nowLine: null,
    nextTask: null,
    blocked: null,
    tasks: { open: 0, done: 0, review: 0, now: 0 },
    lastLogDate: null,
    recentLog: [],
    openArt: 0,
    runningSession: false,
  };
  try {
    summary.found = (await fs.stat(root)).isDirectory();
  } catch {
    summary.found = false;
  }
  if (!summary.found) {
    summary.problems.push('The folder is missing.');
    return summary;
  }
  const studio = path.join(root, '.studio');
  const projectText = await readText(path.join(studio, 'project.json'));
  let raw: unknown = {};
  if (projectText === null) summary.problems.push('.studio/project.json is missing.');
  else {
    try {
      raw = JSON.parse(projectText);
    } catch {
      summary.problems.push('.studio/project.json is not valid JSON.');
    }
  }
  summary.project = readProjectJson(raw, nameFromFolder(root));

  const status = await readText(path.join(studio, 'STATUS.md'));
  if (status !== null) {
    summary.nowLine = statusNowLine(status);
    summary.blocked = blockedLine(status);
  }
  const backlog = await readText(path.join(studio, 'BACKLOG.md'));
  if (backlog !== null) {
    summary.nextTask = nextTask(backlog);
    summary.tasks = taskCounts(backlog);
  }
  const log = await readText(path.join(studio, 'LOG.md'));
  if (log !== null) {
    summary.lastLogDate = lastLogDate(log);
    summary.recentLog = recentLog(log);
  }
  const requests = await readText(path.join(studio, 'art', 'requests.json'));
  if (requests !== null) {
    try {
      summary.openArt = openArtCount(JSON.parse(requests));
    } catch {
      summary.problems.push('.studio/art/requests.json is not valid JSON.');
    }
  }
  return summary;
}
