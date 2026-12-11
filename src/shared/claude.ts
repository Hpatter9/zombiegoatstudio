// Working out what Claude is doing in the cloud, from the claude/... branches a Claude Code cloud session pushes to
// on GitHub. (Hunter works in the cloud only, so local Claude Code session logs are not read.)
// Pure functions only; the main process does the reading.

export type ClaudeState = 'working' | 'waiting' | 'idle';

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
  cloud: CloudBranch[];
  /** owner/repo the cloud view reads, when the project has one. */
  repo: string | null;
  /** Why the cloud view is empty, when it isn't simply quiet. */
  cloudNote: string | null;
}

/** A claude/ branch counts as working if it was pushed to this recently. */
export const CLOUD_WORKING_MS = 20 * 60_000;
/** Older than this is idle. */
export const IDLE_AFTER_MS = 24 * 60 * 60_000;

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
