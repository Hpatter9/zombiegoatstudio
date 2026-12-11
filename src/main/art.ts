// A project's art requests and the art its game ships, read through a RepoReader (a folder or a GitHub repo).

import { artCounts, gameFolder, gameImages, parseRequests, REQUEST_FILES, type ArtRequest } from '../shared/art';
import type { ProjectArtImages, ProjectArtRequests, ProjectJson } from '../shared/types';
import type { RepoReader } from './insight';

/** The request lists to read: the usual places, and any path project.json names in `artRequests`. */
export function requestFilesFor(project: ProjectJson | null): string[] {
  const own = project?.artRequests;
  const named = typeof own === 'string' ? [own] : Array.isArray(own) ? own.filter((x): x is string => typeof x === 'string') : [];
  return [...new Set([...named.map((p) => p.replace(/^\.?\//, '')), ...REQUEST_FILES])];
}

export async function readArtRequests(reader: RepoReader, project: ProjectJson | null): Promise<ProjectArtRequests> {
  const requests: ArtRequest[] = [];
  const files: string[] = [];
  const problems: string[] = [];
  const wanted = requestFilesFor(project);
  const texts = await Promise.all(wanted.map((p) => reader.read(p).catch((e: Error) => (problems.push(`${p}: ${e.message}`), null))));
  wanted.forEach((p, i) => {
    const text = texts[i];
    if (text === null) return;
    try {
      const found = parseRequests(text, p);
      // An empty requests.json (what a new project starts with) isn't worth listing as a source.
      if (found.length || !p.endsWith('.json')) files.push(p);
      for (const r of found) if (!requests.some((x) => x.id === r.id)) requests.push(r);
    } catch (e) {
      problems.push(`${p} could not be read: ${(e as Error).message}`);
    }
  });
  return { requests, files, counts: artCounts(requests), problem: problems[0] };
}

export async function readGameArt(reader: RepoReader): Promise<ProjectArtImages> {
  const listed = await reader.listArt(gameFolder);
  const { roots, images } = gameImages(listed.files);
  return { roots, images, partial: listed.partial };
}
