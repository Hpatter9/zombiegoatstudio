// Reading what a project is from the repo itself: its real name, what it does, what it is built with, its icon and how
// busy it has been. Pure functions over file text and file lists, so they can be tested without a repo.

import type { ProjectType } from './types';

/** A folder or repo name as a title: "legends-of-the-fall" → "Legends of the fall". This is the name new projects get. */
export function titleFromSlug(base: string): string {
  const s = base.replace(/[-_]+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : 'Project';
}

/** The Now line the STATUS.md template starts with. A project still showing it has not had its status written. */
export const TEMPLATE_NOW = 'Registered with Zombie Mafia Studios. Write where things stand here.';
/** The same line from before the app was renamed (0.6.1), still in projects registered earlier. */
const OLD_TEMPLATE_NOW = 'Registered with Zombie Goat Studio. Write where things stand here.';

export function isTemplateNow(line: string | null | undefined): boolean {
  return !line || line.trim() === TEMPLATE_NOW || line.trim() === OLD_TEMPLATE_NOW;
}

export interface GodotProject {
  name?: string;
  description?: string;
  /** res:// path of the project icon. */
  icon?: string;
  /** Engine version from config/features, like "4.5". */
  version?: string;
  csharp: boolean;
}

/** The [application] settings of a project.godot file. */
export function parseGodot(text: string): GodotProject {
  const out: GodotProject = { csharp: false };
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const sec = /^\[(.+)\]$/.exec(line);
    if (sec) {
      section = sec[1];
      if (section === 'dotnet') out.csharp = true;
      continue;
    }
    if (section !== 'application') continue;
    const m = /^config\/(\w+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const str = /^"((?:[^"\\]|\\.)*)"$/.exec(m[2])?.[1]?.replace(/\\"/g, '"');
    if (m[1] === 'name' && str) out.name = str;
    else if (m[1] === 'description' && str) out.description = str;
    else if (m[1] === 'icon' && str) out.icon = str;
    else if (m[1] === 'features') {
      const feats = [...m[2].matchAll(/"([^"]+)"/g)].map((f) => f[1]);
      out.version = feats.find((f) => /^\d+\.\d+/.test(f));
      if (feats.includes('C#')) out.csharp = true;
    }
  }
  return out;
}

export interface PackageInfo {
  /** productName or displayName. The plain `name` is a package slug, so it is not used as a title. */
  title?: string;
  description?: string;
  version?: string;
  deps: string[];
}

export function parsePackageJson(text: string): PackageInfo | null {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const keys = (v: unknown) => (v && typeof v === 'object' ? Object.keys(v) : []);
  return {
    title: s(o.productName) ?? s(o.displayName),
    description: s(o.description),
    version: s(o.version),
    deps: [...keys(o.dependencies), ...keys(o.devDependencies)],
  };
}

/** Markdown inline marks taken out: links keep their text, emphasis and code marks go. */
function plain(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The README's first `# ` heading. */
export function readmeTitle(text: string): string | undefined {
  const m = /^#[ \t]+(.+?)[ \t#]*$/m.exec(text);
  const t = m ? plain(m[1]) : '';
  return t || undefined;
}

/** The first paragraph of prose in a README, cut to about two lines. Headings, badges, code and lists are skipped. */
export function readmeSummary(text: string, max = 240): string | undefined {
  const lines = text.split(/\r?\n/);
  let inCode = false;
  let para: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('```')) {
      inCode = !inCode;
      if (para.length) break;
      continue;
    }
    if (inCode) continue;
    const prose = line && !/^(#|[-*+]\s|\d+\.\s|>|\||<|!\[|\[!\[)/.test(line);
    if (prose) para.push(line);
    else if (para.length) break;
  }
  const s = plain(para.join(' '));
  if (!s) return undefined;
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return stop > max * 0.5 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, '') + '…';
}

const TECH: [RegExp, string][] = [
  [/^electron$/, 'Electron'],
  [/^@capacitor\/core$/, 'Capacitor'],
  [/^react$/, 'React'],
  [/^vue$/, 'Vue'],
  [/^svelte$/, 'Svelte'],
  [/^next$/, 'Next.js'],
  [/^pixi\.js$/, 'PixiJS'],
  [/^phaser$/, 'Phaser'],
  [/^three$/, 'three.js'],
  [/^@anthropic-ai\/(sdk|claude-agent-sdk)$/, 'Claude API'],
  [/^vite$|^electron-vite$/, 'Vite'],
  [/^typescript$/, 'TypeScript'],
];

const GAME_DEPS = new Set(['pixi.js', 'phaser', 'three', 'kaboom', 'excalibur']);

export interface RepoFacts {
  godot?: GodotProject;
  pkg?: PackageInfo | null;
  readme?: string | null;
  /** Every file path in the repo (or as many as were listed). */
  paths: string[];
}

/** What it is built with, as short labels, most telling first. */
export function detectTech(f: RepoFacts): string[] {
  const out: string[] = [];
  if (f.godot) {
    out.push(`Godot${f.godot.version ? ' ' + f.godot.version : ''}`);
    out.push(f.godot.csharp || f.paths.some((p) => p.endsWith('.cs')) ? 'C#' : 'GDScript');
  }
  if (f.pkg) {
    for (const [re, label] of TECH) if (f.pkg.deps.some((d) => re.test(d)) && !out.includes(label)) out.push(label);
    if (!out.includes('TypeScript') && !f.godot) out.push('JavaScript');
  }
  if (!f.godot && !f.pkg) {
    const ext = (e: string) => f.paths.some((p) => p.endsWith(e));
    if (ext('.py')) out.push('Python');
    if (ext('.cs')) out.push('C#');
    if (ext('.html')) out.push('HTML');
  }
  return out.slice(0, 5);
}

export function detectType(f: RepoFacts): ProjectType {
  if (f.godot || f.paths.some((p) => /(^|\/)project\.godot$/.test(p))) return 'game';
  if (f.pkg?.deps.some((d) => GAME_DEPS.has(d))) return 'game';
  return 'app';
}

/** The repo's own name for itself, best source first. */
export function detectName(f: RepoFacts): string | undefined {
  return f.godot?.name ?? f.pkg?.title ?? (f.readme ? readmeTitle(f.readme) : undefined);
}

export function detectDescription(f: RepoFacts): string | undefined {
  return f.godot?.description ?? (f.readme ? readmeSummary(f.readme) : undefined) ?? f.pkg?.description;
}

const ICON_EXT = /\.(png|svg|ico|jpe?g|webp)$/i;
const ICON_NAME = /^(icon|app-?icon|logo|favicon|icon[-_]?(full|512|1024|256|round|main)|appicon)(@\dx)?\.[a-z]+$/i;
const ICON_DIR = /(^|\/)(icon|icons|appicon\.appiconset)\//i;
/** Places that hold samples, references, generated copies or other people's art, not the project's own icon. */
const SKIP_DIR = /(^|\/)(node_modules|\.git|\.godot|\.import|samples?|notes|originals?|refs?|references?|tests?|fixtures|vendor|addons|third[-_]?party|dist|out|build|release|coverage|android\/app\/build)\//i;
const BAD_WORD = /(background|foreground|mask|mono|small|16|32|tray|notification|splash)/i;

/** Whether a path could be the project icon (before ranking). */
export function maybeIcon(p: string): boolean {
  if (!ICON_EXT.test(p) || SKIP_DIR.test(p)) return false;
  return ICON_NAME.test(p.slice(p.lastIndexOf('/') + 1)) || ICON_DIR.test(p);
}

/**
 * The likely project icons, best first. `explicit` is a repo-relative path from project.json, and `godotIcon` the
 * res:// icon of a project.godot found at `godotDir`.
 */
export function iconCandidates(paths: string[], hints: { explicit?: string; godotIcon?: string; godotDir?: string } = {}): string[] {
  const set = new Set(paths);
  const out: string[] = [];
  if (hints.explicit && set.has(hints.explicit)) out.push(hints.explicit);
  if (hints.godotIcon?.startsWith('res://')) {
    const rel = (hints.godotDir ? hints.godotDir + '/' : '') + hints.godotIcon.slice(6);
    if (set.has(rel)) out.push(rel);
  }
  const scored: { p: string; score: number }[] = [];
  for (const p of paths) {
    if (!ICON_EXT.test(p) || SKIP_DIR.test(p)) continue;
    const base = p.slice(p.lastIndexOf('/') + 1);
    const named = ICON_NAME.test(base);
    if (!named && !ICON_DIR.test(p)) continue;
    let score = p.split('/').length;
    if (!named) score += 3;
    if (BAD_WORD.test(base)) score += 4;
    if (/\.ico$/i.test(base)) score += 2;
    if (/\.(jpe?g|webp)$/i.test(base)) score += 1;
    if (/favicon/i.test(base)) score += 1;
    if (/(^|\/)docs\//i.test(p) && !/(^|\/)store\//i.test(p)) score += 3;
    scored.push({ p, score });
  }
  scored.sort((a, b) => a.score - b.score || a.p.length - b.p.length);
  for (const s of scored) if (!out.includes(s.p)) out.push(s.p);
  return out;
}

/** The project.godot nearest the root, if any. */
export function findGodotProject(paths: string[]): string | undefined {
  return paths.filter((p) => /(^|\/)project\.godot$/.test(p) && !SKIP_DIR.test(p)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
}

/** Commits per day for the last `days` days, oldest first, counted in the local time zone of `now`. */
export function commitDays(dates: string[], now: Date, days = 14): number[] {
  const out = new Array<number>(days).fill(0);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)).getTime();
  for (const d of dates) {
    const t = new Date(d);
    if (Number.isNaN(t.getTime())) continue;
    const day = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    const i = Math.round((day - start) / 86_400_000);
    if (i >= 0 && i < days) out[i]++;
  }
  return out;
}

/**
 * Sets a top-level string field in a project.json, changing only that field's line. A missing field is added after
 * the line holding `"id"` (or as the first field), indented like its neighbours. Values are written JSON-escaped.
 */
export function setJsonString(text: string, key: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const q = JSON.stringify(key);
  const re = new RegExp(`^(\\s*)${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*"(?:[^"\\\\]|\\\\.)*"(\\s*,?\\s*)$`);
  const at = lines.findIndex((l) => re.test(l));
  if (at >= 0) {
    lines[at] = lines[at].replace(re, (_m, ind: string, tail: string) => `${ind}${q}: ${JSON.stringify(value)}${tail}`);
    return lines.join(eol);
  }
  const idLine = lines.findIndex((l) => /^\s*"id"\s*:/.test(l));
  const open = lines.findIndex((l) => l.trim() === '{');
  if (open < 0) throw new Error('project.json does not look like a JSON object.');
  const after = idLine >= 0 ? idLine : open;
  const indent = (lines[open + 1] ?? '').match(/^\s*/)?.[0] || '  ';
  const next = lines.slice(after + 1).find((l) => l.trim() !== '');
  const more = next !== undefined && !next.trim().startsWith('}');
  if (idLine >= 0 && !more && !/,\s*$/.test(lines[idLine])) lines[idLine] = lines[idLine].replace(/\s*$/, ',');
  lines.splice(after + 1, 0, `${indent}${q}: ${JSON.stringify(value)}${more ? ',' : ''}`);
  return lines.join(eol);
}
