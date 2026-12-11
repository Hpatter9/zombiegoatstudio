// Today: tasks picked from any backlog for the day, each with its project's colour. Ticking one here ticks it in the
// project's BACKLOG.md. The list stays until Hunter clears it.

import { useEffect, useMemo, useState } from 'react';
import { parseBacklog, type Task } from '@shared/backlog';
import type { TodayEntry } from '@shared/today';
import type { ProjectSummary } from '@shared/types';
import { ago, Progress, todayIso, type Tab } from '../ui';

interface Props {
  projects: ProjectSummary[];
  entries: TodayEntry[] | null;
  onChange(entries: TodayEntry[]): void;
  onOpen(path: string, tab: Tab, task?: string): void;
  onNotice(text: string, bad?: boolean): void;
}

export function TodayView({ projects, entries, onChange, onOpen, onNotice }: Props) {
  const [picking, setPicking] = useState(false);
  const byPath = useMemo(() => new Map(projects.map((p) => [p.path, p])), [projects]);

  if (entries === null) return <div className="page" />;
  const done = entries.filter((e) => e.task?.done).length;

  const tick = async (e: TodayEntry, value: boolean) => {
    // Show the tick straight away; the list is read again from the backlog once it is saved.
    onChange(entries.map((x) => (x === e && x.task ? { ...x, task: { ...x.task, done: value } } : x)));
    try {
      const r = await window.studio.editProject(e.projectPath, { kind: 'setDone', id: e.taskId, done: value });
      if (!r.ok) onNotice(r.error ?? 'That change could not be saved.', true);
      onChange(await window.studio.today());
    } catch (err) {
      onNotice((err as Error).message, true);
    }
  };
  const run = async (p: Promise<TodayEntry[]>) => {
    try {
      onChange(await p);
    } catch (err) {
      onNotice((err as Error).message, true);
    }
  };

  return (
    <div className="page today">
      <header className="home-head">
        <div>
          <div className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
          <h1>Today</h1>
        </div>
        <div className="spacer" />
        {entries.length > 0 && (
          <>
            <button disabled={done === 0} onClick={() => void run(window.studio.todayClear('done'))} title="Take ticked tasks off Today. They stay ticked in their backlog.">
              Clear ticked
            </button>
            <button
              onClick={() => {
                if (window.confirm('Empty the Today list?\n\nThe tasks stay in their backlogs exactly as they are.')) void run(window.studio.todayClear('all'));
              }}
            >
              Clear all
            </button>
          </>
        )}
        <button className="primary" onClick={() => setPicking(true)}>
          + Add tasks
        </button>
      </header>

      {entries.length === 0 ? (
        <div className="empty-hero">
          <div className="empty-art">☀</div>
          <h2>Nothing picked for today</h2>
          <p className="muted">Pick a few tasks from any project's backlog. Ticking them here ticks them in the backlog too.</p>
          <button className="primary" onClick={() => setPicking(true)}>
            Pick today's tasks
          </button>
        </div>
      ) : (
        <>
          <div className="today-progress">
            <span>
              <strong>{done}</strong> of {entries.length} done
            </span>
            <Progress done={done} total={entries.length} color="var(--primary)" />
          </div>
          <div className="today-list">
            {entries.map((e, i) => {
              const p = byPath.get(e.projectPath);
              const name = p?.project?.name ?? e.projectPath;
              const color = p?.project?.color ?? 'var(--muted)';
              const picked = e.addedAt.slice(0, 10);
              const older = picked < todayIso();
              return (
                <div key={`${e.projectPath}:${e.taskId}`} className={`today-item${e.task?.done ? ' done' : ''}`} style={{ ['--accent' as string]: color }}>
                  <input
                    type="checkbox"
                    checked={!!e.task?.done}
                    disabled={!e.task}
                    title={e.task?.done ? 'Untick' : 'Tick off'}
                    onChange={(ev) => void tick(e, ev.target.checked)}
                  />
                  <div className="today-main">
                    <div className="today-line">
                      <span className="task-id">{e.taskId}</span>
                      {e.task ? (
                        <span className="today-title">{e.task.title}</span>
                      ) : (
                        <span className="bad-text">{e.problem ?? `${e.taskId} is no longer in BACKLOG.md.`}</span>
                      )}
                      {e.task?.tags.map((t) => (
                        <span key={t} className={`chip tag${t === 'review' ? ' review' : ''}`}>
                          {t === 'review' ? 'Ready for review' : `#${t}`}
                        </span>
                      ))}
                    </div>
                    <div className="today-meta muted small">
                      <button className="project-chip" onClick={() => onOpen(e.projectPath, 'Backlog', e.taskId)} title="Open this task in its backlog">
                        <span className="dot" style={{ background: color }} />
                        {name}
                      </button>
                      {e.task && <span>in {e.task.group || 'Backlog'}</span>}
                      {older && <span>· picked {ago(picked)}</span>}
                    </div>
                    {e.task?.notes && <pre className="task-notes">{e.task.notes}</pre>}
                  </div>
                  <div className="today-actions">
                    <button className="small-btn" onClick={() => onOpen(e.projectPath, 'Backlog', e.taskId)}>
                      Open in backlog
                    </button>
                    <button className="small-btn" disabled={i === 0} title="Move up" onClick={() => void run(window.studio.todayMove(e.projectPath, e.taskId, -1))}>
                      ↑
                    </button>
                    <button
                      className="small-btn"
                      disabled={i === entries.length - 1}
                      title="Move down"
                      onClick={() => void run(window.studio.todayMove(e.projectPath, e.taskId, 1))}
                    >
                      ↓
                    </button>
                    <button className="small-btn" title="Take off Today. The task stays in its backlog." onClick={() => void run(window.studio.todayRemove(e.projectPath, e.taskId))}>
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="muted small footer-hint">Today is kept in the app, not in your repos. It stays until you clear it.</p>
        </>
      )}

      {picking && <TodayPicker projects={projects} entries={entries} onChange={onChange} onClose={() => setPicking(false)} onNotice={onNotice} />}
    </div>
  );
}

/** Open tasks from every project, Now first, with an Add button on each. */
function TodayPicker({ projects, entries, onChange, onClose, onNotice }: Omit<Props, 'onOpen' | 'entries'> & { entries: TodayEntry[]; onClose(): void }) {
  const [tasks, setTasks] = useState<Record<string, Task[] | string>>({});
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState<string>('all');
  const live = projects.filter((p) => p.found);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  useEffect(() => {
    for (const p of live) {
      window.studio
        .readProjectFiles(p.path)
        .then((f) => {
          const open = f.backlog ? parseBacklog(f.backlog).groups.flatMap((g) => g.tasks.filter((t) => !t.done)) : [];
          setTasks((s) => ({ ...s, [p.path]: open }));
        })
        .catch((e: Error) => setTasks((s) => ({ ...s, [p.path]: e.message })));
    }
    // Read once when the picker opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inToday = new Set(entries.map((e) => `${e.projectPath}:${e.taskId}`));
  const q = query.trim().toLowerCase();
  const add = async (path: string, id: string) => {
    try {
      onChange(await window.studio.todayAdd(path, id));
    } catch (e) {
      onNotice((e as Error).message, true);
    }
  };
  const remove = async (path: string, id: string) => onChange(await window.studio.todayRemove(path, id));

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette dialog picker" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Add tasks to Today">
        <div className="dialog-head">
          <h2>Add tasks to Today</h2>
          <div className="spacer" />
          <button className="primary small-btn" onClick={onClose}>
            Done
          </button>
          <button className="icon close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="dialog-body">
          <div className="row">
            <input className="grow" autoFocus placeholder="Filter tasks…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select value={only} onChange={(e) => setOnly(e.target.value)} title="Project">
              <option value="all">All projects</option>
              {live.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.project?.name ?? p.path}
                </option>
              ))}
            </select>
          </div>
          <div className="picker-list">
            {live
              .filter((p) => only === 'all' || p.path === only)
              .map((p) => {
                const t = tasks[p.path];
                const color = p.project?.color ?? 'var(--muted)';
                const shown = Array.isArray(t) ? t.filter((x) => !q || `${x.id} ${x.title} ${x.tags.join(' ')}`.toLowerCase().includes(q)) : [];
                if (Array.isArray(t) && q && shown.length === 0) return null;
                return (
                  <section key={p.path} className="picker-project">
                    <h3>
                      <span className="dot" style={{ background: color }} />
                      {p.project?.name ?? p.path}
                    </h3>
                    {t === undefined && <p className="muted small">Reading the backlog…</p>}
                    {typeof t === 'string' && <p className="bad-text small">{t}</p>}
                    {Array.isArray(t) && t.length === 0 && <p className="muted small">No open tasks.</p>}
                    {shown.map((x) => {
                      const added = inToday.has(`${p.path}:${x.id}`);
                      return (
                        <div key={x.id} className="picker-task">
                          <span className="task-id">{x.id}</span>
                          <span className="ellipsis grow">{x.title}</span>
                          <span className="chip">{x.group}</span>
                          {added ? (
                            <button className="small-btn" onClick={() => void remove(p.path, x.id)} title="Take it off Today">
                              ✓ In Today
                            </button>
                          ) : (
                            <button className="primary small-btn" onClick={() => void add(p.path, x.id)}>
                              + Add
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </section>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}
