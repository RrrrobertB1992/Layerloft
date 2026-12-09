import { watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import type { Folder } from '@layerloft/shared';
import type { Db } from '../db/database.js';
import { listFolders } from './repository.js';

export interface WatchStatus {
  watching: boolean;
  /** Why the folder could not be watched, or null. */
  error: string | null;
}

function describeError(error: unknown): string {
  const code = (error as { code?: string }).code;
  if (code === 'ENOENT') {
    return 'The folder could not be found.';
  }
  if (code === 'ENOSPC' || code === 'EMFILE') {
    return 'There are too many folders to watch. Turn off auto-scan and use Scan now instead.';
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return 'Layerloft is not allowed to watch this folder.';
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Watches the folders that have auto-scan on and calls `onChange` when
 * something inside them is added, changed, moved, renamed or deleted. It only
 * says that something happened. The scan itself works out what changed.
 *
 * Uses the file system's own change notifications. Network drives (SMB, NFS)
 * often send none, so changes on those are only seen by a manual scan.
 */
export class FolderWatchers {
  private readonly watchers = new Map<number, { folder: Folder; handle: FSWatcher }>();
  private readonly errors = new Map<number, string>();

  constructor(
    private readonly db: Db,
    private readonly onChange: () => void,
    /** Changes inside this folder are ignored, so Layerloft's own files never cause a scan. */
    private readonly ignoredFolder?: string,
  ) {}

  /** Starts and stops watchers so they match the folders that have auto-scan on. */
  sync(): void {
    const wanted = new Map(
      listFolders(this.db)
        .filter((folder) => folder.autoScan)
        .map((folder) => [folder.id, folder]),
    );

    for (const [id, { folder }] of this.watchers) {
      const current = wanted.get(id);
      if (current?.path !== folder.path || current.recursive !== folder.recursive) {
        this.stop(id);
      }
    }
    for (const id of this.errors.keys()) {
      if (!wanted.has(id)) {
        this.errors.delete(id);
      }
    }
    for (const folder of wanted.values()) {
      if (!this.watchers.has(folder.id)) {
        this.start(folder);
      }
    }
  }

  status(id: number): WatchStatus {
    return { watching: this.watchers.has(id), error: this.errors.get(id) ?? null };
  }

  close(): void {
    for (const id of [...this.watchers.keys()]) {
      this.stop(id);
    }
  }

  private start(folder: Folder): void {
    this.errors.delete(folder.id);
    try {
      const handle = watch(
        folder.path,
        { recursive: folder.recursive, persistent: false },
        (_event, filename) => {
          if (this.isIgnored(folder, filename)) {
            return;
          }
          this.onChange();
        },
      );
      handle.on('error', (error) => {
        this.stop(folder.id);
        this.errors.set(folder.id, describeError(error));
      });
      this.watchers.set(folder.id, { folder, handle });
    } catch (error) {
      this.errors.set(folder.id, describeError(error));
    }
  }

  private stop(id: number): void {
    this.watchers.get(id)?.handle.close();
    this.watchers.delete(id);
  }

  private isIgnored(folder: Folder, filename: string | Buffer | null): boolean {
    if (this.ignoredFolder === undefined || filename === null) {
      return false;
    }
    const changed = path.resolve(folder.path, filename.toString());
    const relative = path.relative(this.ignoredFolder, changed);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  }
}
