import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Folder, Model, ScanSummary } from '@layerloft/shared';
import type { Db } from '../db/database.js';
import {
  insertModel,
  folderCovers,
  listFolders,
  listModels,
  markMissing,
  markPresent,
  touchModel,
} from './repository.js';

export interface ScanOptions {
  /** Clock, replaceable in tests. */
  now?: () => Date;
  /** How many files to hash at the same time. */
  hashConcurrency?: number;
}

interface FileInfo {
  path: string;
  name: string;
  size: number;
  mtimeMs: number;
}

interface HashedFile extends FileInfo {
  hash: string;
}

type StatResult =
  { kind: 'ok'; info: FileInfo } | { kind: 'gone' } | { kind: 'error'; message: string };

/** SHA-256 of a file's content, as hex. Only reads the file. */
export async function hashFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function statFile(filePath: string): Promise<StatResult> {
  try {
    const stats = await stat(filePath);
    if (!stats.isFile()) {
      return { kind: 'gone' };
    }
    return {
      kind: 'ok',
      info: {
        path: filePath,
        name: path.basename(filePath),
        size: stats.size,
        mtimeMs: Math.floor(stats.mtimeMs),
      },
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { kind: 'gone' };
    }
    // Anything else (permissions, a flaky network share) does not prove the
    // file is gone, so the caller leaves the model alone.
    return { kind: 'error', message: errorMessage(error) };
  }
}

/**
 * Collects the model files in a folder. Symbolic links are skipped, so a link
 * cannot make the scan loop or leave the folder.
 */
async function walkFolder(
  folder: Folder,
  found: Map<string, FileInfo>,
  errors: string[],
): Promise<void> {
  const extensions = new Set(folder.extensions);
  const pending = [folder.path];

  for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      errors.push(`Cannot read folder ${dir}: ${errorMessage(error)}`);
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (folder.recursive) {
          pending.push(fullPath);
        }
      } else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) {
        const result = await statFile(fullPath);
        if (result.kind === 'ok') {
          found.set(fullPath, result.info);
        } else if (result.kind === 'error') {
          errors.push(`Cannot read ${fullPath}: ${result.message}`);
        }
      }
    }
  }
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T);
    }
  }

  const workers = Math.min(Math.max(limit, 1), items.length);
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

/**
 * Scans every watched folder and brings the library up to date.
 *
 * - New files are hashed and added.
 * - Files whose size and modification time did not change are not read again.
 * - A new file whose content hash matches a model that disappeared is that
 *   model, moved. Its tags and notes stay with it.
 * - Models whose file is gone are marked missing, not deleted.
 * - A missing model whose file shows up again is restored.
 *
 * The scan only reads files. It never writes to, renames, or deletes them.
 */
export async function scanLibrary(db: Db, options: ScanOptions = {}): Promise<ScanSummary> {
  const now = options.now ?? (() => new Date());
  const summary: ScanSummary = {
    added: 0,
    updated: 0,
    moved: 0,
    restored: 0,
    markedMissing: 0,
    unchanged: 0,
    errors: [],
  };

  // 1. Find the files that are in the watched folders right now.
  const found = new Map<string, FileInfo>();
  const folders = listFolders(db);
  for (const folder of folders) {
    await walkFolder(folder, found, summary.errors);
  }

  // 2. Compare them with what the library already knows.
  const known = listModels(db);
  const knownPaths = new Set(known.map((model) => model.path));
  const unchanged: Model[] = [];
  const changed: { model: Model; file: FileInfo }[] = [];
  const vanished: Model[] = [];

  for (const model of known) {
    let file = found.get(model.path);
    if (
      file === undefined &&
      model.source === 'scan' &&
      !folders.some((folder) => folderCovers(folder, model.path))
    ) {
      // It was found by scanning a folder that is no longer watched, so it is
      // missing from the library even though the file is still on disk.
      vanished.push(model);
      continue;
    }
    if (file === undefined) {
      // Not found in a watched folder (or its folder is gone). Ask the file system.
      const result = await statFile(model.path);
      if (result.kind === 'gone') {
        vanished.push(model);
        continue;
      }
      if (result.kind === 'error') {
        summary.errors.push(`Cannot read ${model.path}: ${result.message}`);
        continue;
      }
      file = result.info;
    }
    if (file.size === model.size && file.mtimeMs === model.mtimeMs) {
      unchanged.push(model);
    } else {
      changed.push({ model, file });
    }
  }

  const newFiles = [...found.values()].filter((file) => !knownPaths.has(file.path));

  // 3. Hash the files that are new or changed.
  const toHash = [...changed.map((entry) => entry.file), ...newFiles];
  const hashedFiles = await mapLimit(
    toHash,
    options.hashConcurrency ?? 4,
    async (file): Promise<HashedFile | null> => {
      try {
        return { ...file, hash: await hashFile(file.path) };
      } catch (error) {
        summary.errors.push(`Cannot read ${file.path}: ${errorMessage(error)}`);
        return null;
      }
    },
  );
  const hashed = new Map<string, HashedFile>();
  for (const file of hashedFiles) {
    if (file !== null) {
      hashed.set(file.path, file);
    }
  }

  // 4. Write all changes at once.
  const timestamp = now();
  db.transaction(() => {
    for (const model of unchanged) {
      if (model.status === 'missing') {
        summary.restored++;
      } else {
        summary.unchanged++;
      }
      touchModel(db, model.id, timestamp);
    }

    for (const { model, file } of changed) {
      const hashedFile = hashed.get(file.path);
      if (hashedFile === undefined) {
        continue;
      }
      markPresent(db, model.id, hashedFile, timestamp);
      if (model.status === 'missing') {
        summary.restored++;
      } else {
        summary.updated++;
      }
    }

    const vanishedByHash = new Map<string, Model[]>();
    for (const model of vanished) {
      const sameHash = vanishedByHash.get(model.hash) ?? [];
      sameHash.push(model);
      vanishedByHash.set(model.hash, sameHash);
    }
    const matched = new Set<number>();

    for (const file of newFiles) {
      const hashedFile = hashed.get(file.path);
      if (hashedFile === undefined) {
        continue;
      }
      const match = vanishedByHash.get(hashedFile.hash)?.shift();
      if (match === undefined) {
        insertModel(db, hashedFile, 'scan', timestamp);
        summary.added++;
      } else {
        markPresent(db, match.id, hashedFile, timestamp);
        matched.add(match.id);
        if (match.status === 'missing') {
          summary.restored++;
        } else {
          summary.moved++;
        }
      }
    }

    for (const model of vanished) {
      if (!matched.has(model.id) && model.status === 'present') {
        markMissing(db, model.id, timestamp);
        summary.markedMissing++;
      }
    }
  })();

  return summary;
}
