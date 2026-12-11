// Every project's art requests in one place: what still needs drawing, what has been drawn and is waiting to go in.

import { useState } from 'react';
import type { ArtStatus } from '@shared/art';
import type { ProjectArtRequests, ProjectSummary } from '@shared/types';
import { nameOf, ProjectIcon } from '../ui';
import { ArtStatusPill, STATUS_LABEL } from './ArtTab';

type Filter = 'todo' | ArtStatus | 'all';

export function ArtQueue({
  projects,
  art,
  onOpen,
}: {
  projects: ProjectSummary[];
  art: Record<string, ProjectArtRequests> | null;
  onOpen: (projectPath: string, requestId?: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('todo');
  const [query, setQuery] = useState('');
  const keep = (s: ArtStatus) => (filter === 'all' ? true : filter === 'todo' ? s === 'open' || s === 'drawn' : s === filter);
  const q = query.trim().toLowerCase();
  const totals: Record<ArtStatus, number> = { open: 0, drawn: 0, hold: 0, done: 0, withdrawn: 0 };
  for (const a of Object.values(art ?? {})) for (const s of Object.keys(totals) as ArtStatus[]) totals[s] += a.counts[s];

  const rows = projects.map((p) => {
    const a = art?.[p.path];
    const items = (a?.requests ?? []).filter((r) => keep(r.status) && (!q || `${r.id} ${r.title} ${r.group ?? ''}`.toLowerCase().includes(q)));
    return { p, a, items };
  });

  return (
    <div className="page art-queue">
      <header className="page-head">
        <div>
          <h1>Art queue</h1>
          <p className="muted">Every art request across your projects, read from the request lists in each repo.</p>
        </div>
      </header>
      <div className="art-filters">
        <div className="segmented">
          <button className={filter === 'todo' ? 'on' : ''} onClick={() => setFilter('todo')}>
            To do {totals.open + totals.drawn}
          </button>
          {(['open', 'drawn', 'hold', 'done'] as ArtStatus[]).map((s) => (
            <button key={s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>
              {STATUS_LABEL[s]} {totals[s]}
            </button>
          ))}
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            All
          </button>
        </div>
        <input className="filter-input" placeholder="Find a request…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {art === null && <p className="muted">Reading each project’s request lists…</p>}
      {art &&
        rows.map(({ p, a, items }) => (
          <section key={p.path} className="art-queue-project">
            <header>
              <button className="art-queue-name" onClick={() => onOpen(p.path)}>
                <ProjectIcon p={p} size={22} />
                <span>{nameOf(p)}</span>
              </button>
              <span className="muted small">
                {a
                  ? a.requests.length
                    ? `${a.counts.open} open · ${a.counts.drawn} drawn · ${a.counts.done} done`
                    : 'No request list yet'
                  : 'Not read yet'}
              </span>
              {a?.problem && <span className="bad-text small">{a.problem}</span>}
            </header>
            {items.length > 0 ? (
              <ul className="art-queue-list">
                {items.map((r) => (
                  <li key={r.id}>
                    <button onClick={() => onOpen(p.path, r.id)}>
                      <span className="art-id">{r.id}</span>
                      <ArtStatusPill status={r.status} text={r.statusText} />
                      <span className="ellipsis">{r.title}</span>
                      {r.group && <span className="muted small ellipsis art-queue-group">{r.group}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              a?.requests.length ? <p className="muted small">Nothing {filter === 'todo' ? 'to do' : 'here'}.</p> : null
            )}
          </section>
        ))}
    </div>
  );
}
