import { useState } from 'react';
import { parseLog } from '@shared/log';
import { parseStatus } from '@shared/status';
import { blockedLine } from '@shared/summary';
import { parseBacklog } from '@shared/backlog';
import { isTemplateNow } from '@shared/detect';
import type { ProjectFiles, ProjectSummary } from '@shared/types';
import { ago, agoTime, CommitBars, type Tab } from '../ui';
import { Md } from './Md';
import { Missing, type EditFn } from './ProjectPage';
import { LogEntryView } from './LogTab';

interface Props {
  files: ProjectFiles;
  summary: ProjectSummary;
  edit: EditFn;
  onTab(tab: Tab): void;
}

export function OverviewTab({ files, summary, edit, onTab }: Props) {
  const status = files.status === null ? null : parseStatus(files.status);
  const entries = files.log === null ? [] : parseLog(files.log).slice(0, 3);
  const i = summary.insight;
  const [refreshing, setRefreshing] = useState(false);
  const open = files.backlog === null ? [] : parseBacklog(files.backlog).groups.flatMap((g) => g.tasks.filter((t) => !t.done)).slice(0, 6);
  return (
    <div className="overview">
      <div className="overview-main">
        <section className="panel">
          <div className="panel-head">
            <h2 className="label-head">Where it stands</h2>
            <span className="muted small">STATUS.md · updated {status?.lastUpdated ? ago(status.lastUpdated) : 'never'}</span>
          </div>
          {status === null ? <Missing file=".studio/STATUS.md" /> : status.sections.map((s) => <StatusSection key={s.name} name={s.name} body={s.body} edit={edit} />)}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="label-head">Recent commits</h2>
            {i && <CommitBars days={i.commitDays} color="var(--accent)" />}
          </div>
          {!i ? (
            <p className="muted small">Reading the repo…</p>
          ) : i.commits.length === 0 ? (
            <p className="muted small">{summary.github || i.repoUrl ? 'No commits found.' : 'No git history found in this folder.'}</p>
          ) : (
            <ul className="commit-list">
              {i.commits.map((c) => (
                <li key={c.sha}>
                  <span className="commit-msg ellipsis" title={c.message}>
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noreferrer">
                        {c.message}
                      </a>
                    ) : (
                      c.message
                    )}
                  </span>
                  <span className="muted small nowrap">
                    {c.author} · {agoTime(c.date)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2 className="label-head">Up next</h2>
            <button className="link small" onClick={() => onTab('Backlog')}>
              Open backlog
            </button>
          </div>
          {files.backlog === null ? (
            <Missing file=".studio/BACKLOG.md" />
          ) : open.length === 0 ? (
            <p className="muted small">
              No open tasks. <button className="link" onClick={() => onTab('Backlog')}>Add the first one</button>
            </p>
          ) : (
            <ul className="next-list">
              {open.map((t) => (
                <li key={t.id}>
                  <input type="checkbox" checked={false} title="Tick off" onChange={() => void edit({ kind: 'setDone', id: t.id, done: true })} />
                  <span className="task-id">{t.id}</span>
                  <span className="ellipsis grow">{t.title}</span>
                  {t.tags.includes('review') && <span className="chip review">Ready for review</span>}
                  <span className="chip">{t.group}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

      </div>

      <aside className="overview-side">
        <section className="panel">
          <h2 className="label-head">About</h2>
          {i?.description ? <p className="about-desc">{i.description}</p> : <p className="muted small">{i ? 'The README has no description yet.' : 'Reading the repo…'}</p>}
          {i && i.tech.length > 0 && (
            <div className="card-meta">
              {i.tech.map((x) => (
                <span key={x} className="tech">
                  {x}
                </span>
              ))}
              {i.version && <span className="tech">v{i.version}</span>}
            </div>
          )}
          {i?.problem && <p className="bad-text small">Part of the repo could not be read: {i.problem}</p>}
          {i && (
            <p className="muted small source-line">
              Read from {summary.github ? 'GitHub' : 'this folder'}. Name from {i.nameSource}
              {i.iconPath ? `, icon from ${i.iconPath}` : ', no icon found'}.
            </p>
          )}
          <div>
            <button
              className="small-btn"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                await window.studio.refreshInsight(summary.path).catch(() => undefined);
                setTimeout(() => setRefreshing(false), 1500);
              }}
            >
              {refreshing ? 'Reading…' : 'Read the repo again'}
            </button>
          </div>
        </section>

        {i?.pulls && (
          <section className="panel">
            <h2 className="label-head">Open pull requests</h2>
            {i.pulls.length === 0 ? (
              <p className="muted small">None open.</p>
            ) : (
              <ul className="pr-list">
                {i.pulls.slice(0, 6).map((pr) => (
                  <li key={pr.number}>
                    <a href={pr.url} target="_blank" rel="noreferrer" className="ellipsis" title={pr.title}>
                      #{pr.number} {pr.title}
                    </a>
                    <span className="muted small">
                      {pr.draft ? 'draft · ' : ''}
                      {pr.branch}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {i.openIssues ? <p className="muted small">{i.openIssues} open issue{i.openIssues === 1 ? '' : 's'} on GitHub.</p> : null}
          </section>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2 className="label-head">Latest log</h2>
            {entries.length > 0 && (
              <button className="link small" onClick={() => onTab('Log')}>
                All entries
              </button>
            )}
          </div>
          {files.log === null ? (
            <Missing file=".studio/LOG.md" />
          ) : entries.length === 0 ? (
            <p className="muted small">No entries yet.</p>
          ) : (
            entries.map((e, n) => <LogEntryView key={n} entry={e} />)
          )}
        </section>
      </aside>
    </div>
  );
}

function StatusSection({ name, body, edit }: { name: string; body: string; edit: EditFn }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (draft === null) return;
    setSaving(true);
    const ok = await edit({ kind: 'setStatusSection', name, body: draft });
    setSaving(false);
    if (ok) setDraft(null);
  };
  const template = name.toLowerCase() === 'now' && isTemplateNow(body.replace(/^\s*-\s*/, '').trim());
  return (
    <div className={`status-section${!body.trim() || template ? ' is-empty' : ''}${name.toLowerCase() === 'blocked' && blockedLine(`## Blocked\n${body}`) ? ' blocked' : ''}`}>
      <div className="section-head">
        <h2 className="label-head">{name}</h2>
        {draft === null && (
          <button className="link" onClick={() => setDraft(template ? '' : body)}>
            {template ? 'Write it' : 'Edit'}
          </button>
        )}
      </div>
      {draft === null ? (
        template ? (
          <p className="muted small">Not written yet. A line or two on where things stand shows on the home card.</p>
        ) : (
          <div onDoubleClick={() => setDraft(body)}>
            <Md text={body} empty={name.toLowerCase() === 'blocked' ? 'Nothing blocked.' : 'Nothing written.'} />
          </div>
        )
      ) : (
        <div className="editor">
          <textarea
            autoFocus
            value={draft}
            placeholder={`- What is happening in ${name}`}
            rows={Math.max(4, draft.split('\n').length + 1)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save();
              if (e.key === 'Escape') setDraft(null);
            }}
          />
          <div className="row">
            <button className="primary" disabled={saving} onClick={() => void save()}>
              Save
            </button>
            <button onClick={() => setDraft(null)}>Cancel</button>
            <span className="muted small">Saving also sets Last updated to today.</span>
          </div>
        </div>
      )}
    </div>
  );
}
