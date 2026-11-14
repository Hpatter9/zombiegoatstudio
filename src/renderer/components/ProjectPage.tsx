import { useState } from 'react';
import type { ProjectSummary } from '@shared/types';

const TABS = ['Overview', 'Backlog', 'Art', 'Log', 'Brief'] as const;
type Tab = (typeof TABS)[number];

const LATER: Record<Tab, string> = {
  Overview: 'STATUS.md, editable in place, and the latest three log entries. Arrives in milestone 2.',
  Backlog: 'Tasks grouped Now, Next and Later, with Send to Claude Code. Arrives in milestones 2 and 4.',
  Art: "This project's art requests and style guide. Arrives in milestone 5.",
  Log: 'Every log entry, newest first, and manual notes. Arrives in milestone 2.',
  Brief: 'CLAUDE.md, editable. Arrives in milestone 2.',
};

export function ProjectPage({ summary, onRemove }: { summary: ProjectSummary; onRemove(): void }) {
  const [tab, setTab] = useState<Tab>('Overview');
  const p = summary.project;
  return (
    <div className="page">
      <header className="page-head">
        <span className="dot big" style={{ background: p?.color ?? 'var(--muted)' }} />
        <h1>{p?.name ?? summary.path}</h1>
        <div className="spacer" />
        <button onClick={() => void window.studio.openFolder(summary.path)} disabled={!summary.found}>
          Open folder
        </button>
        <button className="danger" onClick={onRemove}>
          Remove from Studio
        </button>
      </header>
      <div className="path muted">{summary.path}</div>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="tab-body">
        {tab === 'Overview' && (
          <div className="overview-now">
            <h2>Now</h2>
            <p>{summary.nowLine ?? <span className="muted">Nothing under Now in STATUS.md.</span>}</p>
          </div>
        )}
        <p className="muted">{LATER[tab]}</p>
      </div>
    </div>
  );
}
