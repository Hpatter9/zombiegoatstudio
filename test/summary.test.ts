import { describe, expect, it } from 'vitest';
import { lastLogDate, nextTask, openArtCount, parseTaskLine, readProjectJson, slugify, statusNowLine } from '../src/shared/summary';

describe('statusNowLine', () => {
  it('gives the first line under Now without its marker', () => {
    expect(statusNowLine('Last updated: 2026-11-14\r\n\r\n## Now\r\n\r\n- Wiring the raid board\r\n- second\r\n## Next\r\n')).toBe('Wiring the raid board');
  });
  it('skips comments and blank lines, and is null when Now is empty', () => {
    expect(statusNowLine('## Now\n<!-- hint -->\n\nPlain sentence.\n')).toBe('Plain sentence.');
    expect(statusNowLine('## Now\n\n## Next\n- later\n')).toBeNull();
  });
});

describe('parseTaskLine', () => {
  it('reads id, title, tags and the tick', () => {
    expect(parseTaskLine('- [ ] T-012 Fix the gate path #bug #review\n')).toEqual({ done: false, id: 'T-012', title: 'Fix the gate path', tags: ['bug', 'review'] });
    expect(parseTaskLine('- [x] T-001 Done thing')).toMatchObject({ done: true, id: 'T-001' });
  });
  it('ignores notes and other lines', () => {
    expect(parseTaskLine('  - [ ] T-002 indented note')).toBeNull();
    expect(parseTaskLine('- [ ] no id here')).toBeNull();
  });
});

describe('nextTask', () => {
  it('takes the first open task under Now, then Next', () => {
    const backlog = '## Now\n- [x] T-001 Done\n  note\n## Next\n- [ ] T-004 Later one\n## Later\n- [ ] T-009 Way later\n';
    expect(nextTask(backlog)).toEqual({ id: 'T-004', title: 'Later one' });
  });
  it('never looks in Later', () => {
    expect(nextTask('## Now\n## Next\n## Later\n- [ ] T-009 Way later\n')).toBeNull();
  });
});

describe('lastLogDate', () => {
  it('is the first dated heading', () => {
    expect(lastLogDate('# Log\n\n## 2026-11-14 — Raid board\n- a\n\n## 2026-11-10 — Older\n')).toBe('2026-11-14');
    expect(lastLogDate('# Log\n')).toBeNull();
  });
});

describe('openArtCount', () => {
  it('counts needed and generated requests only', () => {
    expect(openArtCount([{ status: 'needed' }, { status: 'generated' }, { status: 'approved' }, { status: 'in-game' }])).toBe(2);
    expect(openArtCount({})).toBe(0);
  });
});

describe('readProjectJson', () => {
  it('fills in missing fields and keeps unknown ones', () => {
    const p = readProjectJson({ name: 'Chronos', extra: { keep: true }, links: [{ label: 'Repo', url: 'https://x' }, 'bad'] }, 'chronos-godot');
    expect(p).toMatchObject({ id: 'chronos-godot', name: 'Chronos', type: 'game', assetsDir: '', sharedAssetRepos: [], extra: { keep: true } });
    expect(p.links).toEqual([{ label: 'Repo', url: 'https://x' }]);
  });
  it('copes with something that is not an object', () => {
    expect(readProjectJson(null, 'Forefront hub').id).toBe('forefront-hub');
  });
});

describe('slugify', () => {
  it('makes a plain id', () => {
    expect(slugify('Legends of the fall')).toBe('legends-of-the-fall');
    expect(slugify('!!!')).toBe('project');
  });
});
