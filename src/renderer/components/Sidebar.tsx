import type { AssetLibrary, ProjectSummary } from '@shared/types';
import { health, HEALTH_LABEL, type View } from '../ui';

interface Props {
  projects: ProjectSummary[];
  libraries: AssetLibrary[];
  view: View;
  onView(v: View): void;
  onAddProject(): void;
  onAddLibrary(): void;
  onRemoveLibrary(l: AssetLibrary): void;
  onPalette(): void;
  onGitHub(): void;
  onHelp(): void;
  todayLeft: number;
}

export function Sidebar({ projects, libraries, view, onView, onAddProject, onAddLibrary, onRemoveLibrary, onPalette, onGitHub, onHelp, todayLeft }: Props) {
  const is = (k: View['kind'], path?: string) => view.kind === k && (path === undefined || (view.kind === 'project' && view.path === path));
  return (
    <nav className="sidebar">
      <div className="brand">
        <span className="brand-mark">🐐</span>
        <span className="brand-name">
          <span>
            Zombie Goat <span className="muted">Studio</span>
          </span>
          <span className="version" title="App version">
            v{__APP_VERSION__}
          </span>
        </span>
      </div>
      <button className="search" onClick={onPalette}>
        <span>⌕</span>
        <span>Search projects and tabs…</span>
      </button>
      <div className="nav-group">
        <button className={`nav-item${is('home') ? ' active' : ''}`} onClick={() => onView({ kind: 'home' })}>
          <span className="nav-icon">⌂</span> Home
        </button>
        <button className={`nav-item${is('today') ? ' active' : ''}`} onClick={() => onView({ kind: 'today' })}>
          <span className="nav-icon">☀</span> <span className="label">Today</span>
          {todayLeft > 0 && <span className="nav-count">{todayLeft}</span>}
        </button>
        <button className={`nav-item${is('art') ? ' active' : ''}`} onClick={() => onView({ kind: 'art' })}>
          <span className="nav-icon">✎</span> Art queue
        </button>
      </div>

      <div className="nav-heading">Projects</div>
      <div className="nav-group">
        {projects.map((p) => {
          const h = health(p);
          return (
            <button
              key={p.path}
              className={`nav-item project${is('project', p.path) ? ' active' : ''}`}
              onClick={() => onView({ kind: 'project', path: p.path, tab: view.kind === 'project' ? view.tab : 'Overview' })}
              title={`${p.path}\n${HEALTH_LABEL[h]}`}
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

      <div className="nav-foot">
        <button className="nav-item" onClick={onGitHub}>
          <span className="nav-icon">⎇</span> GitHub account
        </button>
        <button className="nav-item" onClick={onHelp}>
          <span className="nav-icon">⌨</span> Keyboard shortcuts
        </button>
      </div>
    </nav>
  );
}
