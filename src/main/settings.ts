// App-only settings (registered projects, asset libraries, the inbox folder, Today, the window),
// kept as one JSON file in the app's user-data folder. Never in a project repo.

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, AssetLibrary, CloudSessionRecord, RegisteredProject, TodayItem } from '../shared/types';
import { writeAtomic } from './fsAtomic';

export const SETTINGS_FILE = 'settings.json';

export function defaultSettings(): AppSettings {
  return {
    version: 1,
    projects: [],
    assetLibraries: [],
    inboxDir: path.join(os.homedir(), 'Zombie Mafia Studios', 'Inbox'),
    today: [],
    cloudSessions: [],
    window: { width: 1440, height: 900, maximized: false },
  };
}

/** Fills in anything missing or malformed, so an old or hand-edited settings file still loads. */
export function normalizeSettings(raw: unknown): AppSettings {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const o = raw as Record<string, unknown>;
  const list = <T>(v: unknown, ok: (x: any) => boolean): T[] => (Array.isArray(v) ? v.filter(ok) : []);
  const w = (o.window && typeof o.window === 'object' ? o.window : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return {
    version: 1,
    projects: list<RegisteredProject>(o.projects, (p) => p && typeof p.path === 'string').map((p) => {
      const g = p.github as unknown as Record<string, unknown> | undefined;
      const ok = g && typeof g.owner === 'string' && typeof g.repo === 'string' && typeof g.branch === 'string';
      return ok ? p : { path: p.path, addedAt: p.addedAt };
    }),
    assetLibraries: list<AssetLibrary>(o.assetLibraries, (l) => l && typeof l.path === 'string' && typeof l.name === 'string'),
    inboxDir: typeof o.inboxDir === 'string' && o.inboxDir ? o.inboxDir : d.inboxDir,
    today: list<TodayItem>(o.today, (t) => t && typeof t.projectPath === 'string' && typeof t.taskId === 'string'),
    ...(typeof o.githubToken === 'string' && o.githubToken ? { githubToken: o.githubToken } : {}),
    ...(typeof o.claudePath === 'string' && o.claudePath ? { claudePath: o.claudePath } : {}),
    cloudSessions: list<CloudSessionRecord>(o.cloudSessions, (c) => c && typeof c.id === 'string' && typeof c.projectPath === 'string').map((c) => ({
      ...c,
      url: typeof c.url === 'string' ? c.url : '',
      title: typeof c.title === 'string' ? c.title : c.id,
      startedAt: typeof c.startedAt === 'string' ? c.startedAt : '',
      messages: list<{ at: string; text: string }>(c.messages, (m) => m && typeof m.text === 'string'),
    })),
    window: {
      x: num(w.x),
      y: num(w.y),
      width: Math.max(800, num(w.width) ?? d.window.width),
      height: Math.max(560, num(w.height) ?? d.window.height),
      maximized: w.maximized === true,
    },
  };
}

export class SettingsStore {
  private current: AppSettings = defaultSettings();
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly dir: string) {}

  get file(): string {
    return path.join(this.dir, SETTINGS_FILE);
  }

  async load(): Promise<AppSettings> {
    try {
      this.current = normalizeSettings(JSON.parse(await fs.readFile(this.file, 'utf8')));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        // Keep the unreadable file for Hunter to look at rather than losing it on the next save.
        await fs.copyFile(this.file, `${this.file}.broken-${Date.now()}`).catch(() => undefined);
      }
      this.current = defaultSettings();
    }
    return this.current;
  }

  get(): AppSettings {
    return this.current;
  }

  /** Changes the settings and saves them. Saves run one at a time, in order. */
  update(change: (s: AppSettings) => void): Promise<void> {
    change(this.current);
    const text = JSON.stringify(this.current, null, 2) + '\n';
    this.queue = this.queue.then(() => writeAtomic(this.file, text));
    return this.queue;
  }
}

/** Two paths name the same folder (Windows paths are compared without case). */
export function samePath(a: string, b: string): boolean {
  // GitHub projects are keyed `github:owner/repo`, compared without case like GitHub does.
  if (a.startsWith('github:') || b.startsWith('github:')) return a.toLowerCase() === b.toLowerCase();
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return process.platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}
