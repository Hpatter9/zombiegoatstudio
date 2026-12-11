import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyEdit, readProjectFiles } from '../src/main/projectFiles';

let root: string;
const BACKLOG = '# Backlog\r\n\r\n## Now\r\n\r\n- [ ] T-001 A\r\n- [ ] T-002 B\r\n\r\n## Next\r\n\r\n## Later\r\n';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-files-'));
  await fs.mkdir(path.join(root, '.studio'));
  await fs.writeFile(path.join(root, '.studio', 'BACKLOG.md'), BACKLOG);
  await fs.writeFile(path.join(root, 'CLAUDE.md'), '# Brief\r\nLine\r\n');
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const read = (rel: string) => fs.readFile(path.join(root, rel), 'utf8');

describe('applyEdit', () => {
  it('ticks a task, changing one line on disk', async () => {
    const r = await applyEdit(root, { kind: 'setDone', id: 'T-002', done: true }, '2026-12-10');
    expect(r.ok).toBe(true);
    expect(await read('.studio/BACKLOG.md')).toBe(BACKLOG.replace('- [ ] T-002', '- [x] T-002'));
    expect(r.files.backlog).toBe(await read('.studio/BACKLOG.md'));
  });

  it('applies quick edits in order without losing any', async () => {
    await Promise.all([
      applyEdit(root, { kind: 'addTask', group: 'Next', title: 'C' }, '2026-12-10'),
      applyEdit(root, { kind: 'addTask', group: 'Next', title: 'D' }, '2026-12-10'),
      applyEdit(root, { kind: 'setDone', id: 'T-001', done: true }, '2026-12-10'),
    ]);
    const text = await read('.studio/BACKLOG.md');
    expect(text).toContain('- [ ] T-003 C\r\n- [ ] T-004 D\r\n');
    expect(text).toContain('- [x] T-001 A\r\n');
  });

  it('reports a missing task without writing', async () => {
    const r = await applyEdit(root, { kind: 'setDone', id: 'T-999', done: true }, '2026-12-10');
    expect(r).toMatchObject({ ok: false, error: 'T-999 is no longer in BACKLOG.md.' });
    expect(await read('.studio/BACKLOG.md')).toBe(BACKLOG);
  });

  it('reports a missing file', async () => {
    const r = await applyEdit(root, { kind: 'addLogEntry', title: 'x', bullets: [] }, '2026-12-10');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/LOG\.md is missing/);
  });

  it('saves the brief with the file\'s own line endings', async () => {
    const r = await applyEdit(root, { kind: 'writeBrief', base: '# Brief\r\nLine\r\n', text: '# Brief\nNew line\n' }, '2026-12-10');
    expect(r.ok).toBe(true);
    expect(await read('CLAUDE.md')).toBe('# Brief\r\nNew line\r\n');
  });

  it('refuses to overwrite a brief that changed on disk', async () => {
    await fs.writeFile(path.join(root, 'CLAUDE.md'), 'edited elsewhere\n');
    const r = await applyEdit(root, { kind: 'writeBrief', base: '# Brief\r\nLine\r\n', text: 'mine' }, '2026-12-10');
    expect(r.ok).toBe(false);
    expect(await read('CLAUDE.md')).toBe('edited elsewhere\n');
  });

  it('leaves no temp files behind', async () => {
    await applyEdit(root, { kind: 'setDone', id: 'T-001', done: true }, '2026-12-10');
    expect((await fs.readdir(path.join(root, '.studio'))).sort()).toEqual(['BACKLOG.md']);
  });
});

describe('readProjectFiles', () => {
  it('gives null for missing files', async () => {
    expect(await readProjectFiles(root)).toEqual({ status: null, backlog: BACKLOG, log: null, brief: '# Brief\r\nLine\r\n' });
  });
});

describe('project details', () => {
  const PJ = '{\r\n  "id": "chronos-godot",\r\n  "name": "Chronos godot",\r\n  "type": "game",\r\n  "color": "#5fb3a1",\r\n  "custom": {"keep": true}\r\n}\r\n';

  it('changes only the name and type lines of project.json', async () => {
    await fs.writeFile(path.join(root, '.studio', 'project.json'), PJ);
    const r = await applyEdit(root, { kind: 'setDetails', fields: { name: 'Chronos Settlement', type: 'app' } }, '2026-12-11');
    expect(r.ok).toBe(true);
    expect(await read('.studio/project.json')).toBe(PJ.replace('"Chronos godot"', '"Chronos Settlement"').replace('"type": "game"', '"type": "app"'));
  });

  it('refuses bad values and broken JSON, leaving the file alone', async () => {
    await fs.writeFile(path.join(root, '.studio', 'project.json'), PJ);
    expect((await applyEdit(root, { kind: 'setDetails', fields: { color: 'red' } }, 'd')).error).toMatch(/Colour/);
    expect((await applyEdit(root, { kind: 'setDetails', fields: { name: ' ' } }, 'd')).error).toMatch(/name/);
    await fs.writeFile(path.join(root, '.studio', 'project.json'), '{ "id": "x", oops }\n');
    expect((await applyEdit(root, { kind: 'setDetails', fields: { name: 'X' } }, 'd')).error).toMatch(/not valid JSON/);
    expect(await read('.studio/project.json')).toBe('{ "id": "x", oops }\n');
  });
});
