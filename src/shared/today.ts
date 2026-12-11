// Today: a short list of tasks picked from any backlog for the day. The list lives in app settings and holds only
// project + task ID; titles and ticks are always read from the project's BACKLOG.md, so the backlog stays the truth.

import { parseBacklog, type Task } from './backlog';
import type { TodayItem } from './types';

/** One Today item with its task as BACKLOG.md has it now. `task` is null when the ID is no longer in the backlog. */
export interface TodayEntry extends TodayItem {
  task: Task | null;
  /** Set when the backlog could not be read at all (folder missing, repo unreachable). */
  problem?: string;
}

type Same = (a: string, b: string) => boolean;
const exact: Same = (a, b) => a === b;

const isItem = (projectPath: string, taskId: string, same: Same) => (t: TodayItem) => same(t.projectPath, projectPath) && t.taskId === taskId;

/** Adds a task to the end of the list. Adding one that is already there changes nothing. */
export function addToday(items: TodayItem[], projectPath: string, taskId: string, now: string, same: Same = exact): TodayItem[] {
  if (items.some(isItem(projectPath, taskId, same))) return items;
  return [...items, { projectPath, taskId, addedAt: now }];
}

export function removeToday(items: TodayItem[], projectPath: string, taskId: string, same: Same = exact): TodayItem[] {
  return items.filter((t) => !isItem(projectPath, taskId, same)(t));
}

/** Moves an item up (delta -1) or down (delta 1). Out of range does nothing. */
export function moveToday(items: TodayItem[], projectPath: string, taskId: string, delta: number, same: Same = exact): TodayItem[] {
  const from = items.findIndex(isItem(projectPath, taskId, same));
  const to = from + delta;
  if (from < 0 || to < 0 || to >= items.length) return items;
  const out = [...items];
  const [it] = out.splice(from, 1);
  out.splice(to, 0, it);
  return out;
}

/**
 * Looks each item up in its project's backlog text. `backlogs` maps a project path to its BACKLOG.md text, or to an
 * Error when it could not be read. A project missing from the map is treated as unreadable.
 */
export function resolveToday(items: TodayItem[], backlogs: Map<string, string | null | Error>): TodayEntry[] {
  const parsed = new Map<string, Map<string, Task> | string>();
  for (const [p, text] of backlogs) {
    if (text instanceof Error) parsed.set(p, text.message);
    else if (text === null) parsed.set(p, 'BACKLOG.md is missing.');
    else parsed.set(p, new Map(parseBacklog(text).groups.flatMap((g) => g.tasks.map((t) => [t.id, t] as const))));
  }
  return items.map((it) => {
    const b = parsed.get(it.projectPath);
    if (b === undefined) return { ...it, task: null, problem: 'The project could not be read.' };
    if (typeof b === 'string') return { ...it, task: null, problem: b };
    return { ...it, task: b.get(it.taskId) ?? null };
  });
}

/** The items to keep after "Clear ticked": everything except tasks ticked off in their backlog. */
export function withoutDone(entries: TodayEntry[]): TodayItem[] {
  return entries.filter((e) => !e.task?.done).map(({ projectPath, taskId, addedAt }) => ({ projectPath, taskId, addedAt }));
}
