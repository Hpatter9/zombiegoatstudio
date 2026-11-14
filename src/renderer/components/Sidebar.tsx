import type { AssetLibrary, ProjectSummary } from '@shared/types';

export type View = { kind: 'home' } | { kind: 'today' } | { kind: 'art' } | { kind: 'project'; path: string };

interface Props {
  projects: ProjectSummary[];
  libraries: AssetLibrary[];
  view: View;
  onView(v: View): void;
  onAddProject(): void;
  onAddLibrary(): void;
  onRemoveLibrary(l: AssetLibrary): void;
}

export function Sidebar({ projects, libraries, view, onView, onAddProject, onAddLibrary, onRemoveLibrary }: Props) {
  const is = (k: View['kind'], path?: string) => view.kind === k && (path === undefined || (view.kind === 'project' && view.path === path));
  return (
    <nav className="sidebar">
      <div className="brand">Zombie Goat Studio</div>
      <div className="nav-group">
        <button className={`nav-item${is('home') ? ' active' : ''}`} onClick={() => onView({ kind: 'home' })}>
          Home
        </button>
        <button className={`nav-item${is('today') ? ' active' : ''}`} onClick={() => onView({ kind: 'today' })}>
          Today
        </button>
        <button className={`nav-item${is('art') ? ' active' : ''}`} onClick={() => onView({ kind: 'art' })}>
          Art queue
        </button>
      </div>

      <div className="nav-heading">Projects</div>
      <div className="nav-group">
        {projects.map((p) => (
          <button
            key={p.path}
            className={`nav-item project${is('project', p.path) ? ' active' : ''}`}
            onClick={() => onView({ kind: 'project', path: p.path })}
            title={p.path}
          >
            <span className="dot" style={{ background: p.project?.color ?? 'var(--muted)' }} />
            <span className="label">{p.project?.name ?? p.path}</span>
            {!p.found && <span className="warn" title="Folder missing">!</span>}
          </button>
        ))}
        <button className="nav-add" onClick={onAddProject}>
          + Add project
        </button>
      </div>

      <div className="nav-heading">Asset libraries</div>
      <div className="nav-group">
        {libraries.map((l) => (
          <div key={l.path} className="nav-library" title={l.path}>
            <span className="label">{l.name}</span>
            <button className="icon" title="Remove library" onClick={() => onRemoveLibrary(l)}>
              ×
            </button>
          </div>
        ))}
        <button className="nav-add" onClick={onAddLibrary}>
          + Add library
        </button>
      </div>
    </nav>
  );
}
