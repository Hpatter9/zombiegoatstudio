// Safe file writes. Every write goes to a temp file beside the target, then into place,
// so a crash never leaves a half-written file.

import { promises as fs } from 'node:fs';
import path from 'node:path';

function tempPath(target: string): string {
  return path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`);
}

/** Writes a file atomically, replacing what's there. */
export async function writeAtomic(target: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = tempPath(target);
  await fs.writeFile(tmp, data, 'utf8');
  try {
    await fs.rename(tmp, target);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
}

/**
 * Writes a file only if nothing is there yet. Returns false (and leaves the existing file alone) if it exists.
 * The new file is written in full under a temp name first, then linked into place, which fails if the name is taken.
 */
export async function createExclusive(target: string, data: string): Promise<boolean> {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = tempPath(target);
  await fs.writeFile(tmp, data, 'utf8');
  try {
    await fs.link(tmp, target);
    return true;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') return false;
    // Some drives can't hard-link (FAT, some network shares): fall back to an exclusive create.
    if (code === 'EPERM' || code === 'ENOTSUP' || code === 'EXDEV' || code === 'ENOSYS') {
      try {
        await fs.writeFile(target, data, { encoding: 'utf8', flag: 'wx' });
        return true;
      } catch (e2) {
        if ((e2 as NodeJS.ErrnoException).code === 'EEXIST') return false;
        throw e2;
      }
    }
    throw e;
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

export async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
