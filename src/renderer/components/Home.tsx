import type { ProjectSummary } from '@shared/types';

interface Props {
  projects: ProjectSummary[] | null;
  onOpen(path: string): void;
  onAdd(): void;
}

export function Home({ projects, onOpen, onAdd }: Props) {
  if (projects === null) return <div className="page" />;
  return (
    <div className="page">
      <header className="page-head">
        <h1>Home</h1>
      </header>
      {projects.length === 0 ? (
        <div className="empty">
          <p>No projects yet. Register a project folder to start. Any of its Studio files that are missing are created from templates; files that already exist are left alone.</p>
          <button className="primary" onClick={onAdd}>
            Add project
          </button>
        </div>
      ) : (
        <div className="cards">
          {projects.map((p) => (
            <Card key={p.path} p={p} onOpen={() => onOpen(p.path)} />
          ))}
        </div>
      )}
    </div>
  );
}

function Card({ p, onOpen }: { p: ProjectSummary; onOpen(): void }) {
  const color = p.project?.color ?? 'var(--muted)';
  return (
    <div
      className="card"
      role="button"
      tabIndex={0}
      style={{ ['--accent' as string]: color }}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="card-head">
        <span className="dot" style={{ background: color }} />
        <span className="card-name">{p.project?.name ?? p.path}</span>
        {p.project && <span className="chip">{p.project.type}</span>}
        {p.runningSession && <span className="chip live">Claude Code running</span>}
      </div>
      {!p.found ? (
        <div className="card-problem">The folder is missing: {p.path}</div>
      ) : (
        <>
          <div className="card-now">{p.nowLine ?? <span className="muted">Nothing under Now in STATUS.md.</span>}</div>
          <dl className="card-facts">
            <dt>Next</dt>
            <dd>
              {p.nextTask ? (
                <>
                  <span className="task-id">{p.nextTask.id}</span> {p.nextTask.title}
                </>
              ) : (
                <span className="muted">No open tasks</span>
              )}
            </dd>
            <dt>Last log</dt>
            <dd>{p.lastLogDate ?? <span className="muted">None</span>}</dd>
            <dt>Art</dt>
            <dd>{p.openArt ? `${p.openArt} open request${p.openArt === 1 ? '' : 's'}` : <span className="muted">None open</span>}</dd>
          </dl>
          {p.problems.length > 0 && <div className="card-problem">{p.problems.join(' ')}</div>}
        </>
      )}
    </div>
  );
}
