import type { AssetLibrary, ProjectSummary } from '@shared/types';
import { health, HEALTH_LABEL, Kbd, type View } from '../ui';

interface Props {
  projects: ProjectSummary[];
  libraries: AssetLibrary[];
  view: View;
  onView(v: View): void;
  onAddProject(): void;
  onAddLibrary(): void;
  onRemoveLibrary(l: AssetLibrary): void;
  onPalette(): void;
}

export function Sidebar({ projects, libraries, view, onView, onAddProject, onAddLibrary, onRemoveLibrary, onPalette }: Props) {
  const is = (k: View['kind'], path?: string) => view.kind === k && (path === undefined || (view.kind === 'project' && view.path === path));
  return (
    <nav className="sidebar">
      <div className="brand">
        <span className="brand-mark">🐐</span>
        <span>
          Zombie Goat <span className="muted">Studio</span>
        </span>
      </div>
      <button className="search" onClick={onPalette}>
        <span>Jump to…</span>
        <span className="spacer" />
        <Kbd>Ctrl</Kbd>
        <Kbd>K</Kbd>
      </button>
      <div className="nav-group">
        <button className={`nav-item${is('home') ? ' active' : ''}`} onClick={() => onView({ kind: 'home' })}>
          <span className="nav-icon">⌂</span> Home
        </button>
        <button className={`nav-item${is('today') ? ' active' : ''}`} onClick={() => onView({ kind: 'today' })}>
          <span className="nav-icon">☀</span> Today
        </button>
        <button className={`nav-item${is('art') ? ' active' : ''}`} onClick={() => onView({ kind: 'art' })}>
          <span className="nav-icon">✎</span> Art queue
        </button>
      </div>

      <div className="nav-heading">Projects</div>
      <div className="nav-group">
        {projects.map((p, i) => {
          const h = health(p);
          return (
            <button
              key={p.path}
              className={`nav-item project${is('project', p.path) ? ' active' : ''}`}
              onClick={() => onView({ kind: 'project', path: p.path, tab: view.kind === 'project' ? view.tab : 'Overview' })}
              title={`${p.path}\n${HEALTH_LABEL[h]}${i < 9 ? ` · Alt+${i + 1}` : ''}`}
            >
              <span className="dot" style={{ background: p.project?.color ?? 'var(--muted)' }} />
              <span className="label">{p.project?.name ?? p.path}</span>
              {!p.found ? (
                <span className="warn" title={p.problems[0] ?? 'Folder missing'}>
                  !
                </span>
              ) : (
                <>
                  {h === 'blocked' && <span className="nav-flag bad" title="Blocked" />}
                  {p.tasks.review > 0 && <span className="nav-flag live" title={`${p.tasks.review} ready for review`} />}
                  <span className="nav-count">{p.tasks.open || ''}</span>
                </>
              )}
            </button>
          );
        })}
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
