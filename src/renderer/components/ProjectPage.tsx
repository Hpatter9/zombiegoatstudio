import { useCallback, useEffect, useState } from 'react';
import type { ProjectEdit, ProjectFiles, ProjectSummary } from '@shared/types';
import { OverviewTab } from './OverviewTab';
import { BacklogTab } from './BacklogTab';
import { LogTab } from './LogTab';
import { BriefTab } from './BriefTab';

const TABS = ['Overview', 'Backlog', 'Art', 'Log', 'Brief'] as const;
type Tab = (typeof TABS)[number];

/** Applies an edit and reports whether it worked. Problems are shown as a notice. */
export type EditFn = (edit: ProjectEdit) => Promise<boolean>;

interface Props {
  summary: ProjectSummary;
  onRemove(): void;
  onNotice(text: string, bad?: boolean): void;
}

export function ProjectPage({ summary, onRemove, onNotice }: Props) {
  const [tab, setTab] = useState<Tab>('Overview');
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
      {summary.problems.length > 0 && <div className="card-problem page-problem">{summary.problems.join(' ')}</div>}
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="tab-body">
        {!summary.found ? (
          <p className="muted">The folder is missing, so there is nothing to show.</p>
        ) : files === null ? null : (
          <>
            {tab === 'Overview' && <OverviewTab files={files} edit={edit} onOpenLog={() => setTab('Log')} />}
            {tab === 'Backlog' && <BacklogTab text={files.backlog} edit={edit} />}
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
