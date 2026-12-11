// Art requests and the art a game ships, read from the repo. Pure functions; the main process does the reading.
//
// Requests come from a Markdown list (the format Hunter's Claude sessions write for ChatGPT or another artist):
//   ## 1. A group heading
//   ### AR-001: carved steps, face to the lower left
//   - **Status:** done (#546). **Stand-in now:** …
//   - **Prompt:** "…"
//   - **File:** `steps_sw.png`. **Target:** `game/art/iso/buildings/climb/steps_sw.png`.
// or from a table under a group heading, one row per request, with Id and Status columns; the group's
// "Shared for …" bullets give the spec, prompt and target for every row. .studio/art/requests.json (the app's first
// format) is read too.

export type ArtStatus = 'open' | 'hold' | 'drawn' | 'done' | 'withdrawn';

export interface ArtRequest {
  id: string;
  title: string;
  status: ArtStatus;
  /** The status as written, e.g. "drawn, not delivered: send the files". */
  statusText: string;
  /** The ## group the request sits under. */
  group: string | null;
  /** The request's own text (Markdown), without its heading. */
  body: string;
  /** Text shared by every request in a table (the group's bullets), when the request is a table row. */
  shared: string | null;
  prompt: string | null;
  /** File names to hand over. */
  files: string[];
  /** Where the art goes in the repo. May hold a <placeholder> when the list didn't say. */
  targets: string[];
  refs: string[];
  /** The file it was read from, and its line (1-based). */
  source: string;
  line: number;
}

/** Where request lists are looked for, besides any paths project.json names in `artRequests`. */
export const REQUEST_FILES = [
  '.studio/art/REQUESTS.md',
  '.studio/art/requests.json',
  'docs/art-requests/REQUESTS.md',
  'art-requests/REQUESTS.md',
  'docs/art/REQUESTS.md',
  'art/REQUESTS.md',
];

export function normaliseStatus(raw: string): ArtStatus {
  const s = raw
    .replace(/[*_`]/g, '')
    .trim()
    .toLowerCase();
  if (/^(done|approved|in[- ]game|delivered|finished|complete)/.test(s)) return 'done';
  if (/^(hold|on hold|waiting|paused|later)/.test(s)) return 'hold';
  if (/^(withdrawn|dropped|cancel|not needed|wontfix|won't)/.test(s)) return 'withdrawn';
  if (/^(drawn|generated|made|to review|review)/.test(s)) return 'drawn';
  return 'open';
}

const BACKTICKS = /`([^`]+)`/g;
const ticks = (s: string) => [...s.matchAll(BACKTICKS)].map((m) => m[1].trim());
const looksLikePath = (s: string) => /\.[a-z0-9]{2,5}$/i.test(s) || s.endsWith('/');

interface Field {
  key: string;
  value: string;
}

/** The `**Key:** value` (or `**Key** (note): value`) fields in some Markdown, each value up to the next field. */
export function fields(text: string): Field[] {
  const re = /\*\*([A-Z][A-Za-z ]{0,40}?)(?:\s*\([^)]*\))?(?::\*\*|\*\*\s*(?:\([^)]*\))?\s*:)/g;
  const hits = [...text.matchAll(re)];
  return hits.map((m, i) => {
    const start = m.index! + m[0].length;
    const end = i + 1 < hits.length ? hits[i + 1].index! : text.length;
    let value = text.slice(start, end);
    // A field stops at a blank line or the next bullet.
    const stop = value.search(/\n\s*\n|\n\s*[-*] |\n\|/);
    if (stop >= 0) value = value.slice(0, stop);
    return { key: m[1].trim().toLowerCase(), value: value.trim().replace(/\s*\n\s*/g, ' ') };
  });
}

/** Paths in a value; a bare name after a path is taken to sit in the same folder ("a/b/x.png, `y.png`"). */
function pathsIn(value: string): string[] {
  const out: string[] = [];
  let dir = '';
  for (const t of ticks(value)) {
    if (!looksLikePath(t) && !t.includes('/')) continue;
    if (t.includes('/')) {
      dir = t.endsWith('/') ? t : t.slice(0, t.lastIndexOf('/') + 1);
      out.push(t);
    } else out.push(dir + t);
  }
  return out;
}

function pick(fs: Field[], ...keys: string[]): Field[] {
  return fs.filter((f) => keys.includes(f.key));
}

function details(own: string, shared: string | null, row: Record<string, string> | null) {
  const mine = fields(own);
  const theirs = shared ? fields(shared) : [];
  const first = (...keys: string[]) => pick(mine, ...keys)[0] ?? pick(theirs, ...keys)[0];
  const status = pick(mine, 'status')[0]?.value ?? null;
  const prompt = first('prompt')?.value ?? null;
  const fileField = pick(mine, 'file', 'files');
  const files = fileField.flatMap((f) => ticks(f.value)).filter(looksLikePath);
  if (row) for (const v of Object.values(row)) for (const t of ticks(v)) if (looksLikePath(t) && !files.includes(t)) files.push(t);
  let targets = (pick(mine, 'target', 'targets').length ? pick(mine, 'target', 'targets') : pick(theirs, 'target', 'targets')).flatMap((f) => pathsIn(f.value));
  if (row) {
    // Fill a shared target's <placeholders> from the row's columns: `…/<body>/<move>.png` with Body and Move.
    targets = targets.map((t) =>
      t.replace(/<([a-z ]+)>/gi, (all, name: string) => {
        const v = row[name.toLowerCase()];
        return v ? v.replace(/[`*]/g, '').trim() : all;
      }),
    );
  }
  const refField = pick(mine, 'references', 'reference', 'refs').length ? pick(mine, 'references', 'reference', 'refs') : pick(theirs, 'references', 'reference', 'refs');
  const refs = [...new Set(refField.flatMap((f) => pathsIn(f.value)).filter((p) => p.includes('/') && (IMAGE.test(p) || p.endsWith('/'))))];
  return { status, prompt, files: [...new Set(files)], targets: [...new Set(targets)], refs };
}

const ID = /\b([A-Z]{1,5}-\d{1,5})\b/;

/** Reads a Markdown request list. */
export function parseRequestsMd(text: string, source: string): ArtRequest[] {
  // Code blocks (like the example at the top of a new list) are blanked out, keeping the line numbers.
  let fenced = false;
  const lines = text.split(/\r?\n/).map((l) => {
    if (/^\s*(```|~~~)/.test(l)) {
      fenced = !fenced;
      return '';
    }
    return fenced ? '' : l;
  });
  const out: ArtRequest[] = [];
  let group: string | null = null;
  let groupStart = -1;
  /** The bullets that follow a group heading, before its first request or table. */
  let shared: string | null = null;

  const sectionEnd = (from: number) => {
    let j = from;
    while (j < lines.length && !/^#{1,3} /.test(lines[j])) j++;
    return j;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const h2 = /^#{1,2} (.+)$/.exec(l);
    if (h2 && !l.startsWith('###')) {
      group = h2[1].trim();
      groupStart = i;
      shared = null;
      continue;
    }
    const h3 = /^#{3,4} (.+)$/.exec(l);
    if (h3) {
      const id = ID.exec(h3[1]);
      if (!id) continue;
      if (shared === null && groupStart >= 0) shared = lines.slice(groupStart + 1, i).join('\n').trim() || '';
      const end = sectionEnd(i + 1);
      const body = lines.slice(i + 1, end).join('\n').trim();
      const title = h3[1].replace(id[0], '').replace(/^\s*[:.\-–—]\s*/, '').trim() || id[1];
      const d = details(body, shared || null, null);
      out.push({
        id: id[1],
        title,
        status: normaliseStatus(d.status ?? 'open'),
        statusText: (d.status ?? 'open').replace(/\s*\(.*$/, '').replace(/\.$/, ''),
        group,
        body,
        shared: shared || null,
        prompt: d.prompt,
        files: d.files,
        targets: d.targets,
        refs: d.refs,
        source,
        line: i + 1,
      });
      i = end - 1;
      continue;
    }
    // A table header with Id and Status columns: one request per row.
    if (/^\|/.test(l) && /^\|\s*-/.test(lines[i + 1] ?? '')) {
      const head = cells(l).map((c) => c.replace(/[*`]/g, '').trim().toLowerCase());
      const idCol = head.findIndex((h) => h === 'id' || h === 'request');
      const statusCol = head.indexOf('status');
      if (idCol < 0 || statusCol < 0) continue;
      if (shared === null && groupStart >= 0) shared = lines.slice(groupStart + 1, i).join('\n').trim() || '';
      let j = i + 2;
      for (; j < lines.length && /^\|/.test(lines[j]); j++) {
        const row = cells(lines[j]);
        const id = ID.exec(row[idCol] ?? '');
        if (!id) continue;
        const named: Record<string, string> = {};
        head.forEach((h, k) => (named[h] = row[k] ?? ''));
        // The row's own words make its title; file names and long verbatim text are left to the details.
        const rest = row
          .filter((c, k) => k !== idCol && k !== statusCol && !ticks(c).some(looksLikePath))
          .map((c) => c.replace(/[`*]/g, '').trim())
          .filter((c) => c && c.length <= 60);
        const statusText = (row[statusCol] ?? '').replace(/\*\*/g, '').trim();
        const d = details('', shared || null, named);
        out.push({
          id: id[1],
          title: rest.slice(0, 3).join(' · ') || group?.replace(/^[\d.a-z]+\s+/i, '').replace(/\s*\(.*\)\s*$/, '') || id[1],
          status: normaliseStatus(statusText || 'open'),
          statusText: statusText || 'open',
          group,
          body: head.map((h, k) => `- **${h[0].toUpperCase() + h.slice(1)}:** ${row[k] ?? ''}`).join('\n'),
          shared: shared || null,
          prompt: d.prompt,
          files: d.files,
          targets: d.targets,
          refs: d.refs,
          source,
          line: j + 1,
        });
      }
      i = j - 1;
    }
  }
  // An id listed twice (a slip in the list) keeps its first entry.
  const seen = new Set<string>();
  return out.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

function cells(row: string): string[] {
  const parts = row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/);
  return parts.map((c) => c.trim());
}

/** Reads .studio/art/requests.json: [{id, title, kind, size, notes, status, target, files}]. */
export function parseRequestsJson(text: string, source: string): ArtRequest[] {
  const data = JSON.parse(text);
  if (!Array.isArray(data)) return [];
  return data
    .filter((r) => r && typeof r === 'object' && typeof r.id === 'string')
    .map((r: any) => {
      const statusText = typeof r.status === 'string' ? r.status : 'needed';
      const target = typeof r.target === 'string' ? r.target : '';
      const files = Array.isArray(r.files) ? r.files.filter((f: unknown) => typeof f === 'string') : [];
      return {
        id: r.id,
        title: typeof r.title === 'string' ? r.title : r.id,
        status: normaliseStatus(statusText),
        statusText,
        group: typeof r.kind === 'string' ? r.kind : null,
        body: [r.size && `- **Size:** ${r.size}`, r.notes && `- **Notes:** ${r.notes}`].filter(Boolean).join('\n'),
        shared: null,
        prompt: typeof r.prompt === 'string' ? r.prompt : null,
        files,
        targets: target && looksLikePath(target) ? [target] : files.map((f: string) => (target ? `${target.replace(/\/$/, '')}/${f}` : f)),
        refs: [],
        source,
        line: 1,
      } satisfies ArtRequest;
    });
}

export function parseRequests(text: string, source: string): ArtRequest[] {
  return source.endsWith('.json') ? parseRequestsJson(text, source) : parseRequestsMd(text, source);
}

export function artCounts(requests: ArtRequest[]): Record<ArtStatus, number> {
  const c: Record<ArtStatus, number> = { open: 0, hold: 0, drawn: 0, done: 0, withdrawn: 0 };
  for (const r of requests) c[r.status]++;
  return c;
}

// ---- The art a game ships ----

export const IMAGE = /\.(png|jpe?g|webp|gif|svg|bmp)$/i;

/**
 * Folders whose images never ship: sources, drafts, references, notes, tools and build output. Art made but not used
 * lives in folders like these, so leaving them out leaves out the unused art.
 */
const NOT_GAME = new Set(
  [
    'docs', 'doc', 'notes', 'samples', 'sample', 'art-source', 'art-sources', 'art_source', 'source-art', 'sources', 'source',
    'raw', 'refs', 'ref', 'references', 'reference', 'originals', 'original', 'drafts', 'draft', 'wip', 'scratch', 'unused',
    'old', 'archive', 'archived', 'backup', 'backups', 'tools', 'tool', 'scripts', 'test', 'tests', 'fixtures', 'screenshots',
    'shots', 'node_modules', 'addons', 'android', 'ios', 'build', 'dist', 'out', 'release', 'releases', 'export', 'exports',
    'coverage', 'vendor', 'third-party', 'third_party', 'pixellab', 'contact-sheets', 'contact_sheets',
  ].map((s) => s.toLowerCase()),
);

/** Whether a folder (its name) can hold art the game ships. Dot-folders (.git, .godot, .studio) never do. */
export function gameFolder(name: string): boolean {
  return !name.startsWith('.') && !NOT_GAME.has(name.toLowerCase());
}

/** Where a game's art lives: each Godot project's folder, or else the usual web-app folders. '' is the repo root. */
export function artRoots(paths: string[]): string[] {
  const godot = paths
    .filter((p) => /(^|\/)project\.godot$/.test(p))
    .map((p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''))
    .filter((d) => d.split('/').every((part) => !part || gameFolder(part)));
  if (godot.length) return [...new Set(godot)].sort((a, b) => a.length - b.length).filter((d, i, all) => !all.slice(0, i).some((x) => x === '' || d.startsWith(x + '/')));
  const web = ['src', 'public', 'assets', 'static', 'game', 'res', 'resources', 'images', 'img', 'art'].filter((d) => paths.some((p) => p.startsWith(d + '/') && IMAGE.test(p)));
  return web.length ? web : [''];
}

/** The images a game ships: under its art roots, outside source and draft folders, and outside Godot's .gdignore'd folders. */
export function gameImages(paths: string[]): { roots: string[]; images: string[] } {
  const roots = artRoots(paths);
  const ignored = paths.filter((p) => /(^|\/)\.gdignore$/.test(p)).map((p) => p.slice(0, p.lastIndexOf('/') + 1));
  const images = paths.filter((p) => {
    if (!IMAGE.test(p)) return false;
    if (!roots.some((r) => r === '' || p.startsWith(r + '/'))) return false;
    if (ignored.some((d) => p.startsWith(d))) return false;
    const parts = p.split('/');
    return parts.slice(0, -1).every(gameFolder);
  });
  return { roots, images: images.sort() };
}

export interface ArtFolder {
  dir: string;
  images: string[];
}

/** Images grouped by their folder, in path order. */
export function byFolder(images: string[]): ArtFolder[] {
  const map = new Map<string, string[]>();
  for (const p of images) {
    const d = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
    let l = map.get(d);
    if (!l) map.set(d, (l = []));
    l.push(p);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dir, images]) => ({ dir, images }));
}

/** Joins the wrapped lines of a request's bullets back into one line each, and drops --- rules, for display. */
export function reflowMd(text: string): string {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*-{3,}\s*$/.test(line)) continue;
    const prev = out[out.length - 1];
    const continues = /^\s+\S/.test(line) && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) && prev !== undefined && prev.trim() !== '' && !prev.startsWith('|');
    if (continues) out[out.length - 1] = `${prev} ${line.trim()}`;
    else out.push(line);
  }
  return out.join('\n').trim();
}
