// Line-by-line text handling. Files are split and joined without losing their line endings,
// so a parse followed by a write gives back the same bytes.

/** Splits text into lines, each keeping its own line ending ("\n", "\r\n" or none on the last). */
export function splitLines(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      out.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

/** A line without its ending. */
export function bare(line: string): string {
  return line.replace(/\r?\n$/, '');
}

/** The line ending the file mostly uses, for lines the app adds. */
export function eolOf(text: string): '\n' | '\r\n' {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/\n/g) ?? []).length - crlf;
  return crlf > lf ? '\r\n' : '\n';
}

/** A `## Heading` line's text, or null. Only level-two headings divide the Studio files. */
export function h2(line: string): string | null {
  const m = /^##\s+(.*?)\s*#*\s*$/.exec(bare(line));
  return m && !bare(line).startsWith('###') ? m[1] : null;
}

/** The lines under a level-two heading (up to the next one), matched case-insensitively. */
export function section(lines: string[], heading: string): string[] {
  const want = heading.trim().toLowerCase();
  let inside = false;
  const out: string[] = [];
  for (const line of lines) {
    const h = h2(line);
    if (h !== null) {
      if (inside) break;
      inside = h.trim().toLowerCase() === want;
      continue;
    }
    if (inside) out.push(line);
  }
  return out;
}
