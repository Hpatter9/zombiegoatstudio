import { describe, expect, it } from 'vitest';
import { addTask, editTask, moveTask, nextId, parseBacklog, setDone, splitTitle } from '../src/shared/backlog';
import { splitLines } from '../src/shared/lines';

const FILE = [
  '# Backlog',
  '',
  'Intro text the app does not know about.',
  '',
  '## Now',
  '',
  '- [ ] T-001 Wire the raid board #ui',
  '  Use the new grid.',
  '    - nested note',
  '- [x] T-002 Fix the gate path #bug',
  '',
  '## Next',
  '',
  '- [ ] T-004 Save slots',
  '',
  '<!-- a comment -->',
  '',
  '## Later',
  '',
  '- [ ] T-003 Weather',
  '',
].join('\n');

const crlf = (s: string) => s.replace(/\n/g, '\r\n');

/** The lines that differ between two texts. */
function changed(a: string, b: string): { removed: string[]; added: string[] } {
  const A = splitLines(a);
  const B = splitLines(b);
  const removed = A.filter((l, i) => B[i] !== l);
  const added = B.filter((l, i) => A[i] !== l);
  return { removed, added };
}

describe('parseBacklog', () => {
  it('reads tasks into their groups with notes', () => {
    const b = parseBacklog(FILE);
    expect(b.groups.map((g) => g.name)).toEqual(['Now', 'Next', 'Later']);
    expect(b.groups[0].tasks).toEqual([
      { id: 'T-001', title: 'Wire the raid board', tags: ['ui'], done: false, notes: 'Use the new grid.\n  - nested note', group: 'Now' },
      { id: 'T-002', title: 'Fix the gate path', tags: ['bug'], done: true, notes: '', group: 'Now' },
    ]);
    expect(b.groups[2].tasks[0].id).toBe('T-003');
  });
  it('always has Now, Next and Later, and keeps other headings', () => {
    const b = parseBacklog('## Ideas\n- [ ] T-009 Thing\n');
    expect(b.groups.map((g) => g.name)).toEqual(['Ideas', 'Now', 'Next', 'Later']);
    expect(b.groups[0].tasks[0].id).toBe('T-009');
  });
});

describe('nextId', () => {
  it('is one past the highest id in the file, never reusing one', () => {
    expect(nextId(FILE)).toBe('T-005');
    expect(nextId('')).toBe('T-001');
    expect(nextId('- [ ] T-999 x')).toBe('T-1000');
  });
});

describe('setDone', () => {
  it('changes exactly one line, and only the tick', () => {
    for (const f of [FILE, crlf(FILE)]) {
      const out = setDone(f, 'T-004', true);
      const d = changed(f, out);
      expect(d.removed).toEqual([f.includes('\r\n') ? '- [ ] T-004 Save slots\r\n' : '- [ ] T-004 Save slots\n']);
      expect(d.added).toEqual([d.removed[0].replace('[ ]', '[x]')]);
      expect(setDone(out, 'T-004', false)).toBe(f);
    }
  });
  it('fails clearly when the task is gone', () => {
    expect(() => setDone(FILE, 'T-404', true)).toThrow(/T-404/);
  });
});

describe('addTask', () => {
  it('adds after the last task in the group with the next id', () => {
    const { text, id } = addTask(FILE, 'Next', 'Options menu #ui');
    expect(id).toBe('T-005');
    expect(text).toBe(FILE.replace('- [ ] T-004 Save slots\n', '- [ ] T-004 Save slots\n- [ ] T-005 Options menu #ui\n'));
  });
  it('adds under an empty heading, keeping CRLF', () => {
    const f = crlf('# Backlog\n\n## Now\n\n## Next\n\n## Later\n');
    const { text } = addTask(f, 'Now', 'First', 'a note');
    expect(text).toBe(crlf('# Backlog\n\n## Now\n\n- [ ] T-001 First\n  a note\n\n## Next\n\n## Later\n'));
  });
  it('adds at the end of a file with no trailing newline', () => {
    const { text } = addTask('## Later\n- [ ] T-001 A', 'Later', 'B');
    expect(text).toBe('## Later\n- [ ] T-001 A\n- [ ] T-002 B\n');
  });
  it('creates the heading when the file lacks it', () => {
    const { text } = addTask('# Backlog\n', 'Next', 'B');
    expect(text).toBe('# Backlog\n\n## Next\n\n- [ ] T-001 B\n');
  });
  it('puts a blank line between a heading and its first task', () => {
    expect(addTask('## Now\n## Later\n', 'Later', 'B').text).toBe('## Now\n## Later\n\n- [ ] T-001 B\n');
  });
  it('keeps a blank line before the next heading', () => {
    const { text } = addTask('## Now\n- [ ] T-001 A\n## Next\n', 'Now', 'B');
    expect(text).toBe('## Now\n- [ ] T-001 A\n- [ ] T-002 B\n\n## Next\n');
  });
  it('refuses an empty title', () => {
    expect(() => addTask(FILE, 'Now', '  #tag ')).toThrow();
  });
});

describe('editTask', () => {
  it('rewrites the title and tags only, keeping notes untouched', () => {
    const out = editTask(FILE, 'T-001', { title: 'Wire the raid board v2', tags: ['ui', 'review'], notes: 'Use the new grid.\n  - nested note' });
    const d = changed(FILE, out);
    expect(d.removed).toEqual(['- [ ] T-001 Wire the raid board #ui\n']);
    expect(d.added).toEqual(['- [ ] T-001 Wire the raid board v2 #ui #review\n']);
  });
  it('replaces the notes when they change', () => {
    const out = editTask(crlf(FILE), 'T-004', { title: 'Save slots', tags: [], notes: 'three slots\nautosave' });
    expect(out).toBe(crlf(FILE).replace('- [ ] T-004 Save slots\r\n', '- [ ] T-004 Save slots\r\n  three slots\r\n  autosave\r\n'));
  });
  it('keeps the tick', () => {
    expect(editTask(FILE, 'T-002', { title: 'Gate', tags: [] })).toContain('- [x] T-002 Gate\n');
  });
});

describe('moveTask', () => {
  it('moves the task with its notes to the end of another group', () => {
    const out = moveTask(FILE, 'T-001', 'Later');
    expect(out).toBe(
      FILE.replace('- [ ] T-001 Wire the raid board #ui\n  Use the new grid.\n    - nested note\n', '').replace(
        '- [ ] T-003 Weather\n',
        '- [ ] T-003 Weather\n- [ ] T-001 Wire the raid board #ui\n  Use the new grid.\n    - nested note\n',
      ),
    );
  });
  it('moves before another task', () => {
    const out = moveTask(FILE, 'T-003', 'Now', 'T-001');
    expect(parseBacklog(out).groups[0].tasks.map((t) => t.id)).toEqual(['T-003', 'T-001', 'T-002']);
    expect(parseBacklog(out).groups[2].tasks).toEqual([]);
  });
  it('keeps every other line as it was', () => {
    const out = moveTask(crlf(FILE), 'T-004', 'Now');
    const sorted = (s: string) => splitLines(s).sort();
    expect(sorted(out)).toEqual(sorted(crlf(FILE)));
  });
  it('moves the last line of a file without a trailing newline', () => {
    expect(moveTask('## Now\n## Later\n- [ ] T-001 A', 'T-001', 'Now')).toBe('## Now\n- [ ] T-001 A\n\n## Later\n');
  });
});

describe('splitTitle', () => {
  it('separates tags from the title', () => {
    expect(splitTitle('Fix #bug the gate  #p1')).toEqual({ title: 'Fix the gate', tags: ['bug', 'p1'] });
  });
});
