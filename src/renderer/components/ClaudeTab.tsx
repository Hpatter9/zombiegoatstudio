// What Claude is doing on this project, from two sources side by side, so they can be compared.

import type { CloudBranch, LocalSession, ProjectClaude } from '@shared/claude';
import { agoTime, ClaudeBadge } from '../ui';

export function ClaudeTab({ data }: { data: ProjectClaude | undefined }) {
  if (!data) return <p className="muted">Looking for Claude sessions…</p>;
  return (
    <div className="claude-cols">
      <section className="claude-col">
        <div className="claude-col-head">
          <h2 className="label-head">On this PC</h2>
          <span className="muted small">Claude Code session logs, updated live</span>
        </div>
        {data.local.length === 0 ? (
          <div className="claude-empty muted small">
            No Claude Code sessions in the last two weeks for this project. They show up here when Claude Code runs in the project's folder
            {data.repo ? ` (or any clone of ${data.repo})` : ''} on this PC.
          </div>
        ) : (
          data.local.map((s) => <LocalRow key={s.id} s={s} />)
        )}
      </section>
      <section className="claude-col">
        <div className="claude-col-head">
          <h2 className="label-head">In the cloud</h2>
          <span className="muted small">{data.repo ? `claude/ branches on ${data.repo}, checked every 40 s` : 'claude/ branches on GitHub'}</span>
        </div>
        {data.cloud.length === 0 ? (
          <div className="claude-empty muted small">{data.cloudNote ?? `No claude/ branches on ${data.repo} yet. Cloud sessions push to one when they start committing.`}</div>
        ) : (
          data.cloud.map((b) => <CloudRow key={b.branch} b={b} />)
        )}
        {data.cloud.length > 0 && data.cloudNote && <div className="bad-text small">{data.cloudNote}</div>}
      </section>
    </div>
  );
}

function LocalRow({ s }: { s: LocalSession }) {
  return (
    <article className={`claude-row ${s.state}`}>
      <header>
        <ClaudeBadge state={s.state} />
        <span className="claude-title ellipsis" title={s.title}>
          {s.title}
        </span>
        <span className="spacer" />
        <span className="muted small nowrap">{agoTime(s.lastAt)}</span>
      </header>
      {s.lastAction && (
        <div className="claude-action">
          <span className="label-mini">{s.state === 'working' ? 'Now' : 'Last'}</span> {s.lastAction}
        </div>
      )}
      {s.lastPrompt && (
        <div className="claude-prompt muted small" title={s.lastPrompt}>
          You asked: “{s.lastPrompt}”
        </div>
      )}
      <div className="claude-meta muted small">
        {s.branch && <span className="chip">⎇ {s.branch}</span>}
        <span className="ellipsis" title={s.cwd}>
          {s.cwd}
        </span>
      </div>
    </article>
  );
}

function CloudRow({ b }: { b: CloudBranch }) {
  return (
    <article className={`claude-row ${b.state}`}>
      <header>
        <ClaudeBadge state={b.state} label={b.state === 'waiting' ? 'Pushed today' : undefined} />
        <a className="claude-title ellipsis" href={b.url} target="_blank" rel="noreferrer" title={b.branch}>
          {b.branch.replace(/^claude\//, '')}
        </a>
        <span className="spacer" />
        <span className="muted small nowrap">pushed {agoTime(b.date)}</span>
      </header>
      <div className="claude-action">
        <span className="label-mini">Last commit</span> {b.message}
      </div>
      <div className="claude-meta small">
        {b.pr && (
          <a className="chip pr" href={b.pr.url} target="_blank" rel="noreferrer">
            {b.pr.draft ? 'Draft PR' : 'PR'} #{b.pr.number}
          </a>
        )}
        {b.sessionUrl && (
          <a className="chip" href={b.sessionUrl} target="_blank" rel="noreferrer">
            Open the session ↗
          </a>
        )}
      </div>
    </article>
  );
}
