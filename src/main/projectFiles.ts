// Reading a project's Studio files and applying edits to them. Plain Node, so Vitest can cover it.
// Each edit reads the file fresh, changes only the lines it touches, and writes it back: atomically for a folder,
// as one small commit for a GitHub repo.

import { addTask, BacklogError, editTask, moveTask, setDone } from '../shared/backlog';
import { setJsonString } from '../shared/detect';
import { eolOf } from '../shared/lines';
import { addEntry } from '../shared/log';
import { setSection } from '../shared/status';
import type { EditResult, ProjectEdit, ProjectFiles } from '../shared/types';
import { ConflictError, GitHubError } from './github';
import { LocalSource, type ProjectSource } from './source';

export const FILE_PATHS = {
  status: '.studio/STATUS.md',
  backlog: '.studio/BACKLOG.md',
  log: '.studio/LOG.md',
  brief: 'CLAUDE.md',
} as const satisfies Record<keyof ProjectFiles, string>;

const KEYS = ['status', 'backlog', 'log', 'brief'] as const;

export async function readFilesFrom(src: ProjectSource): Promise<ProjectFiles> {
  const [status, backlog, log, brief] = await Promise.all(KEYS.map((k) => src.read(FILE_PATHS[k])));
  return { status, backlog, log, brief };
}

/** A project folder's files. */
export function readProjectFiles(root: string): Promise<ProjectFiles> {
  return readFilesFrom(new LocalSource(root));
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

/** The file an edit changes, relative to the project root. */
function pathFor(edit: ProjectEdit): string {
  return edit.kind === 'setDetails' ? '.studio/project.json' : FILE_PATHS[fileFor(edit)];
}

function fileFor(edit: Exclude<ProjectEdit, { kind: 'setDetails' }>): keyof ProjectFiles {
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

/** The commit message for an edit made on GitHub. */
export function commitMessage(edit: ProjectEdit, addedId?: string): string {
  switch (edit.kind) {
    case 'setDone':
      return `Studio: ${edit.done ? 'tick' : 'untick'} ${edit.id}`;
    case 'addTask':
      return `Studio: add ${addedId ?? 'a task'} to ${edit.group}`;
    case 'editTask':
      return `Studio: edit ${edit.id}`;
    case 'moveTask':
      return `Studio: move ${edit.id} to ${edit.group}`;
    case 'setStatusSection':
      return `Studio: update status (${edit.name})`;
    case 'addLogEntry':
      return `Studio: log "${edit.title.trim()}"`;
    case 'writeBrief':
      return 'Studio: edit CLAUDE.md';
    case 'setDetails':
      return edit.fields.name ? `Studio: name the project "${edit.fields.name}"` : 'Studio: project details';
  }
}

class EditRefused extends Error {}

function change(text: string | null, edit: ProjectEdit, date: string): { text: string; id?: string } {
  if (edit.kind === 'writeBrief') {
    if (text !== edit.base) throw new EditRefused('CLAUDE.md changed while you were editing it. Your text is kept: copy it, then reload.');
    // The textarea gives "\n"; write the file's own line ending back.
    const eol = text === null ? '\n' : eolOf(text);
    const normal = edit.text.replace(/\r\n/g, '\n');
    return { text: eol === '\r\n' ? normal.replace(/\n/g, '\r\n') : normal };
  }
  if (text === null) throw new EditRefused(`${pathFor(edit)} is missing. Re-add the project to recreate it.`);
  switch (edit.kind) {
    case 'setDone':
      return { text: setDone(text, edit.id, edit.done) };
    case 'addTask':
      return addTask(text, edit.group, edit.title, edit.notes);
    case 'editTask':
      return { text: editTask(text, edit.id, { title: edit.title, tags: edit.tags, notes: edit.notes }) };
    case 'moveTask':
      return { text: moveTask(text, edit.id, edit.group, edit.beforeId) };
    case 'setStatusSection':
      return { text: setSection(text, edit.name, edit.body, date) };
    case 'addLogEntry':
      return { text: addEntry(text, { date, title: edit.title, bullets: edit.bullets, source: 'manual' }) };
    case 'setDetails': {
      const broken = new EditRefused('.studio/project.json is not valid JSON, so it was left alone. Fix it by hand first.');
      try {
        JSON.parse(text);
      } catch {
        throw broken;
      }
      let out = text;
      for (const [k, v] of Object.entries(edit.fields)) {
        if (typeof v !== 'string') continue;
        const value = v.trim();
        if (k === 'name' && !value) throw new EditRefused('The project needs a name.');
        if (k === 'type' && value !== 'game' && value !== 'app') throw new EditRefused('Type is game or app.');
        if (k === 'color' && !/^#[0-9a-f]{6}$/i.test(value)) throw new EditRefused('Colour must look like #d9b44a.');
        out = setJsonString(out, k, value);
      }
      try {
        JSON.parse(out);
      } catch {
        throw broken;
      }
      return { text: out };
    }
  }
}

/** Applies one edit to wherever the project lives. `date` is today's date (YYYY-MM-DD). */
export async function applyEditTo(src: ProjectSource, edit: ProjectEdit, date: string): Promise<EditResult & { changed: boolean }> {
  const rel = pathFor(edit);
  let changed = false;
  try {
    await serial(`${src.key}\n${rel}`, async () => {
      // On GitHub someone else may commit between the read and the write: then read again and redo the edit once.
      for (let attempt = 0; ; attempt++) {
        const before = await src.read(rel, { fresh: true });
        const after = change(before, edit, date);
        if (after.text === before) return;
        try {
          await src.write(rel, after.text, commitMessage(edit, after.id));
          changed = true;
          return;
        } catch (e) {
          if (e instanceof ConflictError && attempt === 0 && edit.kind !== 'writeBrief') continue;
          if (e instanceof ConflictError) throw new EditRefused(`${rel} changed on GitHub at the same moment. Nothing was saved; try again.`);
          throw e;
        }
      }
    });
    return { ok: true, changed, files: await readFilesFrom(src) };
  } catch (e) {
    const known =
      e instanceof EditRefused || e instanceof BacklogError || e instanceof GitHubError || (e instanceof Error && /needs a title/.test(e.message));
    const error = known ? (e as Error).message : `Couldn't save ${rel}: ${(e as Error).message}`;
    return { ok: false, changed, error, files: await readFilesFrom(src).catch(() => ({ status: null, backlog: null, log: null, brief: null })) };
  }
}

/** Applies one edit to a project folder. */
export async function applyEdit(root: string, edit: ProjectEdit, date: string): Promise<EditResult> {
  const { changed: _changed, ...r } = await applyEditTo(new LocalSource(root), edit, date);
  return r;
}
