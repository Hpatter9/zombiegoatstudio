import { useCallback, useEffect, useState } from 'react';
import type { ProjectEdit, ProjectFiles, ProjectSummary } from '@shared/types';
import { OverviewTab } from './OverviewTab';
import { BacklogTab } from './BacklogTab';
import { LogTab } from './LogTab';
import { BriefTab } from './BriefTab';
import { ClaudeTab } from './ClaudeTab';
import type { ProjectClaude } from '@shared/claude';
import type { TodayEntry } from '@shared/today';
import { ago, health, HealthPill, Progress, TABS, type Tab } from '../ui';

/** Applies an edit and reports whether it worked. Problems are shown as a notice. */
export type EditFn = (edit: ProjectEdit) => Promise<boolean>;

interface Props {
  summary: ProjectSummary;
  claude?: ProjectClaude;
  tab: Tab;
  focusTask?: string;
  today: TodayEntry[] | null;
  onToggleToday(taskId: string, on: boolean): void;
  onTab(tab: Tab): void;
  onRemove(): void;
  onNotice(text: string, bad?: boolean): void;
}

export function ProjectPage({ summary, claude, tab, focusTask, today, onToggleToday, onTab: setTab, onRemove, onNotice }: Props) {
  const [files, setFiles] = useState<ProjectFiles | null>(null);
  const root = summary.path;

  const reload = useCallback(async () => {
    try {
      setFiles(await window.studio.readProjectFiles(root));
    } catch (e) {
      onNotice((e as Error).message, true);
    }
  }, [root, onNotice]);

  useEffect(() => {
    setFiles(null);
    void reload();
    return window.studio.onProjectChanged((p) => {
      if (p === root) void reload();
    });
  }, [root, reload]);

  const edit: EditFn = useCallback(
    async (e) => {
      const r = await window.studio.editProject(root, e);
      setFiles(r.files);
      if (!r.ok) onNotice(r.error ?? 'That change could not be saved.', true);
      return r.ok;
    },
    [root, onNotice],
  );

  const p = summary.project;
  const color = p?.color ?? 'var(--muted)';
  const t = summary.tasks;
  return (
    <div className="page project" style={{ ['--accent' as string]: color }}>
      <div className="project-hero">
        <header className="page-head">
          <span className="avatar big" style={{ background: color }}>
            {(p?.name ?? '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
          </span>
          <div className="hero-title">
            <h1>{p?.name ?? summary.path}</h1>
            <div className="path muted" title={summary.path}>
              {p?.type ?? 'project'} ·{' '}
              {summary.github ? (
                <>
                  🐙 {summary.github.owner}/{summary.github.repo} · branch {summary.github.branch}
                </>
              ) : (
                summary.path
              )}
            </div>
          </div>
          {summary.found && <HealthPill h={health(summary)} />}
          <div className="spacer" />
          {p?.links
            .filter((l) => !summary.github || l.url.replace(/\/+$/, '').toLowerCase() !== summary.github.url.toLowerCase())
            .map((l) => (
            <a key={l.url} className="button-link" href={l.url} target="_blank" rel="noreferrer">
              {l.label} ↗
            </a>
          ))}
          {summary.github ? (
            <a className="button-link" href={summary.github.url} target="_blank" rel="noreferrer">
              Open on GitHub ↗
            </a>
          ) : (
            <button onClick={() => void window.studio.openFolder(summary.path)} disabled={!summary.found}>
              Open folder
            </button>
          )}
          <button className="danger" onClick={onRemove} title="Forget this project. Its files are not touched.">
            Remove
          </button>
        </header>
        {summary.found && (
          <div className="hero-stats">
            <div className="hero-stat wide">
              <span className="label-mini">Progress</span>
              <Progress done={t.done} total={t.open + t.done} color={color} />
            </div>
            <button className="hero-stat" onClick={() => setTab('Backlog')}>
              <span className="label-mini">Open</span>
              <span className="hero-num">{t.open}</span>
            </button>
            <button className="hero-stat" onClick={() => setTab('Backlog')}>
              <span className="label-mini">In Now</span>
              <span className="hero-num">{t.now}</span>
            </button>
            <button className={`hero-stat${t.review ? ' live' : ''}`} onClick={() => setTab('Backlog')}>
              <span className="label-mini">To review</span>
              <span className="hero-num">{t.review}</span>
            </button>
            <button className="hero-stat" onClick={() => setTab('Log')}>
              <span className="label-mini">Last log</span>
              <span className="hero-num small-num">{ago(summary.lastLogDate)}</span>
            </button>
            <button className="hero-stat" onClick={() => setTab('Art')}>
              <span className="label-mini">Open art</span>
              <span className="hero-num">{summary.openArt}</span>
            </button>
          </div>
        )}
      </div>
      {summary.problems.length > 0 && <div className="card-problem page-problem">{summary.problems.join(' ')}</div>}
      <div className="tabs" role="tablist">
        {TABS.map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            className={`tab${tab === name ? ' active' : ''}`}
            onClick={() => setTab(name)}
          >
            {name}
            {name === 'Backlog' && t.open > 0 && <span className="tab-count">{t.open}</span>}
            {name === 'Claude' && working(claude) > 0 && <span className="tab-count live">{working(claude)} working</span>}
            {name === 'Art' && summary.openArt > 0 && <span className="tab-count">{summary.openArt}</span>}
          </button>
        ))}
      </div>
      <div className="tab-body">
        {!summary.found ? (
          <p className="muted">{summary.github ? "The repo can't be reached right now, so there is nothing to show." : 'The folder is missing, so there is nothing to show.'}</p>
        ) : files === null ? null : (
          <>
            {tab === 'Overview' && <OverviewTab files={files} edit={edit} onOpenLog={() => setTab('Log')} />}
            {tab === 'Backlog' && (
              <BacklogTab
                text={files.backlog}
                edit={edit}
                focusTask={focusTask}
                inToday={new Set((today ?? []).filter((e) => e.projectPath === root).map((e) => e.taskId))}
                onToggleToday={onToggleToday}
              />
            )}
            {tab === 'Claude' && <ClaudeTab data={claude} />}
            {tab === 'Art' && <p className="muted">This project's art requests and style guide. Arrives in milestone 5.</p>}
            {tab === 'Log' && <LogTab text={files.log} edit={edit} />}
            {tab === 'Brief' && <BriefTab key={root} text={files.brief} edit={edit} />}
          </>
        )}
      </div>
    </div>
  );
}

/** Shown in place of a tab whose file is missing. */
export function Missing({ file }: { file: string }) {
  return (
    <p className="muted">
      {file} is missing. Remove the project and add it again to recreate it from the template; nothing else in the folder is touched.
    </p>
  );
}

/** How many of Claude's sessions on this project are working right now, here or in the cloud. */
export function working(c: ProjectClaude | undefined): number {
  if (!c) return 0;
  return c.local.filter((s) => s.state === 'working').length + c.cloud.filter((b) => b.state === 'working').length;
}
