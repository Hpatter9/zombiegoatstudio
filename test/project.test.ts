import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createExclusive } from '../src/main/fsAtomic';
import { nameFromFolder, readSummary, scaffoldProject, STUDIO_FILES } from '../src/main/project';

const ROOT = path.resolve(__dirname, '..', 'templates');

async function loadTemplates(): Promise<Record<string, string>> {
  const files: Record<string, string> = {
    'CLAUDE.md': 'CLAUDE.md',
    '.studio/STATUS.md': 'studio/STATUS.md',
    '.studio/BACKLOG.md': 'studio/BACKLOG.md',
    '.studio/LOG.md': 'studio/LOG.md',
    '.studio/art/STYLE.md': 'studio/art/STYLE.md',
    '.studio/art/REQUESTS.md': 'studio/art/REQUESTS.md',
  };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(files)) out[k] = await fs.readFile(path.join(ROOT, v), 'utf8');
  return out;
}

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const opts = async (takenIds: string[] = []) => ({ templates: await loadTemplates(), date: '2026-11-14', color: '#e8794a', takenIds });

/** Every file under a folder, with its bytes and modification time. */
async function snapshot(root: string): Promise<Map<string, { bytes: Buffer; mtime: number }>> {
  const out = new Map<string, { bytes: Buffer; mtime: number }>();
  async function walk(d: string) {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else out.set(path.relative(root, p), { bytes: await fs.readFile(p), mtime: (await fs.stat(p)).mtimeMs });
    }
  }
  await walk(root);
  return out;
}

describe('scaffoldProject', () => {
  it('creates every Studio file in an empty folder', async () => {
    const proj = path.join(dir, 'legends-of-the-fall');
    await fs.mkdir(proj);
    const created = await scaffoldProject(proj, await opts());
    expect(created.sort()).toEqual([...STUDIO_FILES].sort());
    const pj = JSON.parse(await fs.readFile(path.join(proj, '.studio/project.json'), 'utf8'));
    expect(pj).toEqual({ id: 'legends-of-the-fall', name: 'Legends of the fall', type: 'game', color: '#e8794a', assetsDir: '', sharedAssetRepos: [], links: [] });
    expect(await fs.readFile(path.join(proj, 'CLAUDE.md'), 'utf8')).toMatch(/^# Legends of the fall\n/);
    expect(await fs.readFile(path.join(proj, '.studio/LOG.md'), 'utf8')).toContain('## 2026-11-14 — Registered');
    expect(await fs.readFile(path.join(proj, '.studio/art/REQUESTS.md'), 'utf8')).toMatch(/^# Art requests\n/);
    expect(await fs.readFile(path.join(proj, 'CLAUDE.md'), 'utf8')).toContain('.studio/art/REQUESTS.md');
    // No temp files left behind.
    const names = [...(await snapshot(proj)).keys()];
    expect(names.filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('never changes a file that already exists', async () => {
    const proj = path.join(dir, 'chronos-godot');
    await fs.mkdir(path.join(proj, '.studio', 'art', 'refs'), { recursive: true });
    await fs.writeFile(path.join(proj, 'CLAUDE.md'), '# Chronos Settlement (Godot)\r\nHand written.\r\n');
    await fs.writeFile(path.join(proj, '.studio', 'STATUS.md'), 'Last updated: 2026-11-01\n\n## Now\n- Raids\n');
    await fs.writeFile(path.join(proj, '.studio', 'project.json'), '{"name":"Chronos","custom":1}');
    await fs.writeFile(path.join(proj, '.studio', 'art', 'refs', 'look.png'), Buffer.from([1, 2, 3]));
    const before = await snapshot(proj);
    // Make sure a rewrite would show in the modification time.
    await new Promise((r) => setTimeout(r, 20));

    const created = await scaffoldProject(proj, await opts());
    expect(created.sort()).toEqual(['.studio/BACKLOG.md', '.studio/LOG.md', '.studio/art/REQUESTS.md', '.studio/art/STYLE.md']);
    const after = await snapshot(proj);
    for (const [name, b] of before) {
      expect(after.get(name)?.bytes.equals(b.bytes), name).toBe(true);
      expect(after.get(name)?.mtime, name).toBe(b.mtime);
    }
    // The existing project.json's name is used in the new files.
    expect(await fs.readFile(path.join(proj, '.studio/art/STYLE.md'), 'utf8')).toContain('# Art style');
    expect(after.has(path.join('.studio', 'art', 'refs', '.gitkeep'))).toBe(false);
  });

  it('does nothing the second time', async () => {
    const proj = path.join(dir, 'forefront-hub');
    await fs.mkdir(proj);
    await scaffoldProject(proj, await opts());
    const before = await snapshot(proj);
    expect(await scaffoldProject(proj, await opts())).toEqual([]);
    expect(await snapshot(proj)).toEqual(before);
  });

  it('gives a new project an id no other project has', async () => {
    const proj = path.join(dir, 'studio');
    await fs.mkdir(proj);
    await scaffoldProject(proj, await opts(['studio', 'studio-2']));
    expect(JSON.parse(await fs.readFile(path.join(proj, '.studio/project.json'), 'utf8')).id).toBe('studio-3');
  });
});

describe('createExclusive', () => {
  it('refuses to replace a file', async () => {
    const f = path.join(dir, 'a.txt');
    await fs.writeFile(f, 'mine');
    expect(await createExclusive(f, 'theirs')).toBe(false);
    expect(await fs.readFile(f, 'utf8')).toBe('mine');
    expect(await fs.readdir(dir)).toEqual(['a.txt']);
  });
});

describe('readSummary', () => {
  it('reads what the home card shows', async () => {
    const proj = path.join(dir, 'legends');
    await fs.mkdir(proj);
    await scaffoldProject(proj, await opts());
    await fs.writeFile(path.join(proj, '.studio/BACKLOG.md'), '## Now\n- [ ] T-003 Duel waves #sim\n');
    await fs.writeFile(path.join(proj, '.studio/art/requests.json'), JSON.stringify([{ status: 'needed' }, { status: 'approved' }]));
    const s = await readSummary(proj);
    expect(s).toMatchObject({
      found: true,
      problems: [],
      nowLine: 'Registered with Zombie Mafia Studios. Write where things stand here.',
      nextTask: { id: 'T-003', title: 'Duel waves' },
      lastLogDate: '2026-11-14',
      recentLog: [{ date: '2026-11-14', title: 'Registered with Zombie Mafia Studios' }],
      blocked: null,
      tasks: { open: 1, done: 0, review: 0, now: 1 },
      openArt: 1,
      runningSession: false,
    });
    expect(s.project?.name).toBe('Legends');
  });

  it('reports a missing folder and broken files instead of throwing', async () => {
    expect(await readSummary(path.join(dir, 'gone'))).toMatchObject({ found: false, problems: ['The folder is missing.'] });
    const proj = path.join(dir, 'broken');
    await fs.mkdir(path.join(proj, '.studio'), { recursive: true });
    await fs.writeFile(path.join(proj, '.studio/project.json'), '{ nope');
    const s = await readSummary(proj);
    expect(s.problems).toEqual(['.studio/project.json is not valid JSON.']);
    expect(s.project?.name).toBe('Broken');
  });
});

describe('nameFromFolder', () => {
  it('turns a folder name into a display name', () => {
    expect(nameFromFolder('/x/legends-of-the-fall')).toBe('Legends of the fall');
    expect(nameFromFolder('/x/chronos_godot/')).toBe('Chronos godot');
  });
});
