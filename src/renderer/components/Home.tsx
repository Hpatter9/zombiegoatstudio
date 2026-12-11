import { useMemo, useState } from 'react';
import type { Health } from '@shared/summary';
import type { ProjectSummary } from '@shared/types';
import type { ProjectClaude } from '@shared/claude';
import type { TodayEntry } from '@shared/today';
import { isTemplateNow } from '@shared/detect';
import { ago, agoTime, ClaudeBadge, colorOf, CommitBars, health, HealthPill, lastActive, nameOf, ProjectIcon, Progress, type Tab } from '../ui';
import { working } from './ProjectPage';

interface Props {
  projects: ProjectSummary[] | null;
  claude: Record<string, ProjectClaude>;
  today: TodayEntry[] | null;
  onOpen(path: string, tab?: Tab, task?: string): void;
  onToday(): void;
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

export function Home({ projects, claude, today, onOpen, onToday, onAdd }: Props) {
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
      commits: list.reduce((n, p) => n + (p.insight?.commitsWeek ?? 0), 0),
    };
  }, [projects]);

  const shown = useMemo(() => {
    const list = (projects ?? []).filter((p) => {
      if (filter === 'all') return true;
      if (filter === 'review') return p.tasks.review > 0;
      return health(p) === filter;
    });
    const by: Record<Sort, (a: ProjectSummary, b: ProjectSummary) => number> = {
      attention: (a, b) => rank(a) - rank(b) || (lastActive(b) ?? '').localeCompare(lastActive(a) ?? ''),
      recent: (a, b) => (lastActive(b) ?? '').localeCompare(lastActive(a) ?? ''),
      name: (a, b) => nameOf(a).localeCompare(nameOf(b)),
    };
    return [...list].sort(by[sort]);
  }, [projects, filter, sort]);

  // Commits and log entries from every project, newest first. Log entries have only a date, so they sort at noon.
  const activity = useMemo(
    () =>
      (projects ?? [])
        .flatMap((p) => [
          ...p.recentLog.map((e) => ({ kind: 'log' as const, title: e.title, date: e.date, at: new Date(`${e.date}T12:00:00`).getTime(), p })),
          ...(p.insight?.commits ?? []).slice(0, 5).map((c) => ({ kind: 'commit' as const, title: c.message, date: c.date, at: Date.parse(c.date), p })),
        ])
        .sort((a, b) => b.at - a.at)
        .slice(0, 12),
    [projects],
  );

  // Everything Claude has touched in the last day, across projects and both sources, newest first.
  const claudeNow = useMemo(() => {
    const rows: { p: ProjectSummary; where: 'PC' | 'Cloud'; state: 'working' | 'waiting' | 'idle'; title: string; detail: string | null; at: string }[] = [];
    for (const p of projects ?? []) {
      const c = claude[p.path];
      if (!c) continue;
      for (const s of c.local) if (s.state !== 'idle') rows.push({ p, where: 'PC', state: s.state, title: s.title, detail: s.lastAction, at: s.lastAt });
      for (const b of c.cloud)
        if (b.state !== 'idle') rows.push({ p, where: 'Cloud', state: b.state, title: b.branch.replace(/^claude\//, ''), detail: b.message, at: b.date });
    }
    return rows.sort((a, b) => (a.state === 'working' ? 0 : 1) - (b.state === 'working' ? 0 : 1) || b.at.localeCompare(a.at)).slice(0, 8);
  }, [projects, claude]);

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
            <Stat
              label="Today"
              value={(today ?? []).filter((e) => !e.task?.done).length}
              sub={today?.length ? `${today.filter((e) => e.task?.done).length} of ${today.length} done` : 'nothing picked yet'}
              onClick={onToday}
            />
            <Stat label="Commits this week" value={stats.commits} sub="across every repo" />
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
              sub="nothing in 2 weeks"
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
                    <Card key={p.path} p={p} claudeWorking={working(claude[p.path])} onOpen={(tab) => onOpen(p.path, tab)} />
                  ))}
                </div>
              )}
            </section>

            <aside className="activity">
              <h2 className="label-head">
                Today
                <span className="spacer" />
                <button className="link small" onClick={onToday}>
                  {today?.length ? 'Open' : 'Pick tasks'}
                </button>
              </h2>
              {!today?.length ? (
                <p className="muted small claude-quiet">Nothing picked for today.</p>
              ) : (
                <ol className="home-today">
                  {today.slice(0, 6).map((e) => {
                    const p = projects.find((x) => x.path === e.projectPath);
                    return (
                      <li key={`${e.projectPath}:${e.taskId}`} className={e.task?.done ? 'done' : ''}>
                        <button className="home-today-item" onClick={() => onOpen(e.projectPath, 'Backlog', e.taskId)} title={p ? nameOf(p) : undefined}>
                          <ProjectIcon p={p} size={16} />
                          <span className="ellipsis">{e.task?.title ?? e.taskId}</span>
                          {e.task?.done && <span className="muted small">✓</span>}
                        </button>
                      </li>
                    );
                  })}
                  {today.length > 6 && (
                    <li>
                      <button className="link small" onClick={onToday}>
                        and {today.length - 6} more
                      </button>
                    </li>
                  )}
                </ol>
              )}
              <h2 className="label-head">Claude right now</h2>
              {claudeNow.length === 0 ? (
                <p className="muted small claude-quiet">No Claude sessions in the last day, on this PC or in the cloud.</p>
              ) : (
                <ol className="claude-now">
                  {claudeNow.map((r, i) => (
                    <li key={i}>
                      <button className="claude-now-item" onClick={() => onOpen(r.p.path, 'Claude')}>
                        <span className="claude-now-top">
                          <ClaudeBadge state={r.state} label={r.state === 'waiting' ? (r.where === 'PC' ? 'Waiting' : 'Pushed') : undefined} />
                          <span className="chip">{r.where}</span>
                          <span className="spacer" />
                          <span className="muted small">{agoTime(r.at)}</span>
                        </span>
                        <span className="timeline-title">{r.title}</span>
                        <span className="muted small ellipsis">
                          {nameOf(r.p)}
                          {r.detail ? ` · ${r.detail}` : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <h2 className="label-head activity-second">Recent activity</h2>
              {activity.length === 0 ? (
                <p className="muted small">Commits and log entries from every project show up here.</p>
              ) : (
                <ol className="timeline">
                  {activity.map((a, i) => (
                    <li key={i}>
                      <button className="timeline-item" onClick={() => onOpen(a.p.path, a.kind === 'log' ? 'Log' : 'Overview')}>
                        <ProjectIcon p={a.p} size={20} />
                        <span className="timeline-body">
                          <span className="timeline-title">{a.title || 'Untitled entry'}</span>
                          <span className="muted small">
                            {nameOf(a.p)} · {a.kind === 'log' ? `log · ${ago(a.date)}` : `commit · ${agoTime(a.date)}`}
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

function Card({ p, claudeWorking, onOpen }: { p: ProjectSummary; claudeWorking: number; onOpen(tab?: Tab): void }) {
  const color = colorOf(p);
  const h = health(p);
  const i = p.insight;
  const total = p.tasks.open + p.tasks.done;
  const written = !isTemplateNow(p.nowLine);
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const pulls = i?.pulls?.length ?? 0;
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
        <ProjectIcon p={p} size={46} />
        <div className="card-title">
          <span className="card-name">{nameOf(p)}</span>
          <span className="card-meta">
            <span className="type-tag">{i?.type ?? p.project?.type ?? 'project'}</span>
            {i?.tech.slice(0, 3).map((t) => (
              <span key={t} className="tech">
                {t}
              </span>
            ))}
            {i?.version && <span className="tech">v{i.version}</span>}
          </span>
        </div>
        {p.found && <HealthPill h={h} />}
      </div>
      {!p.found ? (
        <div className="card-problem">{p.problems[0] ?? `The folder is missing: ${p.path}`}</div>
      ) : (
        <>
          {written ? (
            <div className="card-now" title="Now, from STATUS.md">
              {p.nowLine}
            </div>
          ) : i?.description ? (
            <div className="card-desc" title={i.description}>
              {i.description}
            </div>
          ) : (
            <div className="card-desc muted">No status written yet.</div>
          )}
          {p.blocked && (
            <div className="card-blocked" title={p.blocked}>
              ⛔ {p.blocked}
            </div>
          )}
          <div className="card-pulse">
            {i ? <CommitBars days={i.commitDays} color={color} /> : <span className="commit-bars" />}
            <div className="card-pulse-text">
              {i?.commits[0] ? (
                <>
                  <span className="pulse-line ellipsis" title={i.commits[0].message}>
                    {i.commits[0].message}
                  </span>
                  <span className="muted small">
                    {agoTime(i.commits[0].date)}
                    {i.commitsWeek > 0 ? ` · ${i.commitsWeek >= 100 ? '100+' : i.commitsWeek} commit${i.commitsWeek === 1 ? '' : 's'} this week` : ' · quiet this week'}
                  </span>
                </>
              ) : (
                <span className="muted small">{i ? 'No commits found' : 'Reading the repo…'}</span>
              )}
            </div>
          </div>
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
              <span className="muted">No tasks yet. Add some on the Backlog tab.</span>
            )}
          </button>
          <div className="card-chips">
            {total > 0 && <Progress done={p.tasks.done} total={total} color={color} />}
            {p.tasks.open > 0 && <span className="chip">{p.tasks.open} open</span>}
            {p.tasks.review > 0 && <span className="chip live">{p.tasks.review} to review</span>}
            {pulls > 0 && (
              <span className="chip pr" title={i!.pulls!.map((x) => `#${x.number} ${x.title}`).join('\n')}>
                ⇅ {pulls} PR{pulls === 1 ? '' : 's'}
              </span>
            )}
            {i?.behind && (
              <span className="chip warn" title="GitHub has commits this folder doesn't have. Pull in the folder to see the latest here.">
                ⚠ Behind GitHub
              </span>
            )}
            {!!i?.openIssues && <span className="chip">{i.openIssues} issue{i.openIssues === 1 ? '' : 's'}</span>}
            {p.openArt > 0 && <span className="chip art">🎨 {p.openArt} art</span>}
            {claudeWorking > 0 && (
              <button
                className="chip live claude-chip"
                onClick={(e) => {
                  stop(e);
                  onOpen('Claude');
                }}
              >
                ✦ Claude working{claudeWorking > 1 ? ` ×${claudeWorking}` : ''}
              </button>
            )}
          </div>
          {p.problems.length > 0 && <div className="card-problem">{p.problems.join(' ')}</div>}
        </>
      )}
    </div>
  );
}
