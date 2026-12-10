// BACKLOG.md: reading the tasks and changing them one line at a time.
// Every edit returns the new file text. Lines the edit does not touch come back byte for byte,
// and lines the app adds use the file's own line ending.

import { bare, eolOf, h2, splitLines } from './lines';
import { parseTaskLine } from './summary';

export const GROUPS = ['Now', 'Next', 'Later'] as const;
export type Group = (typeof GROUPS)[number];

export interface Task {
  id: string;
  title: string;
  tags: string[];
  done: boolean;
  /** The indented lines under the task, with the common indent removed. */
  notes: string;
  /** The `## ` heading the task sits under, as written in the file ('' above the first heading). */
  group: string;
}

export interface Backlog {
  /** Groups in file order, with Now, Next and Later always present even if the file lacks them. */
  groups: { name: string; tasks: Task[] }[];
}

/** A line under a task belongs to it while it is indented and not blank. */
function isNoteLine(line: string): boolean {
  const b = bare(line);
  return /^[ \t]/.test(b) && b.trim() !== '';
}

interface Located {
  task: Task;
  /** Index of the task line. */
  start: number;
  /** One past the last note line. */
  end: number;
}

function locate(lines: string[]): Located[] {
  const out: Located[] = [];
  let group = '';
  for (let i = 0; i < lines.length; i++) {
    const h = h2(lines[i]);
    if (h !== null) {
      group = h;
      continue;
    }
    const t = parseTaskLine(lines[i]);
    if (!t) continue;
    let end = i + 1;
    while (end < lines.length && isNoteLine(lines[end])) end++;
    out.push({ task: { ...t, notes: dedent(lines.slice(i + 1, end).map(bare)), group }, start: i, end });
    i = end - 1;
  }
  return out;
}

function dedent(lines: string[]): string {
  const indents = lines.map((l) => /^[ \t]*/.exec(l)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join('\n');
}

export function parseBacklog(text: string): Backlog {
  const lines = splitLines(text);
  const names: string[] = [];
  for (const l of lines) {
    const h = h2(l);
    if (h !== null && !names.some((n) => same(n, h))) names.push(h);
  }
  for (const g of GROUPS) if (!names.some((n) => same(n, g))) names.push(g);
  const groups = names.map((name) => ({ name, tasks: [] as Task[] }));
  for (const { task } of locate(lines)) {
    const g = groups.find((x) => same(x.name, task.group));
    if (g) g.tasks.push(task);
    else {
      // Tasks above the first heading are shown under Now, but left where they are in the file.
      groups.find((x) => same(x.name, 'Now'))!.tasks.push(task);
    }
  }
  return { groups };
}

function same(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The next free task id: one more than the highest T-number anywhere in the file. */
export function nextId(text: string): string {
  let max = 0;
  for (const m of text.matchAll(/\bT-(\d+)\b/g)) max = Math.max(max, Number(m[1]));
  const width = Math.max(3, String(max + 1).length);
  return `T-${String(max + 1).padStart(width, '0')}`;
}

export class BacklogError extends Error {}

function find(lines: string[], id: string): Located {
  const hit = locate(lines).find((l) => l.task.id === id);
  if (!hit) throw new BacklogError(`${id} is no longer in BACKLOG.md.`);
  return hit;
}

/** Ticks or unticks a task. Only the character inside the brackets changes. */
export function setDone(text: string, id: string, done: boolean): string {
  const lines = splitLines(text);
  const { start } = find(lines, id);
  lines[start] = lines[start].replace(/^- \[[ xX]\]/, done ? '- [x]' : '- [ ]');
  return lines.join('');
}

function taskLine(done: boolean, id: string, title: string, tags: string[], eol: string): string {
  const tagText = tags.map((t) => ` #${t}`).join('');
  return `- [${done ? 'x' : ' '}] ${id} ${title.trim()}${tagText}${eol}`;
}

function noteLines(notes: string, eol: string): string[] {
  const trimmed = notes.replace(/\s+$/, '');
  if (!trimmed) return [];
  // A blank line would end the notes, so blank lines are dropped.
  return trimmed.split(/\r?\n/).filter((l) => l.trim()).map((l) => `  ${l}${eol}`);
}

function lineEnding(line: string, fallback: string): string {
  return /\r\n$/.test(line) ? '\r\n' : /\n$/.test(line) ? '\n' : fallback;
}

/** Splits "Title #tag #other" into its title and tags. */
export function splitTitle(input: string): { title: string; tags: string[] } {
  const tags = [...input.matchAll(/(?:^|\s)#([\w-]+)/g)].map((t) => t[1]);
  return { title: input.replace(/(?:^|\s)#[\w-]+/g, '').replace(/\s+/g, ' ').trim(), tags };
}

/**
 * Rewrites a task's title and tags, and its notes when given. The tick and id stay as they are.
 * The notes are only rewritten if they changed, so their indentation is kept otherwise.
 */
export function editTask(text: string, id: string, change: { title: string; tags: string[]; notes?: string }): string {
  if (!change.title.trim()) throw new BacklogError('A task needs a title.');
  const lines = splitLines(text);
  const eol = eolOf(text);
  const hit = find(lines, id);
  const own = lineEnding(lines[hit.start], eol);
  const newLine = taskLine(hit.task.done, id, change.title, change.tags, own);
  const replacement = [newLine];
  if (change.notes === undefined || change.notes.replace(/\s+$/, '') === hit.task.notes.replace(/\s+$/, '')) {
    replacement.push(...lines.slice(hit.start + 1, hit.end));
  } else {
    replacement.push(...noteLines(change.notes, eol));
  }
  lines.splice(hit.start, hit.end - hit.start, ...replacement);
  return fixLastLine(lines, text).join('');
}

/** Keeps the file's last line without an ending if it had none, and gives an ending to any line that now precedes another. */
function fixLastLine(lines: string[], original: string): string[] {
  const eol = eolOf(original);
  for (let i = 0; i < lines.length - 1; i++) if (!/\n$/.test(lines[i])) lines[i] += eol;
  return lines;
}

/** Where new lines go in a group: after its last task (and that task's notes), else after the heading and any intro. */
function insertionPoint(lines: string[], group: string): number | null {
  let headingAt = -1;
  for (let i = 0; i < lines.length; i++) {
    const h = h2(lines[i]);
    if (h !== null && same(h, group)) {
      headingAt = i;
      break;
    }
  }
  if (headingAt < 0) return null;
  let sectionEnd = lines.length;
  for (let i = headingAt + 1; i < lines.length; i++) {
    if (h2(lines[i]) !== null) {
      sectionEnd = i;
      break;
    }
  }
  const inside = locate(lines).filter((l) => l.start > headingAt && l.start < sectionEnd);
  if (inside.length) return inside[inside.length - 1].end;
  // No tasks yet: after the heading and one blank line, if there is one.
  let at = headingAt + 1;
  if (at < sectionEnd && bare(lines[at]).trim() === '') at++;
  return at;
}

/** Adds the heading for a group that the file doesn't have yet, at the end. Returns the lines. */
function ensureGroup(lines: string[], group: string, eol: string): string[] {
  if (lines.some((l) => h2(l) !== null && same(h2(l)!, group))) return lines;
  if (lines.length && !/\n$/.test(lines[lines.length - 1])) lines[lines.length - 1] += eol;
  if (lines.length && bare(lines[lines.length - 1]).trim() !== '') lines.push(eol);
  lines.push(`## ${group}${eol}`, eol);
  return lines;
}

/** Spaces a heading that would otherwise sit right under a task: keeps a blank line before the next `## `. */
function spaceBefore(lines: string[], at: number, eol: string): void {
  if (at < lines.length && h2(lines[at]) !== null) lines.splice(at, 0, eol);
}

/** Adds an open task at the end of a group with the next free id. Returns the new text and the id. */
export function addTask(text: string, group: string, input: string, notes = ''): { text: string; id: string } {
  const { title, tags } = splitTitle(input);
  if (!title) throw new BacklogError('A task needs a title.');
  const eol = eolOf(text);
  const id = nextId(text);
  const lines = ensureGroup(splitLines(text), group, eol);
  const at = insertionPoint(lines, group)!;
  if (at > 0 && !/\n$/.test(lines[at - 1])) lines[at - 1] += eol;
  spaceBefore(lines, at, eol);
  // The first task under a heading gets a blank line between them, as the template has.
  const block = [taskLine(false, id, title, tags, eol), ...noteLines(notes, eol)];
  if (at > 0 && h2(lines[at - 1]) !== null) block.unshift(eol);
  lines.splice(at, 0, ...block);
  return { text: lines.join(''), id };
}

/**
 * Moves a task and its notes to another group, before `beforeId` or at the group's end.
 * Only the task's own lines move; nothing else in the file changes.
 */
export function moveTask(text: string, id: string, group: string, beforeId?: string): string {
  if (beforeId === id) return text;
  const eol = eolOf(text);
  let lines = splitLines(text);
  const hit = find(lines, id);
  const block = lines.slice(hit.start, hit.end);
  for (let i = 0; i < block.length; i++) if (!/\n$/.test(block[i])) block[i] += eol;
  lines.splice(hit.start, hit.end - hit.start);
  lines = ensureGroup(lines, group, eol);
  let at: number;
  const target = beforeId ? locate(lines).find((l) => l.task.id === beforeId) : undefined;
  if (target) at = target.start;
  else at = insertionPoint(lines, group)!;
  if (at > 0 && !/\n$/.test(lines[at - 1])) lines[at - 1] += eol;
  spaceBefore(lines, at, eol);
  lines.splice(at, 0, ...block);
  return lines.join('');
}
