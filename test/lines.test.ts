import { describe, expect, it } from 'vitest';
import { eolOf, h2, section, splitLines } from '../src/shared/lines';

describe('splitLines', () => {
  it('joins back to the same bytes, whatever the line endings', () => {
    for (const text of ['', 'a', 'a\n', 'a\nb', 'a\r\nb\r\n', 'mixed\r\nends\nhere', '\n\n\n', 'trailing\r\n\r\n']) {
      expect(splitLines(text).join('')).toBe(text);
    }
  });
  it('keeps each line ending on its line', () => {
    expect(splitLines('a\r\nb\nc')).toEqual(['a\r\n', 'b\n', 'c']);
  });
});

describe('eolOf', () => {
  it('picks the ending the file mostly uses', () => {
    expect(eolOf('a\r\nb\r\nc\n')).toBe('\r\n');
    expect(eolOf('a\nb\n')).toBe('\n');
    expect(eolOf('one line')).toBe('\n');
  });
});

describe('section', () => {
  const text = '# Title\n\n## Now\n- one\n### sub\n- two\n## Next\n- three\n';
  it('reads up to the next level-two heading, keeping deeper headings', () => {
    expect(section(splitLines(text), 'now')).toEqual(['- one\n', '### sub\n', '- two\n']);
  });
  it('is empty for a missing heading', () => {
    expect(section(splitLines(text), 'Blocked')).toEqual([]);
  });
  it('does not take ### as a level-two heading', () => {
    expect(h2('### sub')).toBeNull();
    expect(h2('## Now ##')).toBe('Now');
  });
});
