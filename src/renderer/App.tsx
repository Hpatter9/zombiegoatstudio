import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AssetLibrary, CloudSessionRecord, ProjectArtRequests, ProjectInsight, ProjectSummary, RegisterResult } from '@shared/types';
import type { ProjectClaude } from '@shared/claude';
import type { TodayEntry } from '@shared/today';
import { TodayView } from './components/TodayView';
import { AddProject } from './components/AddProject';
import { Sidebar } from './components/Sidebar';
import { buildCommands, CommandPalette, ShortcutHelp } from './components/CommandPalette';
import { isTyping, nameOf, TABS, type Tab, type View } from './ui';
import { Home } from './components/Home';
import { ProjectPage } from './components/ProjectPage';
import { ArtQueue } from './components/ArtQueue';

export function App() {
  const [rawProjects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [insights, setInsights] = useState<Record<string, ProjectInsight>>({});
  const [art, setArt] = useState<Record<string, ProjectArtRequests> | null>(null);
  const [cloudSessions, setCloudSessions] = useState<CloudSessionRecord[]>([]);
  useEffect(() => {
    void window.studio.cloudSessions().then(setCloudSessions, () => undefined);
  }, []);
  // Each card with what its repo says about it (name, icon, commits) and its art requests still to do.
  const projects = useMemo(
    () =>
      rawProjects?.map((p) => {
        const a = art?.[p.path];
        return { ...p, ...(insights[p.path] ? { insight: insights[p.path] } : {}), ...(a ? { openArt: a.counts.open + a.counts.drawn } : {}) };
      }) ?? null,
    [rawProjects, insights, art],
  );
  const [libraries, setLibraries] = useState<AssetLibrary[]>([]);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [claude, setClaude] = useState<Record<string, ProjectClaude>>({});
  const [today, setToday] = useState<TodayEntry[] | null>(null);
  const [overlay, setOverlay] = useState<'palette' | 'help' | 'add' | 'github' | null>(null);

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

  // Global keys. Single letters only count when no text field has focus.
  const lastKey = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = isTyping(e.target);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOverlay((o) => (o === 'palette' ? null : 'palette'));
        return;
      }
      if (overlay) return;
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        const p = projects?.[Number(e.key) - 1];
        if (p) {
          e.preventDefault();
          setView({ kind: 'project', path: p.path, tab: 'Overview' });
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        setView((v) => (v.kind === 'project' ? { ...v, tab: TABS[Number(e.key) - 1] } : v));
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '?') {
        setOverlay('help');
        return;
      }
      const prev = lastKey.current;
      lastKey.current = { key: e.key.toLowerCase(), at: Date.now() };
      if (prev.key === 'g' && Date.now() - prev.at < 900) {
        if (e.key.toLowerCase() === 'h') setView({ kind: 'home' });
        if (e.key.toLowerCase() === 't') setView({ kind: 'today' });
        if (e.key.toLowerCase() === 'a') setView({ kind: 'art' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay, projects]);

  // What each repo says about its project: read now, when a project changes, and every minute (pull requests change
  // without a file changing). The main process caches it, so this is cheap.
  useEffect(() => {
    let alive = true;
    const load = () =>
      window.studio
        .insights()
        .then((i) => alive && setInsights(i))
        .catch(() => undefined);
    void load();
    const stop = window.studio.onProjectChanged(() => void load());
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 60_000);
    return () => {
      alive = false;
      stop();
      clearInterval(t);
    };
  }, [rawProjects?.length]);

  // Art requests, from the request lists in each repo: read like the insights above.
  useEffect(() => {
    let alive = true;
    const load = () =>
      window.studio
        .artRequests()
        .then((a) => alive && setArt(a))
        .catch(() => undefined);
    void load();
    const stop = window.studio.onProjectChanged(() => void load());
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 60_000);
    return () => {
      alive = false;
      stop();
      clearInterval(t);
    };
  }, [rawProjects?.length]);

  // Today: read now, when the list changes, and when any project's files change (a tick, a renamed task).
  useEffect(() => {
    let alive = true;
    const load = () =>
      window.studio
        .today()
        .then((t) => alive && setToday(t))
        .catch(() => undefined);
    void load();
    const stopA = window.studio.onTodayChanged(() => void load());
    const stopB = window.studio.onProjectChanged(() => void load());
    return () => {
      alive = false;
      stopA();
      stopB();
    };
  }, []);

  const toggleToday = useCallback(async (projectPath: string, taskId: string, on: boolean) => {
    try {
      setToday(on ? await window.studio.todayAdd(projectPath, taskId) : await window.studio.todayRemove(projectPath, taskId));
    } catch (e) {
      setNotice({ text: (e as Error).message, bad: true });
    }
  }, []);

  const open = (path: string, tab: Tab = 'Overview', task?: string) => setView({ kind: 'project', path, tab, task });

  // What Claude is doing: read now, when a project changes, and every 20 seconds.
  useEffect(() => {
    let alive = true;
    const load = () =>
      window.studio
        .claudeActivity()
        .then((a) => alive && setClaude(a))
        .catch(() => undefined);
    void load();
    const stopB = window.studio.onProjectChanged(() => void load());
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 20_000);
    return () => {
      alive = false;
      stopB();
      clearInterval(t);
    };
  }, [projects?.length]);

  const notify = useCallback((text: string, bad?: boolean) => setNotice({ text, bad }), []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const registered = async (r: RegisterResult) => {
    const name = r.summary?.project?.name ?? 'Project';
    const where = r.summary?.github ? ' on GitHub, in one commit' : '';
    setNotice({
      text: r.created.length
        ? `${name} registered. Added ${r.created.length} missing file${r.created.length === 1 ? '' : 's'}${where}: ${r.created.join(', ')}.`
        : `${name} registered. Every Studio file was already there, so nothing was changed.`,
    });
    await refresh();
    if (r.summary) setView({ kind: 'project', path: r.summary.path, tab: 'Overview' });
  };

  const addFolder = async () => {
    const r = await window.studio.addProject();
    if (!r.ok) {
      if (r.error !== 'cancelled') setNotice({ text: r.error ?? 'Could not register that folder.', bad: true });
      return;
    }
    await registered(r);
  };

  const addProject = () => setOverlay('add');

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
    const name = nameOf(p);
    if (!window.confirm(`Remove ${name} from Zombie Mafia Studios?\n\nIts folder and .studio files are left exactly as they are.`)) return;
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

  const commands = useMemo(
    () => buildCommands(projects ?? [], setView, { addProject, addLibrary: () => void addLibrary(), help: () => setOverlay('help') }),
    [projects],
  );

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
        onPalette={() => setOverlay('palette')}
        onGitHub={() => setOverlay('github')}
        onHelp={() => setOverlay('help')}
        todayLeft={(today ?? []).filter((e) => !e.task?.done).length}
      />
      <main className="main">
        {view.kind === 'home' && <Home projects={projects} claude={claude} today={today} onOpen={open} onToday={() => setView({ kind: 'today' })} onAdd={addProject} />}
        {view.kind === 'project' && current && (
          <ProjectPage
            summary={current}
            claude={claude[current.path]}
            tab={view.tab}
            focusTask={view.task}
            focusRequest={view.request}
            art={art?.[current.path]}
            sessions={cloudSessions}
            onSessions={setCloudSessions}
            today={today}
            onToggleToday={(id, on) => void toggleToday(current.path, id, on)}
            onTab={(tab) => setView({ kind: 'project', path: current.path, tab })}
            onRemove={() => removeProject(current)}
            onNotice={notify}
          />
        )}
        {view.kind === 'today' && <TodayView projects={projects ?? []} entries={today} onChange={setToday} onOpen={open} onNotice={notify} />}
        {view.kind === 'art' && <ArtQueue projects={projects ?? []} art={art} onOpen={(path, request) => setView({ kind: 'project', path, tab: 'Art', request })} />}
      </main>
      {overlay === 'palette' && <CommandPalette commands={commands} onClose={() => setOverlay(null)} />}
      {overlay === 'help' && <ShortcutHelp onClose={() => setOverlay(null)} />}
      {(overlay === 'add' || overlay === 'github') && (
        <AddProject
          start={overlay === 'github' ? 'github' : 'choose'}
          onClose={() => setOverlay(null)}
          onFolder={() => void addFolder()}
          onAdded={(r) => void registered(r)}
        />
      )}
      {notice && (
        <div className={`notice${notice.bad ? ' bad' : ''}`} role="status" onClick={() => setNotice(null)}>
          {notice.text}
        </div>
      )}
    </div>
  );
}

