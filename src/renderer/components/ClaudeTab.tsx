// What Claude is doing on this project in the cloud: the claude/ branches its sessions push to.

import type { CloudBranch, ProjectClaude } from '@shared/claude';
import { agoTime, ClaudeBadge } from '../ui';

export function ClaudeTab({ data }: { data: ProjectClaude | undefined }) {
  if (!data) return <p className="muted">Looking for Claude sessions…</p>;
  return (
    <div className="claude-cols one">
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
