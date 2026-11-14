// The bridge between the renderer and the main process. The renderer has no file or process
// access of its own; everything goes through these calls.

import type { AssetLibrary, ProjectSummary, RegisterResult } from './types';

export interface StudioApi {
  /** Every registered project's card, in the order they were added. */
  listProjects(): Promise<ProjectSummary[]>;
  /** Asks for a folder and registers it. Resolves with `ok: false, error: 'cancelled'` if the picker is closed. */
  addProject(): Promise<RegisterResult>;
  /** Forgets a project. Its files are left exactly as they are. */
  removeProject(projectPath: string): Promise<void>;
  listLibraries(): Promise<AssetLibrary[]>;
  addLibrary(): Promise<{ ok: boolean; error?: string; library?: AssetLibrary }>;
  removeLibrary(libraryPath: string): Promise<void>;
  /** Opens the folder in Explorer. */
  openFolder(folderPath: string): Promise<void>;
}

export const CHANNELS = {
  listProjects: 'projects:list',
  addProject: 'projects:add',
  removeProject: 'projects:remove',
  listLibraries: 'libraries:list',
  addLibrary: 'libraries:add',
  removeLibrary: 'libraries:remove',
  openFolder: 'shell:openFolder',
} as const satisfies Record<keyof StudioApi, string>;
