// Reading the few facts a home card needs from a project's Studio files.
// These only read; the full parsers and writers come with the project pages.

import { bare, section, splitLines } from './lines';
import type { ArtRequest, ProjectJson, ProjectType } from './types';

/** The first line of the `## Now` section of STATUS.md, without its list marker. */
export function statusNowLine(text: string): string | null {
  for (const line of section(splitLines(text), 'Now')) {
    const t = bare(line).trim();
    if (!t || t.startsWith('<!--')) continue;
    return t.replace(/^([-*+]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s+/, '');
  }
  return null;
}

export interface TaskLine {
  done: boolean;
  id: string;
  title: string;
  tags: string[];
}

const TASK = /^- \[([ xX])\] (T-\d+)\s+(.*)$/;

/** A backlog task line (`- [ ] T-012 Title #tag`), or null for any other line. */
export function parseTaskLine(line: string): TaskLine | null {
  const m = TASK.exec(bare(line));
  if (!m) return null;
  const rest = m[3];
  const tags = [...rest.matchAll(/(?:^|\s)#([\w-]+)/g)].map((t) => t[1]);
  const title = rest.replace(/(?:^|\s)#[\w-]+/g, '').trim();
  return { done: m[1] !== ' ', id: m[2], title, tags };
}

/** The next open task: the first unticked one under Now, then under Next. */
export function nextTask(text: string): { id: string; title: string } | null {
  const lines = splitLines(text);
  for (const heading of ['Now', 'Next']) {
    for (const line of section(lines, heading)) {
      const t = parseTaskLine(line);
      if (t && !t.done) return { id: t.id, title: t.title };
    }
  }
  return null;
}

/** The date of the newest entry in LOG.md (the first `## YYYY-MM-DD` heading). */
export function lastLogDate(text: string): string | null {
  for (const line of splitLines(text)) {
    const m = /^##\s+(\d{4}-\d{2}-\d{2})\b/.exec(bare(line));
    if (m) return m[1];
  }
  return null;
}

/** Art requests still to be finished: needed or generated (not yet approved). */
export function openArtCount(requests: unknown): number {
  if (!Array.isArray(requests)) return 0;
  return requests.filter((r: Partial<ArtRequest>) => r && (r.status === 'needed' || r.status === 'generated')).length;
}

/** Reads project.json, filling in anything missing so a hand-edited file still loads. */
export function readProjectJson(raw: unknown, fallbackName: string): ProjectJson {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v : d);
  const type: ProjectType = o.type === 'app' ? 'app' : 'game';
  return {
    ...o,
    id: str(o.id, slugify(fallbackName)),
    name: str(o.name, fallbackName),
    type,
    color: str(o.color, '#7c8cff'),
    assetsDir: typeof o.assetsDir === 'string' ? o.assetsDir : '',
    sharedAssetRepos: Array.isArray(o.sharedAssetRepos) ? o.sharedAssetRepos.filter((s): s is string => typeof s === 'string') : [],
    links: Array.isArray(o.links)
      ? o.links.filter((l): l is { label: string; url: string } => !!l && typeof l.label === 'string' && typeof l.url === 'string')
      : [],
  };
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-') || 'project'
  );
}
