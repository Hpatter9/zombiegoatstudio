// Working out what Claude is doing, from two places:
//  - on this PC: Claude Code's session logs (~/.claude/projects/<folder>/<session>.jsonl, one JSON record per line);
//  - in the cloud: the claude/... branches a Claude Code cloud session pushes to on GitHub.
// Pure functions only; the main process does the reading.

export type ClaudeState = 'working' | 'waiting' | 'idle';

export interface LocalSession {
  id: string;
  title: string;
  cwd: string;
  branch: string | null;
  startedAt: string | null;
  lastAt: string;
  state: ClaudeState;
  /** The last thing Claude did, e.g. "Edit src/app.ts" or "Ran: npm test", or the start of its last reply. */
  lastAction: string | null;
  /** The last thing Hunter asked. */
  lastPrompt: string | null;
}

export interface CloudBranch {
  branch: string;
  sha: string;
  /** First line of the newest commit's message. */
  message: string;
  date: string;
  url: string;
  /** The claude.ai/code session that made the commit, from its Claude-Session trailer. */
  sessionUrl: string | null;
  state: ClaudeState;
  pr: { number: number; title: string; url: string; draft: boolean } | null;
}

export interface ProjectClaude {
  local: LocalSession[];
  cloud: CloudBranch[];
  /** owner/repo the cloud view reads, when the project has one. */
  repo: string | null;
  /** Why the cloud view is empty, when it isn't simply quiet. */
  cloudNote: string | null;
}

/** A session counts as working if its log was written this recently and it hadn't finished its turn. */
export const LOCAL_WORKING_MS = 3 * 60_000;
/** A claude/ branch counts as working if it was pushed to this recently. */
export const CLOUD_WORKING_MS = 20 * 60_000;
/** Older than this is idle. */
export const IDLE_AFTER_MS = 24 * 60 * 60_000;

function oneLine(s: string, max = 140): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

function base(p: unknown): string {
  return typeof p === 'string' ? p.split(/[\\/]/).filter(Boolean).slice(-2).join('/') : '';
}

/** A short description of a tool call. */
export function describeTool(name: string, input: Record<string, unknown> | undefined): string {
  const i = input ?? {};
  switch (name) {
    case 'Edit':
    case 'MultiEdit':
      return `Editing ${base(i.file_path)}`;
    case 'Write':
      return `Writing ${base(i.file_path)}`;
    case 'Read':
      return `Reading ${base(i.file_path)}`;
    case 'Bash':
      return typeof i.description === 'string' && i.description ? oneLine(i.description) : `Running ${oneLine(String(i.command ?? ''), 80)}`;
    case 'Grep':
    case 'Glob':
      return `Searching for ${oneLine(String(i.pattern ?? ''), 60)}`;
    case 'Agent':
    case 'Task':
      return `Delegating: ${oneLine(String(i.description ?? ''), 80)}`;
    case 'WebSearch':
      return `Searching the web: ${oneLine(String(i.query ?? ''), 60)}`;
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return 'Updating its task list';
    default:
      return `Using ${name.replace(/^mcp__[^_]+__/, '')}`;
  }
}

/** A user message's plain text, or null for tool results, meta records and harness messages. */
function promptText(rec: any): string | null {
  if (rec.isMeta || rec.isSidechain) return null;
  const c = rec.message?.content;
  let text: string | null = null;
  if (typeof c === 'string') text = c;
  else if (Array.isArray(c)) {
    if (c.some((b: any) => b?.type === 'tool_result')) return null;
    text = c
      .filter((b: any) => b?.type === 'text')
      .map((b: any) => b.text)
      .join(' ');
  }
  if (!text || !text.trim()) return null;
  // Harness and command wrappers start with a tag.
  if (/^\s*</.test(text)) return null;
  return text;
}

/**
 * Reads a session log. `head` is the start of the file and `tail` its end (they may overlap or be the same text);
 * a partial first or last line is skipped. `mtimeMs` is the file's modification time.
 */
export function parseSession(id: string, head: string, tail: string, mtimeMs: number, now: number): LocalSession | null {
  const recs = (text: string) =>
    text
      .split('\n')
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter((x) => x && typeof x === 'object');
  const first = recs(head);
  const last = recs(tail);
  let cwd: string | null = null;
  let startedAt: string | null = null;
  let firstPrompt: string | null = null;
  for (const r of first) {
    if (!cwd && typeof r.cwd === 'string') cwd = r.cwd;
    if (!startedAt && typeof r.timestamp === 'string') startedAt = r.timestamp;
    if (!firstPrompt && r.type === 'user') firstPrompt = promptText(r);
    if (cwd && startedAt && firstPrompt) break;
  }
  let title: string | null = null;
  let branch: string | null = null;
  let lastAt: string | null = null;
  let lastPrompt: string | null = null;
  let lastAction: string | null = null;
  let finished = false;
  for (const r of [...first, ...last]) {
    if (r.type === 'custom-title' && typeof r.customTitle === 'string') title = r.customTitle;
    if (r.type === 'summary' && typeof r.summary === 'string' && !title) title = r.summary;
  }
  for (const r of last) {
    if (typeof r.cwd === 'string') cwd ??= r.cwd;
    if (typeof r.gitBranch === 'string' && r.gitBranch) branch = r.gitBranch;
    if (typeof r.timestamp === 'string' && (!lastAt || r.timestamp > lastAt)) lastAt = r.timestamp;
    if (r.type === 'last-prompt' && typeof r.lastPrompt === 'string') lastPrompt = r.lastPrompt;
    if (r.isSidechain) continue;
    if (r.type === 'user') {
      const p = promptText(r);
      if (p) {
        lastPrompt = p;
        finished = false;
        lastAction = null;
      } else if (Array.isArray(r.message?.content) && r.message.content.some((b: any) => b?.type === 'tool_result')) finished = false;
    }
    if (r.type === 'assistant' && Array.isArray(r.message?.content)) {
      for (const b of r.message.content) {
        if (b?.type === 'tool_use') {
          lastAction = describeTool(String(b.name), b.input);
          finished = false;
        } else if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          lastAction = oneLine(b.text);
          finished = true;
        }
      }
    }
    // Stop hooks run when a turn ends, so their summary means Claude finished and is waiting.
    if (r.type === 'system' && (r.subtype === 'stop_hook_summary' || r.subtype === 'turn_duration')) finished = true;
  }
  if (!cwd) return null;
  const lastMs = Math.max(mtimeMs, lastAt ? Date.parse(lastAt) : 0);
  const age = now - lastMs;
  const state: ClaudeState = age > IDLE_AFTER_MS ? 'idle' : !finished && age < LOCAL_WORKING_MS ? 'working' : 'waiting';
  return {
    id,
    title: oneLine(title ?? firstPrompt ?? 'Untitled session', 90),
    cwd,
    branch,
    startedAt,
    lastAt: new Date(lastMs).toISOString(),
    state,
    lastAction,
    lastPrompt: lastPrompt ? oneLine(lastPrompt) : firstPrompt ? oneLine(firstPrompt) : null,
  };
}

/** The `Claude-Session:` link in a commit message, if there is one. */
export function sessionLink(message: string): string | null {
  const m = /^Claude-Session:\s*(https:\/\/claude\.ai\/\S+)\s*$/m.exec(message);
  return m ? m[1] : null;
}

export function cloudState(dateIso: string, now: number): ClaudeState {
  const age = now - Date.parse(dateIso);
  return age < CLOUD_WORKING_MS ? 'working' : age < IDLE_AFTER_MS ? 'waiting' : 'idle';
}

/** The GitHub owner/repo of a git config's `origin` remote (or the first GitHub remote), or null. */
export function githubRemote(gitConfig: string): { owner: string; repo: string } | null {
  const remotes: { name: string; url: string }[] = [];
  let current: string | null = null;
  for (const line of gitConfig.split(/\r?\n/)) {
    const sec = /^\s*\[remote\s+"([^"]+)"\]\s*$/.exec(line);
    if (sec) {
      current = sec[1];
      continue;
    }
    if (/^\s*\[/.test(line)) current = null;
    const url = /^\s*url\s*=\s*(\S+)\s*$/.exec(line);
    if (current && url) remotes.push({ name: current, url: url[1] });
  }
  const ordered = [...remotes.filter((r) => r.name === 'origin'), ...remotes.filter((r) => r.name !== 'origin')];
  for (const r of ordered) {
    const m = /github\.com[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(r.url);
    if (m) return { owner: m[1], repo: m[2] };
  }
  return null;
}

/** Whether a session's folder is the project folder or inside it. Windows paths are compared without case. */
export function insideFolder(cwd: string, folder: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const win = /^[a-z]:/i.test(folder) || folder.includes('\\');
  const a = win ? norm(cwd).toLowerCase() : norm(cwd);
  const b = win ? norm(folder).toLowerCase() : norm(folder);
  return a === b || a.startsWith(b + '/');
}
