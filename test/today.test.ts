import { describe, expect, it } from 'vitest';
import { addToday, moveToday, removeToday, resolveToday, withoutDone } from '../src/shared/today';

const backlog = '# Backlog\n\n## Now\n\n- [ ] T-001 Fix boss #bug\n- [x] T-002 Tune armour\n\n## Next\n\n- [ ] T-003 Co-op\n  over LAN\n';

describe('today list', () => {
  it('adds once, at the end', () => {
    let l = addToday([], 'a', 'T-001', '2026-12-11');
    l = addToday(l, 'b', 'T-001', '2026-12-11');
    const again = addToday(l, 'a', 'T-001', '2026-12-12');
    expect(again).toBe(l);
    expect(l.map((t) => `${t.projectPath}:${t.taskId}`)).toEqual(['a:T-001', 'b:T-001']);
  });

  it('matches projects with the given comparison', () => {
    const l = addToday([], 'github:me/x', 'T-001', 'd');
    const ci = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    expect(addToday(l, 'github:Me/X', 'T-001', 'd', ci)).toBe(l);
    expect(removeToday(l, 'github:Me/X', 'T-001', ci)).toEqual([]);
  });

  it('moves up and down, and ignores moves past the ends', () => {
    let l = ['T-001', 'T-002', 'T-003'].reduce((acc, id) => addToday(acc, 'a', id, 'd'), [] as ReturnType<typeof addToday>);
    l = moveToday(l, 'a', 'T-003', -1);
    expect(l.map((t) => t.taskId)).toEqual(['T-001', 'T-003', 'T-002']);
    expect(moveToday(l, 'a', 'T-001', -1)).toBe(l);
    expect(moveToday(l, 'a', 'T-002', 1)).toBe(l);
    expect(moveToday(l, 'a', 'T-404', 1)).toBe(l);
  });

  it('reads titles and ticks from the backlog', () => {
    const items = [
      { projectPath: 'a', taskId: 'T-003', addedAt: 'd' },
      { projectPath: 'a', taskId: 'T-002', addedAt: 'd' },
      { projectPath: 'a', taskId: 'T-009', addedAt: 'd' },
      { projectPath: 'b', taskId: 'T-001', addedAt: 'd' },
      { projectPath: 'c', taskId: 'T-001', addedAt: 'd' },
    ];
    const r = resolveToday(items, new Map<string, string | null | Error>([['a', backlog], ['b', new Error('Offline.')]]));
    expect(r[0].task).toMatchObject({ title: 'Co-op', notes: 'over LAN', group: 'Next', done: false });
    expect(r[1].task?.done).toBe(true);
    expect(r[2].task).toBeNull();
    expect(r[2].problem).toBeUndefined();
    expect(r[3].problem).toBe('Offline.');
    expect(r[4].problem).toMatch(/could not be read/);
    expect(withoutDone(r).map((t) => `${t.projectPath}:${t.taskId}`)).toEqual(['a:T-003', 'a:T-009', 'b:T-001', 'c:T-001']);
  });
});
