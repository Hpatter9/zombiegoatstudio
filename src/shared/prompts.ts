// The prompts the app writes when Hunter starts a Claude session from a task or an art request. He sees and can edit
// each one before it is sent.

import type { ArtRequest } from './art';
import type { Task } from './backlog';

/** What every session started from the app is reminded of: the Studio files it should keep up to date. */
const STUDIO_HABITS = [
  'Read .studio/STATUS.md first.',
  'When you finish, update .studio/STATUS.md and add an entry at the top of .studio/LOG.md.',
  "Don't tick tasks off in .studio/BACKLOG.md: add #review to the task's line instead, and say in the log entry that it is ready for review.",
].join(' ');

export function taskPrompt(task: Pick<Task, 'id' | 'title' | 'notes'>): string {
  const notes = task.notes.trim();
  return [`Work on backlog task ${task.id}: ${task.title}`, notes ? `\nNotes from the backlog:\n${notes}` : '', `\n${STUDIO_HABITS}`].join('\n').trim();
}

export function artPrompt(r: Pick<ArtRequest, 'id' | 'title' | 'status' | 'source' | 'files' | 'targets'>): string {
  const where = `It is in ${r.source}.`;
  const ask =
    r.status === 'drawn'
      ? `The picture for this request has been drawn. I'll attach the file${r.files.length > 1 ? 's' : ''} (${r.files.join(', ') || 'as the request names'}) in this session. Cut ${r.files.length > 1 ? 'them' : 'it'} into the game at the target, then set the request's status to done with the pull request number.`
      : r.status === 'done'
        ? 'It is marked done. Check that its art is in the game at the target and looks right in place, and tell me anything that is off.'
        : 'Look over this request before it goes to the artist: check its spec, references and target against the game, and tighten the prompt if it is vague. Keep the request list\'s format.';
  return `Art request ${r.id}: ${r.title}. ${where}\n\n${ask}\n\n${STUDIO_HABITS}`;
}

/** A short title for a session the app started, for the app's own list. */
export function promptTitle(prompt: string): string {
  const first = prompt.trim().split('\n')[0].replace(/\s+/g, ' ');
  return first.length > 80 ? first.slice(0, 79) + '…' : first;
}
