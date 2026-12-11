// The typed bridge: the only way the renderer reaches the main process.
import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, EVENTS, type StudioApi } from '../shared/api';

const api: StudioApi = {
  listProjects: () => ipcRenderer.invoke(CHANNELS.listProjects),
  addProject: () => ipcRenderer.invoke(CHANNELS.addProject),
  removeProject: (p) => ipcRenderer.invoke(CHANNELS.removeProject, p),
  listLibraries: () => ipcRenderer.invoke(CHANNELS.listLibraries),
  addLibrary: () => ipcRenderer.invoke(CHANNELS.addLibrary),
  removeLibrary: (p) => ipcRenderer.invoke(CHANNELS.removeLibrary, p),
  openFolder: (p) => ipcRenderer.invoke(CHANNELS.openFolder, p),
  readProjectFiles: (p) => ipcRenderer.invoke(CHANNELS.readProjectFiles, p),
  editProject: (p, edit) => ipcRenderer.invoke(CHANNELS.editProject, p, edit),
  githubStatus: () => ipcRenderer.invoke(CHANNELS.githubStatus),
  githubConnect: (token) => ipcRenderer.invoke(CHANNELS.githubConnect, token),
  githubDisconnect: () => ipcRenderer.invoke(CHANNELS.githubDisconnect),
  githubListRepos: () => ipcRenderer.invoke(CHANNELS.githubListRepos),
  addGithubProject: (repo, branch) => ipcRenderer.invoke(CHANNELS.addGithubProject, repo, branch),
  claudeActivity: () => ipcRenderer.invoke(CHANNELS.claudeActivity),
  insights: () => ipcRenderer.invoke(CHANNELS.insights),
  artRequests: () => ipcRenderer.invoke(CHANNELS.artRequests),
  claudeSetup: () => ipcRenderer.invoke(CHANNELS.claudeSetup),
  claudeChoosePath: (clear) => ipcRenderer.invoke(CHANNELS.claudeChoosePath, clear),
  cloudSessions: () => ipcRenderer.invoke(CHANNELS.cloudSessions),
  cloudStart: (p, prompt, from) => ipcRenderer.invoke(CHANNELS.cloudStart, p, prompt, from),
  cloudSend: (id, m) => ipcRenderer.invoke(CHANNELS.cloudSend, id, m),
  cloudForget: (id) => ipcRenderer.invoke(CHANNELS.cloudForget, id),
  artImages: (p) => ipcRenderer.invoke(CHANNELS.artImages, p),
  refreshInsight: (p) => ipcRenderer.invoke(CHANNELS.refreshInsight, p),
  today: () => ipcRenderer.invoke(CHANNELS.today),
  todayAdd: (p, id) => ipcRenderer.invoke(CHANNELS.todayAdd, p, id),
  todayRemove: (p, id) => ipcRenderer.invoke(CHANNELS.todayRemove, p, id),
  todayMove: (p, id, delta) => ipcRenderer.invoke(CHANNELS.todayMove, p, id, delta),
  todayClear: (which) => ipcRenderer.invoke(CHANNELS.todayClear, which),
  onTodayChanged: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(EVENTS.todayChanged, handler);
    return () => ipcRenderer.removeListener(EVENTS.todayChanged, handler);
  },
  onProjectChanged: (listener) => {
    const handler = (_e: unknown, projectPath: string) => listener(projectPath);
    ipcRenderer.on(EVENTS.projectChanged, handler);
    return () => ipcRenderer.removeListener(EVENTS.projectChanged, handler);
  },
};

contextBridge.exposeInMainWorld('studio', api);
