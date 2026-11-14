// The typed bridge: the only way the renderer reaches the main process.
import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, type StudioApi } from '../shared/api';

const api: StudioApi = {
  listProjects: () => ipcRenderer.invoke(CHANNELS.listProjects),
  addProject: () => ipcRenderer.invoke(CHANNELS.addProject),
  removeProject: (p) => ipcRenderer.invoke(CHANNELS.removeProject, p),
  listLibraries: () => ipcRenderer.invoke(CHANNELS.listLibraries),
  addLibrary: () => ipcRenderer.invoke(CHANNELS.addLibrary),
  removeLibrary: (p) => ipcRenderer.invoke(CHANNELS.removeLibrary, p),
  openFolder: (p) => ipcRenderer.invoke(CHANNELS.openFolder, p),
};

contextBridge.exposeInMainWorld('studio', api);
