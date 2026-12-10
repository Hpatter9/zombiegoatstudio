import { useState } from 'react';
import { parseLog } from '@shared/log';
import { parseStatus } from '@shared/status';
import { blockedLine } from '@shared/summary';
import type { ProjectFiles } from '@shared/types';
import { Md } from './Md';
import { Missing, type EditFn } from './ProjectPage';
import { LogEntryView } from './LogTab';

export function OverviewTab({ files, edit, onOpenLog }: { files: ProjectFiles; edit: EditFn; onOpenLog(): void }) {
  const status = files.status === null ? null : parseStatus(files.status);
  const entries = files.log === null ? [] : parseLog(files.log).slice(0, 3);
  return (
    <div className="overview">
      <section className="overview-status">
        {status === null ? (
          <Missing file=".studio/STATUS.md" />
        ) : (
          <>
            <div className="muted small">Last updated: {status.lastUpdated ?? 'never'}</div>
            {status.sections.map((s) => (
              <StatusSection key={s.name} name={s.name} body={s.body} edit={edit} />
            ))}
          </>
        )}
      </section>
      <section className="overview-log">
        <h2 className="label-head">Latest log</h2>
        {files.log === null ? (
          <Missing file=".studio/LOG.md" />
        ) : entries.length === 0 ? (
          <p className="muted">No entries yet.</p>
        ) : (
          entries.map((e, i) => <LogEntryView key={i} entry={e} />)
        )}
        {entries.length > 0 && (
          <button className="link" onClick={onOpenLog}>
            All entries
          </button>
        )}
      </section>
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
  return (
    <div className={`status-section${name.toLowerCase() === 'blocked' && blockedLine(`## Blocked\n${body}`) ? ' blocked' : ''}`}>
      <div className="section-head">
        <h2 className="label-head">{name}</h2>
        {draft === null && (
          <button className="link" onClick={() => setDraft(body)}>
            Edit
          </button>
        )}
      </div>
      {draft === null ? (
        <div onDoubleClick={() => setDraft(body)}>
          <Md text={body} empty="Nothing here." />
        </div>
      ) : (
        <div className="editor">
          <textarea
            autoFocus
            value={draft}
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
            <span className="muted small">Ctrl+Enter saves. Saving also sets Last updated to today.</span>
          </div>
        </div>
      )}
    </div>
  );
}
