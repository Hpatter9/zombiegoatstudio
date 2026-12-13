// The Electron main process: the window, the settings, and every call that touches the machine.

import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, safeStorage, shell } from 'electron';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { CHANNELS, EVENTS } from '../shared/api';
import type { AppSettings, ClaudeSetup, CloudSessionRecord, ProjectArtImages, ProjectArtRequests, ProjectInsight, GitHubRepoChoice, GitHubStatus, ProjectEdit, ProjectSummary, RegisteredProject, RegisterResult } from '../shared/types';
import { GitHubClient, GitHubError, parseRepoRef } from './github';
import { nameFromFolder, PROJECT_COLORS, readSummaryFrom, scaffoldProject, starterFiles } from './project';
import { applyEditTo, readFilesFrom } from './projectFiles';
import { GitHubSource, githubKey, LocalSource, type ProjectSource } from './source';
import { samePath, SettingsStore } from './settings';
import { TEMPLATES } from './templates';
import { ProjectWatcher } from './watcher';
import { claudeActivity, clearCloudCache, remoteOf } from './claudeActivity';
import { FolderReader, GitHubReader, InsightCache, readInsight, type RepoReader } from './insight';
import { readArtRequests, readGameArt } from './art';
import { checkSetup, findClaude, launchFolder, messageCloudSession, startCloudSession } from './claudeCli';
import { promptTitle } from '../shared/prompts';
import { IMAGE } from '../shared/art';
import { readProjectJson } from '../shared/summary';
import { addToday, moveToday, removeToday, resolveToday, withoutDone, type TodayEntry } from '../shared/today';

app.setName('Zombie Mafia Studios');
// Lets a test run point the app at its own settings folder.
if (process.env.ZGS_USER_DATA) app.setPath('userData', process.env.ZGS_USER_DATA);
else useOldSettings();

/**
 * The app was called Zombie Goat Studio until 0.6.1. If its settings folder holds the settings (projects, Today, the
 * GitHub sign-in and the key that protects it), keep using that folder, so nothing has to be set up again. It isn't
 * moved: the key that protects the GitHub token lives in it, and moving it while the app runs could lose that.
 */
function useOldSettings(): void {
  const now = app.getPath('userData');
  const old = path.join(path.dirname(now), 'Zombie Goat Studio');
  if (!existsSync(path.join(now, 'settings.json')) && existsSync(path.join(old, 'settings.json'))) app.setPath('userData', old);
}

const store = new SettingsStore(app.getPath('userData'));
let win: BrowserWindow | null = null;
const insightCache = new InsightCache();
const artRequestCache = new InsightCache<ProjectArtRequests>();
const artImageCache = new InsightCache<ProjectArtImages>(10 * 60_000);
/** Forgets everything read from a project's repo. */
function dropRepoCaches(projectPath: string): void {
  insightCache.drop(projectPath);
  artRequestCache.drop(projectPath);
  artImageCache.drop(projectPath);
}
const watcher = new ProjectWatcher((projectPath) => {
  dropRepoCaches(projectPath);
  win?.webContents.send(EVENTS.projectChanged, projectPath);
});
// Only folders are watched; GitHub projects are polled (see pollGitHub).
const watchRegistered = () => watcher.sync(store.get().projects.filter((p) => !p.github).map((p) => p.path));
const notifyChanged = (key: string) => win?.webContents.send(EVENTS.projectChanged, key);

/** The registered project with this key, or undefined. The renderer can only touch registered projects. */
function registered(projectPath: unknown): RegisteredProject | undefined {
  if (typeof projectPath !== 'string') return undefined;
  return store.get().projects.find((p) => samePath(p.path, projectPath));
}

// GitHub: the token comes from the app's settings (encrypted by the OS) or, failing that, the GitHub CLI.
let client: GitHubClient | null = null;
let clientVia: GitHubStatus['via'];
let clientLoaded = false;

function ghCliToken(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('gh', ['auth', 'token'], { timeout: 5000, windowsHide: true }, (err, out) => resolve(err ? null : out.trim() || null));
  });
}

function storedToken(): string | null {
  const t = store.get().githubToken;
  if (!t) return null;
  try {
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(t, 'base64')) : null;
  } catch {
    return null;
  }
}

async function getClient(): Promise<GitHubClient | null> {
  if (clientLoaded) return client;
  clientLoaded = true;
  const saved = process.env.ZGS_GITHUB_TOKEN || storedToken();
  if (saved) {
    client = new GitHubClient(saved);
    clientVia = 'app';
  } else {
    const cli = await ghCliToken();
    client = cli ? new GitHubClient(cli) : null;
    clientVia = cli ? 'gh-cli' : undefined;
  }
  return client;
}

async function sourceFor(p: RegisteredProject): Promise<ProjectSource> {
  return p.github ? new GitHubSource(p.github, await getClient()) : new LocalSource(p.path);
}

async function summaryOf(p: RegisteredProject): Promise<ProjectSummary> {
  if (!p.github) return readSummaryFrom(new LocalSource(p.path), nameFromFolder(p.path));
  const s = await readSummaryFrom(await sourceFor(p), p.github.repo);
  s.github = { ...p.github, url: `https://github.com/${p.github.owner}/${p.github.repo}` };
  return s;
}

/** A small image for the app from an icon file: PNG and JPEG shrunk to 128 px, SVG and ICO passed through if small. */
function makeIcon(bytes: Buffer, ext: string): string | null {
  if (ext === 'svg') return bytes.length < 400_000 ? `data:image/svg+xml;base64,${bytes.toString('base64')}` : null;
  const img = nativeImage.createFromBuffer(bytes);
  if (!img.isEmpty()) {
    const { width, height } = img.getSize();
    const big = Math.max(width, height) > 128;
    return (big ? img.resize(width >= height ? { width: 128, quality: 'best' } : { height: 128, quality: 'best' }) : img).toDataURL();
  }
  if (ext === 'ico' && bytes.length < 400_000) return `data:image/x-icon;base64,${bytes.toString('base64')}`;
  return null;
}

async function readerFor(p: RegisteredProject): Promise<RepoReader | null> {
  const client = await getClient();
  if (!p.github) return new FolderReader(p.path, await remoteOf(p.path), client);
  if (!client) return null;
  const src = (await sourceFor(p)) as GitHubSource;
  return new GitHubReader(client, p.github.owner, p.github.repo, p.github.branch, () => src.headSha());
}

/** A project's project.json, or null if it is missing or broken (the card says so). */
async function projectJsonOf(p: RegisteredProject) {
  const base = p.github ? p.github.repo : path.basename(p.path);
  const text = await (await sourceFor(p)).read('.studio/project.json').catch(() => null);
  try {
    return text ? readProjectJson(JSON.parse(text), nameFromFolder(base)) : null;
  } catch {
    return null;
  }
}

/** What the repo says about one project, cached until it changes. */
async function insightOf(p: RegisteredProject): Promise<ProjectInsight | null> {
  const reader = await readerFor(p);
  if (!reader) return null;
  const base = p.github ? p.github.repo : path.basename(p.path);
  return insightCache.get(p.path, reader, async () => readInsight(reader, await projectJsonOf(p), base, makeIcon));
}

async function artRequestsOf(p: RegisteredProject): Promise<ProjectArtRequests | null> {
  const reader = await readerFor(p);
  if (!reader) return null;
  return artRequestCache.get(p.path, reader, async () => readArtRequests(reader, await projectJsonOf(p)));
}

async function artImagesOf(p: RegisteredProject): Promise<ProjectArtImages | null> {
  const reader = await readerFor(p);
  if (!reader) return null;
  return artImageCache.get(p.path, reader, () => readGameArt(reader));
}

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp' };

/**
 * Serves a project's images to the window as studio-art://image/?p=<project>&f=<path in the repo>. Only images, only in
 * registered projects. GitHub images are kept on disk by blob sha, so each is downloaded once.
 */
async function serveArt(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const p = registered(url.searchParams.get('p'));
  const rel = url.searchParams.get('f') ?? '';
  if (!p || !IMAGE.test(rel) || rel.split('/').includes('..')) return new Response('Not found', { status: 404 });
  const type = IMAGE_TYPES[rel.slice(rel.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Cache-Control': 'max-age=600' };
  try {
    const reader = await readerFor(p);
    if (!reader) return new Response('Connect GitHub to see this image.', { status: 404 });
    const key = await reader.contentKey(rel).catch(() => null);
    const cacheFile = key && /^[0-9a-f]{40}$/.test(key) ? path.join(app.getPath('userData'), 'art-cache', key) : null;
    if (cacheFile) {
      const hit = await fs.readFile(cacheFile).catch(() => null);
      if (hit) return new Response(hit, { headers });
    }
    const bytes = await reader.image(rel);
    if (!bytes) return new Response('Not found', { status: 404 });
    if (cacheFile) {
      await fs.mkdir(path.dirname(cacheFile), { recursive: true });
      await fs.writeFile(cacheFile, bytes).catch(() => undefined);
    }
    return new Response(bytes, { headers });
  } catch (e) {
    return new Response((e as Error).message, { status: 502 });
  }
}

/** Asks GitHub whether any GitHub project's branch moved, and reloads the ones that did. */
async function pollGitHub(): Promise<void> {
  if (!win || !win.isFocused()) return;
  for (const p of store.get().projects.filter((x) => x.github)) {
    try {
      if (await ((await sourceFor(p)) as GitHubSource).refresh(true)) notifyChanged(p.path);
    } catch {
      // Offline or the token went bad; the card says so on the next full read.
    }
  }
}

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function createWindow(): void {
  const ws = store.get().window;
  win = new BrowserWindow({
    x: ws.x,
    y: ws.y,
    width: ws.width,
    height: ws.height,
    minWidth: 900,
    minHeight: 560,
    show: false,
    title: 'Zombie Mafia Studios',
    backgroundColor: '#14161b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (ws.maximized) win.maximize();
  win.once('ready-to-show', () => win?.show());

  const saveBounds = () => {
    if (!win) return;
    const maximized = win.isMaximized();
    const b = maximized ? win.getNormalBounds() : win.getBounds();
    void store.update((s) => {
      s.window = { x: b.x, y: b.y, width: b.width, height: b.height, maximized };
    });
  };
  win.on('close', saveBounds);
  win.on('closed', () => (win = null));

  // Links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

async function pickFolder(title: string): Promise<string | null> {
  // A test run can supply the folder instead of the picker.
  const queued = process.env.ZGS_PICK_QUEUE;
  if (queued) {
    const [first, ...rest] = queued.split(path.delimiter);
    process.env.ZGS_PICK_QUEUE = rest.join(path.delimiter);
    return first || null;
  }
  const opts = { title, properties: ['openDirectory'] as Array<'openDirectory'> };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0];
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

/** Today, with each task read from its project's backlog. Each project's backlog is read once. */
async function todayEntries(): Promise<TodayEntry[]> {
  const items = store.get().today;
  const backlogs = new Map<string, string | null | Error>();
  await Promise.all(
    [...new Set(items.map((t) => t.projectPath))].map(async (key) => {
      const p = registered(key);
      if (!p) return;
      try {
        backlogs.set(key, await (await sourceFor(p)).read('.studio/BACKLOG.md'));
      } catch (e) {
        backlogs.set(key, e instanceof Error ? e : new Error(String(e)));
      }
    }),
  );
  return resolveToday(items, backlogs);
}

/** Saves a new Today list, tells the window, and gives back the list as it now is. */
async function changeToday(change: (items: AppSettings['today']) => AppSettings['today']): Promise<TodayEntry[]> {
  await store.update((s) => {
    s.today = change(s.today);
  });
  win?.webContents.send(EVENTS.todayChanged);
  return todayEntries();
}

async function takenIds(): Promise<string[]> {
  return (await Promise.all(store.get().projects.map(summaryOf))).flatMap((x) => (x.project ? [x.project.id] : []));
}

function registerIpc(): void {
  ipcMain.handle(CHANNELS.listProjects, async () => Promise.all(store.get().projects.map(summaryOf)));

  ipcMain.handle(CHANNELS.addProject, async (): Promise<RegisterResult> => {
    const folder = await pickFolder('Register a project folder');
    if (!folder) return { ok: false, error: 'cancelled', created: [] };
    if (!(await isDir(folder))) return { ok: false, error: 'That is not a folder.', created: [] };
    const s = store.get();
    if (s.projects.some((p) => samePath(p.path, folder)))
      return { ok: false, error: `${nameFromFolder(folder)} is already registered.`, created: [] };
    if (s.assetLibraries.some((l) => samePath(l.path, folder)))
      return { ok: false, error: 'That folder is registered as an asset library.', created: [] };
    const taken = await takenIds();
    let created: string[];
    // A new project.json gets the repo's own name and type, not the folder name.
    const found = await readInsight(new FolderReader(folder, null, null), null, path.basename(folder), () => null).catch(() => null);
    try {
      created = await scaffoldProject(folder, {
        templates: TEMPLATES,
        date: today(),
        color: PROJECT_COLORS[s.projects.length % PROJECT_COLORS.length],
        takenIds: taken,
        name: found?.name,
        type: found?.type,
      });
    } catch (e) {
      return { ok: false, error: `Couldn't create the Studio files: ${(e as Error).message}`, created: [] };
    }
    await store.update((st) => st.projects.push({ path: folder, addedAt: new Date().toISOString() }));
    watchRegistered();
    return { ok: true, created, summary: await summaryOf({ path: folder, addedAt: '' }) };
  });

  ipcMain.handle(CHANNELS.removeProject, async (_e, projectPath: string) => {
    await store.update((s) => {
      s.projects = s.projects.filter((p) => !samePath(p.path, projectPath));
      s.today = s.today.filter((t) => !samePath(t.projectPath, projectPath));
    });
    watchRegistered();
    win?.webContents.send(EVENTS.todayChanged);
  });

  ipcMain.handle(CHANNELS.today, () => todayEntries());
  ipcMain.handle(CHANNELS.refreshInsight, async (_e, projectPath: string) => {
    const p = registered(projectPath);
    if (!p) return;
    dropRepoCaches(p.path);
    if (p.github) await ((await sourceFor(p)) as GitHubSource).refresh(true).catch(() => undefined);
    notifyChanged(p.path);
  });
  ipcMain.handle(CHANNELS.artRequests, async () => {
    const out: Record<string, ProjectArtRequests> = {};
    await Promise.all(
      store.get().projects.map(async (p) => {
        const r = await artRequestsOf(p).catch((e: Error) => ({ requests: [], files: [], counts: { open: 0, hold: 0, drawn: 0, done: 0, withdrawn: 0 }, problem: e.message }));
        if (r) out[p.path] = r;
      }),
    );
    return out;
  });
  ipcMain.handle(CHANNELS.artImages, async (_e, projectPath: string) => {
    const p = registered(projectPath);
    if (!p) throw new Error('That project is not registered.');
    return artImagesOf(p);
  });
  ipcMain.handle(CHANNELS.insights, async () => {
    const out: Record<string, ProjectInsight> = {};
    await Promise.all(
      store.get().projects.map(async (p) => {
        const i = await insightOf(p).catch(() => null);
        if (i) out[p.path] = i;
      }),
    );
    return out;
  });
  ipcMain.handle(CHANNELS.todayAdd, async (_e, projectPath: string, taskId: string) => {
    const p = registered(projectPath);
    if (!p || typeof taskId !== 'string' || !/^T-\d+$/.test(taskId)) throw new Error('That task is not in a registered project.');
    return changeToday((l) => addToday(l, p.path, taskId, new Date().toISOString(), samePath));
  });
  ipcMain.handle(CHANNELS.todayRemove, async (_e, projectPath: string, taskId: string) =>
    changeToday((l) => removeToday(l, String(projectPath), String(taskId), samePath)),
  );
  ipcMain.handle(CHANNELS.todayMove, async (_e, projectPath: string, taskId: string, delta: number) =>
    changeToday((l) => moveToday(l, String(projectPath), String(taskId), delta < 0 ? -1 : 1, samePath)),
  );
  ipcMain.handle(CHANNELS.todayClear, async (_e, which: 'done' | 'all') => {
    if (which === 'all') return changeToday(() => []);
    const keep = withoutDone(await todayEntries());
    return changeToday(() => keep);
  });

  ipcMain.handle(CHANNELS.listLibraries, async () => store.get().assetLibraries);

  ipcMain.handle(CHANNELS.addLibrary, async () => {
    const folder = await pickFolder('Register a shared asset library');
    if (!folder) return { ok: false, error: 'cancelled' };
    if (!(await isDir(folder))) return { ok: false, error: 'That is not a folder.' };
    const s = store.get();
    if (s.assetLibraries.some((l) => samePath(l.path, folder))) return { ok: false, error: 'That library is already registered.' };
    if (s.projects.some((p) => samePath(p.path, folder))) return { ok: false, error: 'That folder is registered as a project.' };
    const library = { path: folder, name: path.basename(folder), addedAt: new Date().toISOString() };
    await store.update((st) => st.assetLibraries.push(library));
    return { ok: true, library };
  });

  ipcMain.handle(CHANNELS.removeLibrary, async (_e, libraryPath: string) => {
    await store.update((s) => {
      s.assetLibraries = s.assetLibraries.filter((l) => !samePath(l.path, libraryPath));
    });
  });

  ipcMain.handle(CHANNELS.openFolder, async (_e, folderPath: string) => {
    // Only folders the app knows about can be opened.
    const s = store.get();
    const known = [...s.projects.filter((p) => !p.github).map((p) => p.path), ...s.assetLibraries.map((l) => l.path)];
    if (known.some((k) => samePath(k, folderPath))) await shell.openPath(folderPath);
  });

  ipcMain.handle(CHANNELS.readProjectFiles, async (_e, projectPath: string) => {
    const p = registered(projectPath);
    if (!p) throw new Error('That project is not registered.');
    try {
      return await readFilesFrom(await sourceFor(p));
    } catch (e) {
      throw new Error(e instanceof GitHubError ? `GitHub: ${e.message}` : (e as Error).message);
    }
  });

  ipcMain.handle(CHANNELS.editProject, async (_e, projectPath: string, edit: ProjectEdit) => {
    const p = registered(projectPath);
    if (!p) throw new Error('That project is not registered.');
    const { changed, ...r } = await applyEditTo(await sourceFor(p), edit, today());
    if (changed && edit.kind === 'setDetails') dropRepoCaches(p.path);
    // Folders tell the app through the watcher; a GitHub commit has to be announced here.
    if (changed && p.github) notifyChanged(p.path);
    return r;
  });

  ipcMain.handle(CHANNELS.claudeActivity, async () => claudeActivity(store.get().projects, await getClient()));

  ipcMain.handle(CHANNELS.claudeSetup, async (): Promise<ClaudeSetup> => checkSetup(store.get().claudePath));
  ipcMain.handle(CHANNELS.claudeChoosePath, async (_e, clear?: boolean): Promise<ClaudeSetup | null> => {
    if (clear) {
      await store.update((s) => delete s.claudePath);
      return checkSetup();
    }
    const opts: Electron.OpenDialogOptions = {
      title: 'Where is Claude Code (claude.exe)?',
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'Claude Code', extensions: ['exe', 'cmd'] }] : [],
    };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return null;
    const chosen = r.filePaths[0];
    await store.update((s) => (s.claudePath = chosen));
    return checkSetup(chosen);
  });
  ipcMain.handle(CHANNELS.cloudSessions, async () => store.get().cloudSessions);
  ipcMain.handle(CHANNELS.cloudStart, async (_e, projectPath: string, prompt: string, from?: { taskId?: string; requestId?: string }) => {
    const p = registered(projectPath);
    if (!p) throw new Error('That project is not registered.');
    const setup = await checkSetup(store.get().claudePath);
    if (setup.problem || !setup.path) throw new Error(setup.problem ?? 'Claude Code isn’t ready.');
    let cwd = p.path;
    if (p.github) {
      const c = await getClient();
      // ZGS_GIT_BASE lets a test run point git at a stand-in for github.com.
      const base = process.env.ZGS_GIT_BASE || 'https://github.com';
      const remote = `${base}/${p.github.owner}/${p.github.repo}.git`;
      cwd = await launchFolder(path.join(app.getPath('userData'), 'launch'), p.github.owner, p.github.repo, p.github.branch, c?.accessToken ?? null, remote);
    }
    const s = await startCloudSession(setup.path, cwd, String(prompt));
    const record: CloudSessionRecord = {
      id: s.id,
      url: s.url,
      projectPath: p.path,
      title: promptTitle(String(prompt)),
      startedAt: new Date().toISOString(),
      ...(typeof from?.taskId === 'string' ? { taskId: from.taskId } : {}),
      ...(typeof from?.requestId === 'string' ? { requestId: from.requestId } : {}),
      messages: [{ at: new Date().toISOString(), text: String(prompt).trim() }],
    };
    await store.update((st) => (st.cloudSessions = [record, ...st.cloudSessions.filter((x) => x.id !== record.id)].slice(0, 200)));
    return record;
  });
  ipcMain.handle(CHANNELS.cloudSend, async (_e, sessionId: string, message: string) => {
    const rec = store.get().cloudSessions.find((x) => x.id === sessionId);
    if (!rec) throw new Error('The app didn’t start that session, so it can’t message it.');
    const exe = await findClaude(store.get().claudePath);
    if (!exe) throw new Error('Claude Code isn’t installed on this PC (or the app can’t find it).');
    await messageCloudSession(exe, app.getPath('userData'), sessionId, String(message));
    await store.update((st) => {
      const r = st.cloudSessions.find((x) => x.id === sessionId);
      r?.messages.push({ at: new Date().toISOString(), text: String(message).trim() });
    });
    return store.get().cloudSessions;
  });
  ipcMain.handle(CHANNELS.cloudForget, async (_e, sessionId: string) => {
    await store.update((st) => (st.cloudSessions = st.cloudSessions.filter((x) => x.id !== sessionId)));
    return store.get().cloudSessions;
  });

  ipcMain.handle(CHANNELS.githubStatus, async (): Promise<GitHubStatus> => {
    const c = await getClient();
    if (!c) return { connected: false };
    try {
      return { connected: true, login: await c.login(), via: clientVia };
    } catch (e) {
      return { connected: false, via: clientVia, error: (e as Error).message };
    }
  });

  ipcMain.handle(CHANNELS.githubConnect, async (_e, token: string): Promise<GitHubStatus> => {
    const t = typeof token === 'string' ? token.trim() : '';
    if (!t) return { connected: false, error: 'Paste a token first.' };
    const c = new GitHubClient(t);
    let login: string;
    try {
      login = await c.login();
    } catch (e) {
      return { connected: false, error: (e as Error).message };
    }
    client = c;
    clientVia = 'app';
    clientLoaded = true;
    clearCloudCache();
    // Never written to disk in plain text: without the OS key store the token lasts until the app closes.
    if (!safeStorage.isEncryptionAvailable())
      return { connected: true, login, via: 'app', note: "This computer can't encrypt the token, so it is kept only until the app closes." };
    await store.update((s) => {
      s.githubToken = safeStorage.encryptString(t).toString('base64');
    });
    return { connected: true, login, via: 'app' };
  });

  ipcMain.handle(CHANNELS.githubDisconnect, async () => {
    await store.update((s) => {
      delete s.githubToken;
    });
    client = null;
    clientVia = undefined;
    clientLoaded = false;
    clearCloudCache();
  });

  ipcMain.handle(CHANNELS.githubListRepos, async (): Promise<GitHubRepoChoice[]> => {
    const c = await getClient();
    if (!c) throw new Error('GitHub is not connected.');
    const added = new Set(store.get().projects.filter((p) => p.github).map((p) => p.path));
    return (await c.listRepos()).map((r) => ({
      fullName: r.fullName,
      owner: r.owner,
      repo: r.repo,
      defaultBranch: r.defaultBranch,
      private: r.private,
      pushedAt: r.pushedAt,
      description: r.description,
      added: added.has(githubKey(r.owner, r.repo)),
    }));
  });

  ipcMain.handle(CHANNELS.addGithubProject, async (_e, input: string, branchWanted?: string): Promise<RegisterResult> => {
    const c = await getClient();
    if (!c) return { ok: false, error: 'GitHub is not connected.', created: [] };
    const ref = parseRepoRef(String(input ?? ''));
    if (!ref) return { ok: false, error: 'Give the repo as owner/name or its github.com link.', created: [] };
    const key = githubKey(ref.owner, ref.repo);
    if (registered(key)) return { ok: false, error: `${ref.owner}/${ref.repo} is already registered.`, created: [] };
    let info;
    try {
      info = await c.repo(ref.owner, ref.repo);
    } catch (e) {
      const status = (e as GitHubError).status;
      return { ok: false, error: status === 404 ? `Can't see ${ref.owner}/${ref.repo}. Check the name, and that the token can read it.` : (e as Error).message, created: [] };
    }
    const github = { owner: info.owner, repo: info.repo, branch: branchWanted?.trim() || info.defaultBranch };
    const src = new GitHubSource(github, c);
    const problem = await src.check();
    if (problem) return { ok: false, error: problem, created: [] };
    // Like a folder: add any Studio files the repo is missing, never touching ones it has. On GitHub that's one commit.
    let created: string[] = [];
    try {
      const existing = await src.read('.studio/project.json', { fresh: true });
      let name = nameFromFolder(info.repo);
      if (existing) {
        try {
          name = JSON.parse(existing).name || name;
        } catch {
          // A broken project.json is left as it is; the card reports it.
        }
      }
      let type: ProjectInsight['type'] | undefined;
      if (!existing) {
        const reader = new GitHubReader(c, github.owner, github.repo, github.branch, () => src.headSha());
        const found = await readInsight(reader, null, info.repo, () => null).catch(() => null);
        if (found) ({ name, type } = found);
      }
      const files = starterFiles(
        { templates: TEMPLATES, date: today(), color: PROJECT_COLORS[store.get().projects.length % PROJECT_COLORS.length], takenIds: await takenIds(), type },
        name,
      );
      created = await src.createMissing(files, 'Add Zombie Mafia Studios files');
    } catch (e) {
      return { ok: false, error: `Couldn't add the Studio files on GitHub: ${(e as Error).message}`, created: [] };
    }
    const entry: RegisteredProject = { path: key, addedAt: new Date().toISOString(), github };
    await store.update((s) => s.projects.push(entry));
    return { ok: true, created, summary: await summaryOf(entry) };
  });
}

// Must be said before the app is ready: studio-art:// behaves like a web origin, so <img> can load from it.
protocol.registerSchemesAsPrivileged([{ scheme: 'studio-art', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

app.whenReady().then(async () => {
  await store.load();
  protocol.handle('studio-art', serveArt);
  registerIpc();
  watchRegistered();
  createWindow();
  setInterval(() => void pollGitHub(), 45_000);
  win?.on('focus', () => void pollGitHub());
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => void watcher.close());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
