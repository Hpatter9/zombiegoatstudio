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
  onProjectChanged: (listener) => {
    const handler = (_e: unknown, projectPath: string) => listener(projectPath);
    ipcRenderer.on(EVENTS.projectChanged, handler);
    return () => ipcRenderer.removeListener(EVENTS.projectChanged, handler);
  },
};

contextBridge.exposeInMainWorld('studio', api);
