import { useCallback, useEffect, useState } from 'react';
import type { ClaudeSetup, CloudSessionRecord, ProjectArtRequests, ProjectEdit, ProjectFiles, ProjectSummary } from '@shared/types';
import { artPrompt, taskPrompt } from '@shared/prompts';
import { StartSession, type StartRequest } from './StartSession';
import { OverviewTab } from './OverviewTab';
import { BacklogTab } from './BacklogTab';
import { LogTab } from './LogTab';
import { BriefTab } from './BriefTab';
import { ClaudeTab } from './ClaudeTab';
import type { ProjectClaude } from '@shared/claude';
import type { TodayEntry } from '@shared/today';
import { ago, agoTime, colorOf, CommitBars, health, HealthPill, nameOf, ProjectIcon, Progress, TABS, type Tab } from '../ui';
import { DetailsDialog } from './DetailsDialog';
import { ArtTab } from './ArtTab';

/** Applies an edit and reports whether it worked. Problems are shown as a notice. */
export type EditFn = (edit: ProjectEdit) => Promise<boolean>;

interface Props {
  summary: ProjectSummary;
  claude?: ProjectClaude;
  tab: Tab;
  focusTask?: string;
  focusRequest?: string;
  art?: ProjectArtRequests;
  sessions: CloudSessionRecord[];
  onSessions(list: CloudSessionRecord[]): void;
  today: TodayEntry[] | null;
  onToggleToday(taskId: string, on: boolean): void;
  onTab(tab: Tab): void;
  onRemove(): void;
  onNotice(text: string, bad?: boolean): void;
}

export function ProjectPage({ summary, claude, tab, focusTask, focusRequest, art, sessions, onSessions, today, onToggleToday, onTab: setTab, onRemove, onNotice }: Props) {
  const [files, setFiles] = useState<ProjectFiles | null>(null);
  const [editing, setEditing] = useState(false);
  const [starting, setStarting] = useState<StartRequest | null>(null);
  const [setup, setSetup] = useState<ClaudeSetup | null>(null);
  const root = summary.path;

  // Starting a session: check Claude Code each time the dialog opens (Hunter may have just signed in).
  const startClaude = (req: StartRequest) => {
    setStarting(req);
    setSetup(null);
    void window.studio.claudeSetup().then(setSetup, (e: Error) => setSetup({ path: null, version: null, login: 'unknown', apiKeyOnPc: false, problem: e.message }));
  };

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
  const color = colorOf(summary);
  const t = summary.tasks;
  const i = summary.insight;
  const fileLink = (rel: string) => {
    const enc = rel.split('/').map(encodeURIComponent).join('/');
    if (summary.github) return `${summary.github.url}/blob/${encodeURIComponent(summary.github.branch)}/${enc}`;
    return i?.repoUrl ? `${i.repoUrl}/blob/HEAD/${enc}` : null;
  };
  const pullsUrl = summary.github ? `${summary.github.url}/pulls` : i?.repoUrl ? `${i.repoUrl}/pulls` : undefined;
  return (
    <div className="page project" style={{ ['--accent' as string]: color }}>
      <div className="project-hero">
        <header className="page-head">
          <ProjectIcon p={summary} size={64} />
          <div className="hero-title">
            <div className="hero-name">
              <h1>{nameOf(summary)}</h1>
              {summary.found && <HealthPill h={health(summary)} />}
            </div>
            {i?.description && (
              <p className="hero-desc" title={i.description}>
                {i.description}
              </p>
            )}
            <div className="card-meta hero-meta">
              <span className="type-tag">{i?.type ?? p?.type ?? 'project'}</span>
              {i?.tech.map((x) => (
                <span key={x} className="tech">
                  {x}
                </span>
              ))}
              {i?.version && <span className="tech">v{i.version}</span>}
              <span className="muted small path" title={summary.path}>
                {summary.github ? `${summary.github.owner}/${summary.github.repo} · ${summary.github.branch}` : summary.path}
              </span>
            </div>
          </div>
          <div className="hero-actions">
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
              <>
                {i?.repoUrl && (
                  <a className="button-link" href={i.repoUrl} target="_blank" rel="noreferrer">
                    GitHub ↗
                  </a>
                )}
                <button onClick={() => void window.studio.openFolder(summary.path)} disabled={!summary.found}>
                  Open folder
                </button>
              </>
            )}
            <button onClick={() => setEditing(true)} disabled={!summary.found}>
              Edit details
            </button>
            <button className="danger" onClick={onRemove} title="Forget this project. Its files are not touched.">
              Remove
            </button>
          </div>
        </header>
        {i?.behind && (
          <div className="repo-note warn">
            <span>
              <strong>This folder is behind GitHub.</strong> GitHub has commits it doesn't have yet, so what you see here is out of date. Pull in
              the folder (in GitHub Desktop, or <code>git pull</code>) and it updates on its own.
            </span>
            <button className="small-btn" onClick={() => void window.studio.openFolder(summary.path)}>
              Open folder
            </button>
          </div>
        )}
        {i && p && (i.nameFromRepo || i.typeFromRepo) && summary.found && (
          <div className="repo-note">
            <span>
              Showing <strong>{i.name}</strong>
              {i.typeFromRepo ? ` (${i.type})` : ''}, read from the repo. Its project.json still says “{p.name}”
              {i.typeFromRepo ? ` (${p.type})` : ''}.
            </span>
            <button
              className="primary small-btn"
              onClick={() => void edit({ kind: 'setDetails', fields: { ...(i.nameFromRepo ? { name: i.name } : {}), ...(i.typeFromRepo ? { type: i.type } : {}) } })}
            >
              Save to project.json
            </button>
          </div>
        )}
        {summary.found && (
          <div className="hero-stats">
            <div className="hero-stat wide">
              <span className="label-mini">Progress</span>
              <Progress done={t.done} total={t.open + t.done} color={color} />
            </div>
            <button className="hero-stat" onClick={() => setTab('Backlog')}>
              <span className="label-mini">Open tasks</span>
              <span className="hero-num">{t.open}</span>
            </button>
            <button className={`hero-stat${t.review ? ' live' : ''}`} onClick={() => setTab('Backlog')}>
              <span className="label-mini">To review</span>
              <span className="hero-num">{t.review}</span>
            </button>
            <button className="hero-stat wide-ish" onClick={() => setTab('Overview')} title="Commits per day, last 14 days">
              <span className="label-mini">Commits this week</span>
              <span className="hero-pulse">
                <span className="hero-num">{i ? (i.commitsWeek >= 100 ? '100+' : i.commitsWeek) : '…'}</span>
                {i && <CommitBars days={i.commitDays} color={color} height={26} />}
              </span>
            </button>
            <button className="hero-stat" onClick={() => setTab('Overview')}>
              <span className="label-mini">Last commit</span>
              <span className="hero-num small-num">{i?.lastCommit ? agoTime(i.lastCommit) : i ? 'none' : '…'}</span>
            </button>
            {pullsUrl && i?.pulls ? (
              <a className={`hero-stat${i.pulls.length ? ' live' : ''}`} href={pullsUrl} target="_blank" rel="noreferrer">
                <span className="label-mini">Open PRs ↗</span>
                <span className="hero-num">{i.pulls.length}</span>
              </a>
            ) : (
              <button className="hero-stat" onClick={() => setTab('Log')}>
                <span className="label-mini">Last log</span>
                <span className="hero-num small-num">{ago(summary.lastLogDate)}</span>
              </button>
            )}
          </div>
        )}
      </div>
      {editing && <DetailsDialog summary={summary} edit={edit} onClose={() => setEditing(false)} />}
      {starting && (
        <StartSession
          projectPath={root}
          projectName={nameOf(summary)}
          start={starting}
          setup={setup}
          onSetup={setSetup}
          onClose={() => setStarting(null)}
          onStarted={(s) => {
            setStarting(null);
            onSessions([s, ...sessions.filter((x) => x.id !== s.id)]);
            onNotice('Claude is on it in the cloud. Follow along on claude.ai, or send follow-ups from the Claude tab.');
            setTab('Claude');
          }}
        />
      )}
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
            {tab === 'Overview' && <OverviewTab files={files} summary={summary} edit={edit} onTab={setTab} />}
            {tab === 'Backlog' && (
              <BacklogTab
                text={files.backlog}
                edit={edit}
                focusTask={focusTask}
                inToday={new Set((today ?? []).filter((e) => e.projectPath === root).map((e) => e.taskId))}
                onToggleToday={onToggleToday}
                onClaude={(t) => startClaude({ prompt: taskPrompt(t), taskId: t.id })}
              />
            )}
            {tab === 'Claude' && (
              <ClaudeTab
                data={claude}
                sessions={sessions.filter((s) => s.projectPath === root)}
                onStart={() => startClaude({ prompt: '' })}
                onSessions={onSessions}
                onNotice={onNotice}
              />
            )}
            {tab === 'Art' && <ArtTab
                key={root}
                projectPath={root}
                data={art}
                fileLink={fileLink}
                focus={focusRequest}
                onNotice={onNotice}
                onClaude={(r) => startClaude({ prompt: artPrompt(r), requestId: r.id })}
              />}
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

/** How many of Claude's cloud sessions on this project are working right now. */
export function working(c: ProjectClaude | undefined): number {
  if (!c) return 0;
  return c.cloud.filter((b) => b.state === 'working').length;
}
