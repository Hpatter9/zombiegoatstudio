import { useCallback, useEffect, useState } from 'react';
import type { AssetLibrary, ProjectSummary } from '@shared/types';
import { Sidebar, type View } from './components/Sidebar';
import { Home } from './components/Home';
import { ProjectPage } from './components/ProjectPage';
import { Placeholder } from './components/Placeholder';

export function App() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [libraries, setLibraries] = useState<AssetLibrary[]>([]);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  const refresh = useCallback(async () => {
    const [p, l] = await Promise.all([window.studio.listProjects(), window.studio.listLibraries()]);
    setProjects(p);
    setLibraries(l);
  }, []);

  useEffect(() => {
    void refresh();
    // Cards are read again when a project's files change on disk, and when the window comes back into focus
    // (which catches a folder that went missing or came back).
    const stop = window.studio.onProjectChanged(() => void refresh());
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  const notify = useCallback((text: string, bad?: boolean) => setNotice({ text, bad }), []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const addProject = async () => {
    const r = await window.studio.addProject();
    if (!r.ok) {
      if (r.error !== 'cancelled') setNotice({ text: r.error ?? 'Could not register that folder.', bad: true });
      return;
    }
    const name = r.summary?.project?.name ?? 'Project';
    setNotice({
      text: r.created.length
        ? `${name} registered. Created ${r.created.length} missing file${r.created.length === 1 ? '' : 's'}: ${r.created.join(', ')}.`
        : `${name} registered. Every Studio file was already there, so nothing was changed.`,
    });
    await refresh();
  };

  const addLibrary = async () => {
    const r = await window.studio.addLibrary();
    if (!r.ok) {
      if (r.error !== 'cancelled') setNotice({ text: r.error ?? 'Could not register that folder.', bad: true });
      return;
    }
    setNotice({ text: `${r.library?.name} added as a shared asset library.` });
    await refresh();
  };

  const removeProject = async (p: ProjectSummary) => {
    const name = p.project?.name ?? p.path;
    if (!window.confirm(`Remove ${name} from Zombie Goat Studio?\n\nIts folder and .studio files are left exactly as they are.`)) return;
    await window.studio.removeProject(p.path);
    setView({ kind: 'home' });
    await refresh();
  };

  const removeLibrary = async (l: AssetLibrary) => {
    if (!window.confirm(`Remove the asset library ${l.name}?\n\nIts files are not touched.`)) return;
    await window.studio.removeLibrary(l.path);
    await refresh();
  };

  const current = view.kind === 'project' ? projects?.find((p) => p.path === view.path) : undefined;

  return (
    <div className="app">
      <Sidebar
        projects={projects ?? []}
        libraries={libraries}
        view={view}
        onView={setView}
        onAddProject={addProject}
        onAddLibrary={addLibrary}
        onRemoveLibrary={removeLibrary}
      />
      <main className="main">
        {view.kind === 'home' && <Home projects={projects} onOpen={(path) => setView({ kind: 'project', path })} onAdd={addProject} />}
        {view.kind === 'project' && current && <ProjectPage summary={current} onRemove={() => removeProject(current)} onNotice={notify} />}
        {view.kind === 'today' && (
          <Placeholder title="Today" text="Tasks you pick for the day from any backlog will be listed here. This arrives in milestone 3." />
        )}
        {view.kind === 'art' && (
          <Placeholder
            title="Art queue"
            text="Every open art request across your projects, with the inbox of new images beside it. This arrives in milestone 5."
          />
        )}
      </main>
      {notice && (
        <div className={`notice${notice.bad ? ' bad' : ''}`} role="status" onClick={() => setNotice(null)}>
          {notice.text}
        </div>
      )}
    </div>
  );
}
