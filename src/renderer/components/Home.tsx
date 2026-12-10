import { useMemo, useState } from 'react';
import type { Health } from '@shared/summary';
import type { ProjectSummary } from '@shared/types';
import { ago, health, HealthPill, Kbd, Progress, type Tab } from '../ui';

interface Props {
  projects: ProjectSummary[] | null;
  onOpen(path: string, tab?: Tab): void;
  onAdd(): void;
}

type Filter = 'all' | Health | 'review';
type Sort = 'attention' | 'recent' | 'name';

/** Blocked first, then work waiting on review, then by how long it has been quiet. */
const RANK: Record<Health, number> = { blocked: 0, stale: 2, quiet: 3, active: 4 };

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function Home({ projects, onOpen, onAdd }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem('home.sort') as Sort) || 'attention');

  const stats = useMemo(() => {
    const list = projects ?? [];
    const hs = list.map(health);
    return {
      projects: list.length,
      open: list.reduce((n, p) => n + p.tasks.open, 0),
      review: list.reduce((n, p) => n + p.tasks.review, 0),
      blocked: hs.filter((h) => h === 'blocked').length,
      stale: hs.filter((h) => h === 'stale').length,
      active: hs.filter((h) => h === 'active').length,
    };
  }, [projects]);

  const shown = useMemo(() => {
    const list = (projects ?? []).filter((p) => {
      if (filter === 'all') return true;
      if (filter === 'review') return p.tasks.review > 0;
      return health(p) === filter;
    });
    const by: Record<Sort, (a: ProjectSummary, b: ProjectSummary) => number> = {
      attention: (a, b) => rank(a) - rank(b) || (a.lastLogDate ?? '').localeCompare(b.lastLogDate ?? ''),
      recent: (a, b) => (b.lastLogDate ?? '').localeCompare(a.lastLogDate ?? ''),
      name: (a, b) => (a.project?.name ?? '').localeCompare(b.project?.name ?? ''),
    };
    return [...list].sort(by[sort]);
  }, [projects, filter, sort]);

  const activity = useMemo(
    () =>
      (projects ?? [])
        .flatMap((p) => p.recentLog.map((e) => ({ ...e, p })))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 12),
    [projects],
  );

  if (projects === null) return <div className="page" />;

  const setSortSaved = (s: Sort) => {
    setSort(s);
    localStorage.setItem('home.sort', s);
  };

  return (
    <div className="page home">
      <header className="home-head">
        <div>
          <div className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
          <h1>{greeting()}, Hunter</h1>
        </div>
        <div className="spacer" />
        <span className="muted small hint">
          <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> to jump anywhere
        </span>
        <button className="primary" onClick={onAdd}>
          + Add project
        </button>
      </header>

      {projects.length === 0 ? (
        <div className="empty-hero">
          <div className="empty-art">🐐</div>
          <h2>No projects yet</h2>
          <p className="muted">
            Register a project folder to start. Any Studio files it is missing are created from templates; files that already exist are left
            alone.
          </p>
          <button className="primary" onClick={onAdd}>
            Add your first project
          </button>
        </div>
      ) : (
        <>
          <div className="stats">
            <Stat label="Projects" value={stats.projects} sub={`${stats.active} active`} on={filter === 'all'} onClick={() => setFilter('all')} />
            <Stat label="Open tasks" value={stats.open} sub="across every backlog" />
            <Stat
              label="Ready for review"
              value={stats.review}
              tone={stats.review ? 'live' : undefined}
              on={filter === 'review'}
              onClick={() => setFilter(filter === 'review' ? 'all' : 'review')}
            />
            <Stat
              label="Blocked"
              value={stats.blocked}
              tone={stats.blocked ? 'bad' : undefined}
              on={filter === 'blocked'}
              onClick={() => setFilter(filter === 'blocked' ? 'all' : 'blocked')}
            />
            <Stat
              label="Stale"
              value={stats.stale}
              sub="no log in 2 weeks"
              tone={stats.stale ? 'warn' : undefined}
              on={filter === 'stale'}
              onClick={() => setFilter(filter === 'stale' ? 'all' : 'stale')}
            />
          </div>

          <div className="home-grid">
            <section>
              <div className="toolbar">
                <div className="segmented" role="tablist" aria-label="Filter">
                  {(['all', 'active', 'quiet', 'stale', 'blocked', 'review'] as Filter[]).map((f) => (
                    <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                      {f === 'all' ? 'All' : f === 'review' ? 'Review' : f[0].toUpperCase() + f.slice(1)}
                    </button>
                  ))}
                </div>
                <div className="spacer" />
                <label className="muted small">
                  Sort{' '}
                  <select value={sort} onChange={(e) => setSortSaved(e.target.value as Sort)}>
                    <option value="attention">Needs attention</option>
                    <option value="recent">Recently worked on</option>
                    <option value="name">Name</option>
                  </select>
                </label>
              </div>
              {shown.length === 0 ? (
                <p className="muted">No projects match this filter.</p>
              ) : (
                <div className="cards">
                  {shown.map((p) => (
                    <Card key={p.path} p={p} onOpen={(tab) => onOpen(p.path, tab)} />
                  ))}
                </div>
              )}
            </section>

            <aside className="activity">
              <h2 className="label-head">Recent activity</h2>
              {activity.length === 0 ? (
                <p className="muted small">Log entries from every project show up here.</p>
              ) : (
                <ol className="timeline">
                  {activity.map((a, i) => (
                    <li key={i}>
                      <button className="timeline-item" onClick={() => onOpen(a.p.path, 'Log')}>
                        <span className="timeline-dot" style={{ background: a.p.project?.color }} />
                        <span className="timeline-body">
                          <span className="timeline-title">{a.title || 'Untitled entry'}</span>
                          <span className="muted small">
                            {a.p.project?.name} · {ago(a.date)}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

function rank(p: ProjectSummary): number {
  const h = health(p);
  if (h !== 'blocked' && p.tasks.review > 0) return 1;
  return RANK[h];
}

function Stat(props: { label: string; value: number; sub?: string; tone?: 'bad' | 'warn' | 'live'; on?: boolean; onClick?(): void }) {
  const cls = `stat${props.tone ? ` ${props.tone}` : ''}${props.on ? ' on' : ''}${props.onClick ? ' clickable' : ''}`;
  const body = (
    <>
      <span className="stat-value">{props.value}</span>
      <span className="stat-label">{props.label}</span>
      {props.sub && <span className="stat-sub">{props.sub}</span>}
    </>
  );
  return props.onClick ? (
    <button className={cls} onClick={props.onClick}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Card({ p, onOpen }: { p: ProjectSummary; onOpen(tab?: Tab): void }) {
  const color = p.project?.color ?? 'var(--muted)';
  const h = health(p);
  const total = p.tasks.open + p.tasks.done;
  const initials = (p.project?.name ?? '?')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div
      className={`card health-${h}`}
      role="button"
      tabIndex={0}
      style={{ ['--accent' as string]: color }}
      onClick={() => onOpen()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="card-band" />
      <div className="card-head">
        <span className="avatar" style={{ background: color }}>
          {initials}
        </span>
        <div className="card-title">
          <span className="card-name">{p.project?.name ?? p.path}</span>
          <span className="muted small">
            {p.github ? '🐙 GitHub' : (p.project?.type ?? 'project')} · last log {ago(p.lastLogDate)}
          </span>
        </div>
        {p.found && <HealthPill h={h} />}
      </div>
      {!p.found ? (
        <div className="card-problem">{p.problems[0] ?? `The folder is missing: ${p.path}`}</div>
      ) : (
        <>
          <div className="card-now">{p.nowLine ?? <span className="muted">Nothing under Now in STATUS.md.</span>}</div>
          {p.blocked && (
            <div className="card-blocked" title={p.blocked}>
              ⛔ {p.blocked}
            </div>
          )}
          <button
            className="card-next"
            onClick={(e) => {
              stop(e);
              onOpen('Backlog');
            }}
            title="Open the backlog"
          >
            <span className="label-mini">Next</span>
            {p.nextTask ? (
              <>
                <span className="task-id">{p.nextTask.id}</span>
                <span className="ellipsis">{p.nextTask.title}</span>
              </>
            ) : (
              <span className="muted">No open tasks in Now or Next</span>
            )}
          </button>
          <Progress done={p.tasks.done} total={total} color={color} />
          <div className="card-chips">
            <span className="chip">{p.tasks.open} open</span>
            {p.tasks.review > 0 && <span className="chip live">{p.tasks.review} to review</span>}
            {p.openArt > 0 && <span className="chip art">🎨 {p.openArt} art</span>}
            {p.runningSession && <span className="chip live">Claude Code running</span>}
          </div>
          {p.problems.length > 0 && <div className="card-problem">{p.problems.join(' ')}</div>}
        </>
      )}
    </div>
  );
}
