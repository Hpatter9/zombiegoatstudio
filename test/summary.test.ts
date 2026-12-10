import { describe, expect, it } from 'vitest';
import { blockedLine, daysBetween, healthOf, lastLogDate, nextTask, recentLog, taskCounts, openArtCount, parseTaskLine, readProjectJson, slugify, statusNowLine } from '../src/shared/summary';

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

describe('taskCounts', () => {
  it('counts open, done, review and Now tasks', () => {
    const b = '## Now\n- [ ] T-001 A #review\n- [x] T-002 B\n## Next\n- [ ] T-003 C\n  - [ ] T-009 note, not a task\n';
    expect(taskCounts(b)).toEqual({ open: 2, done: 1, review: 1, now: 1 });
  });
});

describe('blockedLine', () => {
  it('is the first line under Blocked, ignoring "None"', () => {
    expect(blockedLine('## Now\nx\n## Blocked\n\n- Waiting on art\n')).toBe('Waiting on art');
    expect(blockedLine('## Blocked\n- None\n')).toBeNull();
    expect(blockedLine('## Blocked\n')).toBeNull();
  });
});

describe('recentLog', () => {
  it('gives the newest dated entries', () => {
    expect(recentLog('# Log\n## 2026-12-01 — A\n## Notes\n## 2026-11-30 - B\n', 5)).toEqual([
      { date: '2026-12-01', title: 'A' },
      { date: '2026-11-30', title: 'B' },
    ]);
  });
});

describe('healthOf', () => {
  it('is blocked first, then by the age of the last log', () => {
    expect(daysBetween('2026-11-30', '2026-12-10')).toBe(10);
    expect(healthOf({ blocked: 'x', lastLogDate: '2026-12-10' }, '2026-12-10')).toBe('blocked');
    expect(healthOf({ blocked: null, lastLogDate: '2026-12-08' }, '2026-12-10')).toBe('active');
    expect(healthOf({ blocked: null, lastLogDate: '2026-12-01' }, '2026-12-10')).toBe('quiet');
    expect(healthOf({ blocked: null, lastLogDate: '2026-11-01' }, '2026-12-10')).toBe('stale');
    expect(healthOf({ blocked: null, lastLogDate: null }, '2026-12-10')).toBe('stale');
  });
});
