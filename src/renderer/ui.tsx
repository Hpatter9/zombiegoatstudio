// Small pieces shared by several screens: today's date, friendly dates, health and progress.

import { daysBetween, healthOf, type Health } from '@shared/summary';
import type { ProjectSummary } from '@shared/types';

export const TABS = ['Overview', 'Backlog', 'Claude', 'Art', 'Log', 'Brief'] as const;
export type Tab = (typeof TABS)[number];

export type View = { kind: 'home' } | { kind: 'today' } | { kind: 'art' } | { kind: 'project'; path: string; tab: Tab; task?: string; request?: string };

export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "today", "yesterday", "5 days ago", "3 weeks ago". */
export function ago(date: string | null, today = todayIso()): string {
  if (!date) return 'never';
  const d = daysBetween(date, today);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
}

/** A local YYYY-MM-DD for an ISO time. */
export function localDate(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The project's name: the repo's own when project.json still has the placeholder made from the folder name. */
export function nameOf(p: ProjectSummary): string {
  return p.insight?.name ?? p.project?.name ?? p.path;
}

export function colorOf(p: ProjectSummary | undefined): string {
  return p?.project?.color ?? 'var(--muted)';
}

/** The latest day anything happened: a log entry or a commit. */
export function lastActive(p: ProjectSummary): string | null {
  const commit = p.insight?.lastCommit ? localDate(p.insight.lastCommit) : null;
  if (!commit) return p.lastLogDate;
  if (!p.lastLogDate) return commit;
  return commit > p.lastLogDate ? commit : p.lastLogDate;
}

export function health(p: ProjectSummary): Health {
  return healthOf({ blocked: p.blocked, lastLogDate: lastActive(p) }, todayIso());
}

/** The project's icon from its repo, or its initials on its colour. */
export function ProjectIcon({ p, size = 40 }: { p: ProjectSummary | undefined; size?: number }) {
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.24), fontSize: Math.round(size * 0.36) };
  if (p?.insight?.icon) return <img className="project-icon" src={p.insight.icon} alt="" style={style} draggable={false} />;
  const initials = (p ? nameOf(p) : '?')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className="project-icon initials" style={{ ...style, background: colorOf(p) }}>
      {initials}
    </span>
  );
}

/** Commits per day as small bars, oldest on the left. */
export function CommitBars({ days, color, height = 22 }: { days: number[]; color?: string; height?: number }) {
  const max = Math.max(1, ...days);
  const total = days.reduce((a, b) => a + b, 0);
  return (
    <span className="commit-bars" style={{ height }} title={`${total} commit${total === 1 ? '' : 's'} in the last ${days.length} days`}>
      {days.map((n, i) => (
        <span key={i} className={n ? 'on' : ''} style={{ height: n ? `${Math.max(18, (n / max) * 100)}%` : undefined, background: n ? color : undefined }} />
      ))}
    </span>
  );
}

export const HEALTH_LABEL: Record<Health, string> = {
  blocked: 'Blocked',
  active: 'Active',
  quiet: 'Quiet',
  stale: 'Stale',
};

export const HEALTH_HINT: Record<Health, string> = {
  blocked: 'STATUS.md lists a blocker.',
  active: 'A commit or log entry in the last 3 days.',
  quiet: 'Last commit or log 4 to 14 days ago.',
  stale: 'No commit or log in over two weeks.',
};

export function HealthPill({ h }: { h: Health }) {
  return (
    <span className={`health ${h}`} title={HEALTH_HINT[h]}>
      <span className="health-dot" />
      {HEALTH_LABEL[h]}
    </span>
  );
}

/** Done tasks against all tasks, with the number shown beside the bar. */
export function Progress({ done, total, color }: { done: number; total: number; color?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="progress" title={`${done} of ${total} tasks ticked`}>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="progress-num">{total ? `${pct}%` : 'no tasks'}</span>
    </div>
  );
}

/** A keyboard key, as shown in hints. */
export function Kbd({ children }: { children: string }) {
  return <kbd className="kbd">{children}</kbd>;
}

/** True when a key press is going into a text field, so single-letter shortcuts should leave it alone. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && (el as HTMLInputElement).type !== 'checkbox') || el.isContentEditable;
}

/** "just now", "12 min ago", "3 h ago", then days. For times rather than dates. */
export function agoTime(iso: string | null, now = Date.now()): string {
  if (!iso) return 'never';
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return ago(iso.slice(0, 10));
}

export const CLAUDE_STATE_LABEL = { working: 'Working', waiting: 'Waiting on you', idle: 'Idle' } as const;

export function ClaudeBadge({ state, label }: { state: 'working' | 'waiting' | 'idle'; label?: string }) {
  return (
    <span className={`claude-state ${state}`}>
      <span className="claude-dot" />
      {label ?? CLAUDE_STATE_LABEL[state]}
    </span>
  );
}
