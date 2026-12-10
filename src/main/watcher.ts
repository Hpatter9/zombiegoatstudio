// Watches each registered project's Studio files and CLAUDE.md, and reports which project changed.
// Changes are batched for a moment so a save that touches several files is one reload.

import chokidar, { type FSWatcher } from 'chokidar';
import path from 'node:path';

export class ProjectWatcher {
  private watchers = new Map<string, FSWatcher>();
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(private onChange: (projectPath: string) => void) {}

  /** Watches exactly these projects: new ones are added, ones no longer listed are closed. */
  sync(projectPaths: string[]): void {
    for (const [p, w] of this.watchers) {
      if (!projectPaths.includes(p)) {
        void w.close();
        this.watchers.delete(p);
      }
    }
    for (const p of projectPaths) {
      if (this.watchers.has(p)) continue;
      const w = chokidar.watch([path.join(p, '.studio'), path.join(p, 'CLAUDE.md')], {
        ignoreInitial: true,
        // The app's own temp files, and editors' swap files.
        ignored: (f: string) => /\.tmp$|~$|\.swp$/.test(f),
        awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 },
      });
      w.on('all', () => this.bump(p));
      w.on('error', () => undefined);
      this.watchers.set(p, w);
    }
  }

  private bump(p: string): void {
    clearTimeout(this.timers.get(p));
    this.timers.set(
      p,
      setTimeout(() => {
        this.timers.delete(p);
        this.onChange(p);
      }, 150),
    );
  }

  async close(): Promise<void> {
    for (const t of this.timers.values()) clearTimeout(t);
    await Promise.all([...this.watchers.values()].map((w) => w.close()));
    this.watchers.clear();
  }
}
