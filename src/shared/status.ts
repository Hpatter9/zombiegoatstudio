// STATUS.md: a `Last updated:` line, then `## Now`, `## Next` and `## Blocked`.
// Editing one section rewrites that section's lines and the date, nothing else.

import { bare, eolOf, h2, splitLines } from './lines';

export const STATUS_SECTIONS = ['Now', 'Next', 'Blocked'] as const;

export interface Status {
  lastUpdated: string | null;
  /** Each section's text as written, without the blank lines around it. Other headings are included too. */
  sections: { name: string; body: string }[];
}

const UPDATED = /^(\s*(?:\*\*)?Last updated:(?:\*\*)?\s*)(.*?)(\s*)$/i;

function same(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function trimBlank(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && lines[a].trim() === '') a++;
  while (b > a && lines[b - 1].trim() === '') b--;
  return lines.slice(a, b);
}

export function parseStatus(text: string): Status {
  const lines = splitLines(text);
  let lastUpdated: string | null = null;
  const sections: { name: string; body: string[] }[] = [];
  let cur: { name: string; body: string[] } | null = null;
  for (const line of lines) {
    const h = h2(line);
    if (h !== null) {
      cur = { name: h, body: [] };
      sections.push(cur);
      continue;
    }
    if (cur) cur.body.push(bare(line));
    else if (lastUpdated === null) {
      const m = UPDATED.exec(bare(line));
      if (m) lastUpdated = m[2];
    }
  }
  for (const s of STATUS_SECTIONS) if (!sections.some((x) => same(x.name, s))) sections.push({ name: s, body: [] });
  return { lastUpdated, sections: sections.map((s) => ({ name: s.name, body: trimBlank(s.body).join('\n') })) };
}

/** Sets the `Last updated:` date, adding the line above the first heading if the file has none. */
export function setLastUpdated(text: string, date: string): string {
  const lines = splitLines(text);
  const eol = eolOf(text);
  for (let i = 0; i < lines.length; i++) {
    if (h2(lines[i]) !== null) break;
    const end = /\r?\n$/.exec(lines[i])?.[0] ?? '';
    const m = UPDATED.exec(bare(lines[i]));
    if (m) {
      if (m[2] === date) return text;
      lines[i] = `${m[1]}${date}${m[3]}${end}`;
      return lines.join('');
    }
  }
  const first = lines.findIndex((l) => h2(l) !== null);
  const at = first < 0 ? lines.length : first;
  if (at > 0 && !/\n$/.test(lines[at - 1])) lines[at - 1] += eol;
  lines.splice(at, 0, `Last updated: ${date}${eol}`, eol);
  return lines.join('');
}

/**
 * Replaces the text under one heading and sets the date. Returns the text unchanged if the section already says that.
 * A heading the file doesn't have is added at the end.
 */
export function setSection(text: string, name: string, body: string, date: string): string {
  const eol = eolOf(text);
  const lines = splitLines(text);
  const newBody = trimBlank(body.split(/\r?\n/).map((l) => l.replace(/\s+$/, '')));
  let start = lines.findIndex((l) => h2(l) !== null && same(h2(l)!, name));
  if (start < 0) {
    if (!newBody.length) return text;
    if (lines.length && !/\n$/.test(lines[lines.length - 1])) lines[lines.length - 1] += eol;
    if (lines.length && bare(lines[lines.length - 1]).trim() !== '') lines.push(eol);
    lines.push(`## ${name}${eol}`);
    start = lines.length - 1;
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (h2(lines[i]) !== null) {
      end = i;
      break;
    }
  }
  const oldBody = trimBlank(lines.slice(start + 1, end).map(bare));
  if (oldBody.join('\n') === newBody.join('\n')) return text;
  const atEnd = end === lines.length;
  const replacement = newBody.length ? [eol, ...newBody.map((l) => l + eol)] : [];
  if (!atEnd) replacement.push(eol);
  if (!/\n$/.test(lines[start])) lines[start] += eol;
  lines.splice(start + 1, end - start - 1, ...replacement);
  return setLastUpdated(lines.join(''), date);
}
