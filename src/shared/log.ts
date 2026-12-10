// LOG.md: one `## YYYY-MM-DD — Title` entry per session, newest first. The app only ever adds entries at the top.

import { bare, eolOf, h2, splitLines } from './lines';

export interface LogEntry {
  /** YYYY-MM-DD, or null when the heading doesn't start with a date. */
  date: string | null;
  title: string;
  /** The entry's lines as written, without the blank lines around them. */
  body: string;
  /** The `Source:` line's value, if there is one. */
  source: string | null;
}

export function parseLog(text: string): LogEntry[] {
  const out: { heading: string; body: string[] }[] = [];
  for (const line of splitLines(text)) {
    const h = h2(line);
    if (h !== null) out.push({ heading: h, body: [] });
    else if (out.length) out[out.length - 1].body.push(bare(line));
  }
  return out.map(({ heading, body }) => {
    const m = /^(\d{4}-\d{2}-\d{2})\s*(?:[—–-]+\s*)?(.*)$/.exec(heading);
    let source: string | null = null;
    for (const l of body) {
      const s = /^\s*Source:\s*(.*)$/i.exec(l);
      if (s) source = s[1].trim();
    }
    while (body.length && !body[0].trim()) body.shift();
    while (body.length && !body[body.length - 1].trim()) body.pop();
    return { date: m ? m[1] : null, title: m ? m[2] : heading, body: body.join('\n'), source };
  });
}

export interface NewEntry {
  date: string;
  title: string;
  /** Each becomes a `- ` bullet. Lines already starting with a list marker are kept as they are. */
  bullets: string[];
  source: string;
}

/** Adds an entry above the newest one (below the file's intro). Nothing else in the file changes. */
export function addEntry(text: string, entry: NewEntry): string {
  const title = entry.title.replace(/\s+/g, ' ').trim();
  if (!title) throw new Error('A log entry needs a title.');
  const eol = eolOf(text);
  const lines = splitLines(text);
  const block = [`## ${entry.date} — ${title}${eol}`];
  for (const b of entry.bullets.map((x) => x.replace(/\s+$/, '')).filter((x) => x.trim())) {
    block.push(/^\s*([-*+]|\d+[.)])\s/.test(b) ? `${b}${eol}` : `- ${b.trim()}${eol}`);
  }
  block.push(eol, `Source: ${entry.source}${eol}`);
  const first = lines.findIndex((l) => h2(l) !== null);
  if (first >= 0) {
    block.push(eol);
    lines.splice(first, 0, ...block);
  } else {
    if (lines.length && !/\n$/.test(lines[lines.length - 1])) lines[lines.length - 1] += eol;
    if (lines.length && bare(lines[lines.length - 1]).trim() !== '') lines.push(eol);
    lines.push(...block);
  }
  return lines.join('');
}
