import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultSettings, normalizeSettings, SettingsStore } from '../src/main/settings';

describe('normalizeSettings', () => {
  it('fills in a missing or broken file', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    const s = normalizeSettings({ projects: [{ path: '/a' }, 5, { nope: 1 }], window: { width: 100, maximized: true } });
    expect(s.projects).toEqual([{ path: '/a' }]);
    expect(s.window).toMatchObject({ width: 800, height: 900, maximized: true });
  });
});

describe('SettingsStore', () => {
  it('keeps registered projects across a restart', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-settings-'));
    try {
      const a = new SettingsStore(dir);
      await a.load();
      await a.update((s) => s.projects.push({ path: '/p/one', addedAt: 'x' }));
      await a.update((s) => s.projects.push({ path: '/p/two', addedAt: 'y' }));
      const b = new SettingsStore(dir);
      expect((await b.load()).projects.map((p) => p.path)).toEqual(['/p/one', '/p/two']);
      expect(await fs.readdir(dir)).toEqual(['settings.json']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps an unreadable settings file aside instead of losing it', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-settings-'));
    try {
      await fs.writeFile(path.join(dir, 'settings.json'), '{ broken');
      const s = new SettingsStore(dir);
      expect((await s.load()).projects).toEqual([]);
      expect((await fs.readdir(dir)).some((n) => n.startsWith('settings.json.broken-'))).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
