import { describe, expect, it } from 'vitest';
import { addEntry, parseLog } from '../src/shared/log';
import { parseStatus, setLastUpdated, setSection } from '../src/shared/status';

const STATUS = '# Status\n\nLast updated: 2026-11-14\n\n## Now\n\n- Raid board\n- Gate fix\n\n## Next\n\n- Save slots\n\n## Blocked\n';
const crlf = (s: string) => s.replace(/\n/g, '\r\n');

describe('parseStatus', () => {
  it('reads the date and sections', () => {
    expect(parseStatus(STATUS)).toEqual({
      lastUpdated: '2026-11-14',
      sections: [
        { name: 'Now', body: '- Raid board\n- Gate fix' },
        { name: 'Next', body: '- Save slots' },
        { name: 'Blocked', body: '' },
      ],
    });
  });
  it('adds missing sections empty', () => {
    expect(parseStatus('## Now\nx\n').sections.map((s) => s.name)).toEqual(['Now', 'Next', 'Blocked']);
  });
});

describe('setSection', () => {
  it('replaces one section and the date, leaving the rest alone', () => {
    const out = setSection(STATUS, 'Now', '- Raid board done\n', '2026-12-10');
    expect(out).toBe(STATUS.replace('2026-11-14', '2026-12-10').replace('- Raid board\n- Gate fix\n', '- Raid board done\n'));
  });
  it('keeps CRLF and fills an empty last section', () => {
    const out = setSection(crlf(STATUS), 'Blocked', 'Waiting on art', '2026-12-10');
    expect(out).toBe(crlf(STATUS.replace('2026-11-14', '2026-12-10') + '\nWaiting on art\n'));
  });
  it('does nothing when the text is the same', () => {
    expect(setSection(STATUS, 'Next', '\n- Save slots\n\n', '2026-12-10')).toBe(STATUS);
  });
  it('empties a section', () => {
    expect(setSection(STATUS, 'Next', '', '2026-11-14')).toBe(STATUS.replace('## Next\n\n- Save slots\n\n', '## Next\n\n'));
  });
});

describe('setLastUpdated', () => {
  it('adds the line when missing', () => {
    expect(setLastUpdated('# Status\n\n## Now\n', '2026-12-10')).toBe('# Status\n\nLast updated: 2026-12-10\n\n## Now\n');
  });
  it('keeps bold formatting', () => {
    expect(setLastUpdated('**Last updated:** 2026-01-01\n', '2026-12-10')).toBe('**Last updated:** 2026-12-10\n');
  });
});

const LOG = '# Log\n\nIntro.\n\n## 2026-11-14 — Registered\n- Created files.\n\nSource: manual\n\n## 2026-11-10 - Older\nText\n';

describe('parseLog', () => {
  it('reads entries newest first as written', () => {
    expect(parseLog(LOG)).toEqual([
      { date: '2026-11-14', title: 'Registered', body: '- Created files.\n\nSource: manual', source: 'manual' },
      { date: '2026-11-10', title: 'Older', body: 'Text', source: null },
    ]);
  });
});

describe('addEntry', () => {
  it('adds above the newest entry and nothing else', () => {
    const out = addEntry(LOG, { date: '2026-12-10', title: 'Notes', bullets: ['Did a thing', '- already a bullet', ''], source: 'manual' });
    expect(out).toBe(LOG.replace('## 2026-11-14', '## 2026-12-10 — Notes\n- Did a thing\n- already a bullet\n\nSource: manual\n\n## 2026-11-14'));
  });
  it('appends to a file with no entries, keeping CRLF', () => {
    expect(addEntry(crlf('# Log\n'), { date: '2026-12-10', title: 'A', bullets: [], source: 'manual' })).toBe(
      crlf('# Log\n\n## 2026-12-10 — A\n\nSource: manual\n'),
    );
  });
});
