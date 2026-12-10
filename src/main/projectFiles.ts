// Reading a project's Studio files and applying edits to them. Plain Node, so Vitest can cover it.
// Each edit reads the file fresh, changes only the lines it touches, and writes atomically.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { addTask, BacklogError, editTask, moveTask, setDone } from '../shared/backlog';
import { eolOf } from '../shared/lines';
import { addEntry } from '../shared/log';
import { setSection } from '../shared/status';
import type { EditResult, ProjectEdit, ProjectFiles } from '../shared/types';
import { writeAtomic } from './fsAtomic';

export const FILE_PATHS = {
  status: '.studio/STATUS.md',
  backlog: '.studio/BACKLOG.md',
  log: '.studio/LOG.md',
  brief: 'CLAUDE.md',
} as const satisfies Record<keyof ProjectFiles, string>;

function abs(root: string, rel: string): string {
  return path.join(root, ...rel.split('/'));
}

async function readText(p: string): Promise<string | null> {
  try {
    return await fs.readFile(p, 'utf8');
  } catch {
    return null;
  }
}

export async function readProjectFiles(root: string): Promise<ProjectFiles> {
  const [status, backlog, log, brief] = await Promise.all(
    (['status', 'backlog', 'log', 'brief'] as const).map((k) => readText(abs(root, FILE_PATHS[k]))),
  );
  return { status, backlog, log, brief };
}

/** Edits are applied one at a time per file, so two quick clicks never race each other. */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(job, job);
  queues.set(
    key,
    next.catch(() => undefined),
  );
  return next;
}

function fileFor(edit: ProjectEdit): keyof ProjectFiles {
  switch (edit.kind) {
    case 'setStatusSection':
      return 'status';
    case 'addLogEntry':
      return 'log';
    case 'writeBrief':
      return 'brief';
    default:
      return 'backlog';
  }
}

class EditRefused extends Error {}

function change(text: string | null, edit: ProjectEdit, date: string): string {
  if (edit.kind === 'writeBrief') {
    if (text !== edit.base) throw new EditRefused('CLAUDE.md changed on disk while you were editing it. Your text is kept: copy it, then reload.');
    // The textarea gives "\n"; write the file's own line ending back.
    const eol = text === null ? '\n' : eolOf(text);
    const normal = edit.text.replace(/\r\n/g, '\n');
    return eol === '\r\n' ? normal.replace(/\n/g, '\r\n') : normal;
  }
  if (text === null) throw new EditRefused(`${FILE_PATHS[fileFor(edit)]} is missing. Re-add the project to recreate it.`);
  switch (edit.kind) {
    case 'setDone':
      return setDone(text, edit.id, edit.done);
    case 'addTask':
      return addTask(text, edit.group, edit.title, edit.notes).text;
    case 'editTask':
      return editTask(text, edit.id, { title: edit.title, tags: edit.tags, notes: edit.notes });
    case 'moveTask':
      return moveTask(text, edit.id, edit.group, edit.beforeId);
    case 'setStatusSection':
      return setSection(text, edit.name, edit.body, date);
    case 'addLogEntry':
      return addEntry(text, { date, title: edit.title, bullets: edit.bullets, source: 'manual' });
  }
}

/** Applies one edit. `date` is today's date (YYYY-MM-DD), used by the status and log files. */
export async function applyEdit(root: string, edit: ProjectEdit, date: string): Promise<EditResult> {
  const key = fileFor(edit);
  const target = abs(root, FILE_PATHS[key]);
  try {
    await serial(target, async () => {
      const before = await readText(target);
      const after = change(before, edit, date);
      if (after !== before) await writeAtomic(target, after);
    });
    return { ok: true, files: await readProjectFiles(root) };
  } catch (e) {
    const known = e instanceof EditRefused || e instanceof BacklogError || (e instanceof Error && /needs a title/.test(e.message));
    return { ok: false, error: known ? (e as Error).message : `Couldn't save ${FILE_PATHS[key]}: ${(e as Error).message}`, files: await readProjectFiles(root) };
  }
}
