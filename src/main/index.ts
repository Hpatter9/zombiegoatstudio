// The Electron main process: the window, the settings, and every call that touches the machine.

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { CHANNELS, EVENTS } from '../shared/api';
import type { ProjectEdit, RegisterResult } from '../shared/types';
import { nameFromFolder, PROJECT_COLORS, readSummary, scaffoldProject } from './project';
import { samePath, SettingsStore } from './settings';
import { applyEdit, readProjectFiles } from './projectFiles';
import { TEMPLATES } from './templates';
import { ProjectWatcher } from './watcher';

app.setName('Zombie Goat Studio');
// Lets a test run point the app at its own settings folder.
if (process.env.ZGS_USER_DATA) app.setPath('userData', process.env.ZGS_USER_DATA);

const store = new SettingsStore(app.getPath('userData'));
let win: BrowserWindow | null = null;
const watcher = new ProjectWatcher((projectPath) => win?.webContents.send(EVENTS.projectChanged, projectPath));
const watchRegistered = () => watcher.sync(store.get().projects.map((p) => p.path));

/** The registered project with this path, or undefined. The renderer can only touch registered projects. */
function registered(projectPath: unknown): string | undefined {
  if (typeof projectPath !== 'string') return undefined;
  return store.get().projects.find((p) => samePath(p.path, projectPath))?.path;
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
    title: 'Zombie Goat Studio',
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

function registerIpc(): void {
  ipcMain.handle(CHANNELS.listProjects, async () => Promise.all(store.get().projects.map((p) => readSummary(p.path))));

  ipcMain.handle(CHANNELS.addProject, async (): Promise<RegisterResult> => {
    const folder = await pickFolder('Register a project folder');
    if (!folder) return { ok: false, error: 'cancelled', created: [] };
    if (!(await isDir(folder))) return { ok: false, error: 'That is not a folder.', created: [] };
    const s = store.get();
    if (s.projects.some((p) => samePath(p.path, folder)))
      return { ok: false, error: `${nameFromFolder(folder)} is already registered.`, created: [] };
    if (s.assetLibraries.some((l) => samePath(l.path, folder)))
      return { ok: false, error: 'That folder is registered as an asset library.', created: [] };
    const taken = (await Promise.all(s.projects.map((p) => readSummary(p.path)))).flatMap((x) => (x.project ? [x.project.id] : []));
    let created: string[];
    try {
      created = await scaffoldProject(folder, {
        templates: TEMPLATES,
        date: today(),
        color: PROJECT_COLORS[s.projects.length % PROJECT_COLORS.length],
        takenIds: taken,
      });
    } catch (e) {
      return { ok: false, error: `Couldn't create the Studio files: ${(e as Error).message}`, created: [] };
    }
    await store.update((st) => st.projects.push({ path: folder, addedAt: new Date().toISOString() }));
    watchRegistered();
    return { ok: true, created, summary: await readSummary(folder) };
  });

  ipcMain.handle(CHANNELS.removeProject, async (_e, projectPath: string) => {
    await store.update((s) => {
      s.projects = s.projects.filter((p) => !samePath(p.path, projectPath));
      s.today = s.today.filter((t) => !samePath(t.projectPath, projectPath));
    });
    watchRegistered();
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
    const known = [...s.projects.map((p) => p.path), ...s.assetLibraries.map((l) => l.path)];
    if (known.some((k) => samePath(k, folderPath))) await shell.openPath(folderPath);
  });

  ipcMain.handle(CHANNELS.readProjectFiles, async (_e, projectPath: string) => {
    const root = registered(projectPath);
    if (!root) throw new Error('That project is not registered.');
    return readProjectFiles(root);
  });

  ipcMain.handle(CHANNELS.editProject, async (_e, projectPath: string, edit: ProjectEdit) => {
    const root = registered(projectPath);
    if (!root) throw new Error('That project is not registered.');
    return applyEdit(root, edit, today());
  });
}

app.whenReady().then(async () => {
  await store.load();
  registerIpc();
  watchRegistered();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => void watcher.close());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
