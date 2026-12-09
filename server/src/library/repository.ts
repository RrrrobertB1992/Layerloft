import path from 'node:path';
import type { Folder, FolderSummary, Model, ModelSource, ModelStatus } from '@layerloft/shared';
import type { Db } from '../db/database.js';

interface FolderRow {
  id: number;
  path: string;
  recursive: number;
  extensions: string;
  auto_scan: number;
  created_at: string;
}

interface ModelRow {
  id: number;
  path: string;
  name: string;
  size: number;
  mtime_ms: number;
  hash: string;
  status: ModelStatus;
  source: ModelSource;
  first_seen_at: string;
  last_seen_at: string;
  missing_since: string | null;
}

function toFolder(row: FolderRow): Folder {
  return {
    id: row.id,
    path: row.path,
    recursive: row.recursive === 1,
    extensions: row.extensions.split(','),
    autoScan: row.auto_scan === 1,
    createdAt: row.created_at,
  };
}

function toModel(row: ModelRow): Model {
  return {
    id: row.id,
    path: row.path,
    name: row.name,
    size: row.size,
    mtimeMs: row.mtime_ms,
    hash: row.hash,
    status: row.status,
    source: row.source,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    missingSince: row.missing_since,
  };
}

export function listFolders(db: Db): Folder[] {
  const rows = db.prepare('SELECT * FROM folders ORDER BY path').all() as FolderRow[];
  return rows.map(toFolder);
}

/** True if a file at `filePath` is in the watched folder, going by where it is. */
export function folderCovers(folder: Folder, filePath: string): boolean {
  const relative = path.relative(folder.path, filePath);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    return false;
  }
  return folder.recursive || path.dirname(relative) === '.';
}

export function listFolderSummaries(db: Db): Omit<FolderSummary, 'watching' | 'watchError'>[] {
  const folders = listFolders(db);
  const models = listModels(db);
  return folders.map((folder) => {
    const inside = models.filter((model) => folderCovers(folder, model.path));
    return {
      ...folder,
      modelCount: inside.length,
      missingCount: inside.filter((model) => model.status === 'missing').length,
    };
  });
}

/**
 * Removes a watched folder, and removes from the library the models that were
 * found by scanning it, unless another watched folder also covers them. This
 * only changes Layerloft's own database. No model file is touched.
 * Returns null if there is no such folder.
 */
export function removeFolder(db: Db, id: number): { removedModels: number } | null {
  return db.transaction(() => {
    const folders = listFolders(db);
    const removed = folders.find((folder) => folder.id === id);
    if (removed === undefined) {
      return null;
    }
    db.prepare('DELETE FROM folders WHERE id = ?').run(id);
    const remaining = folders.filter((folder) => folder.id !== id);

    let removedModels = 0;
    for (const model of listModels(db)) {
      if (
        model.source === 'scan' &&
        folderCovers(removed, model.path) &&
        !remaining.some((folder) => folderCovers(folder, model.path))
      ) {
        db.prepare('DELETE FROM models WHERE id = ?').run(model.id);
        removedModels++;
      }
    }
    return { removedModels };
  })();
}

export function addFolder(
  db: Db,
  folder: { path: string; recursive: boolean; extensions: string[]; autoScan: boolean },
  now: Date,
): Folder {
  const result = db
    .prepare(
      'INSERT INTO folders (path, recursive, extensions, auto_scan, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(
      folder.path,
      folder.recursive ? 1 : 0,
      folder.extensions.join(','),
      folder.autoScan ? 1 : 0,
      now.toISOString(),
    );
  const row = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(result.lastInsertRowid) as FolderRow;
  return toFolder(row);
}

/** Turns automatic scanning of a folder on or off. Returns null if there is no such folder. */
export function setFolderAutoScan(db: Db, id: number, autoScan: boolean): Folder | null {
  db.prepare('UPDATE folders SET auto_scan = ? WHERE id = ?').run(autoScan ? 1 : 0, id);
  const row = db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as FolderRow | undefined;
  return row === undefined ? null : toFolder(row);
}

export function listModels(db: Db, status?: ModelStatus): Model[] {
  const rows = (
    status === undefined
      ? db.prepare('SELECT * FROM models ORDER BY name COLLATE NOCASE, path').all()
      : db
          .prepare('SELECT * FROM models WHERE status = ? ORDER BY name COLLATE NOCASE, path')
          .all(status)
  ) as ModelRow[];
  return rows.map(toModel);
}

export function insertModel(
  db: Db,
  model: { path: string; name: string; size: number; mtimeMs: number; hash: string },
  source: ModelSource,
  now: Date,
): void {
  const timestamp = now.toISOString();
  db.prepare(
    `INSERT INTO models
       (path, name, size, mtime_ms, hash, status, source, first_seen_at, last_seen_at, missing_since)
     VALUES (?, ?, ?, ?, ?, 'present', ?, ?, ?, NULL)`,
  ).run(
    model.path,
    model.name,
    model.size,
    model.mtimeMs,
    model.hash,
    source,
    timestamp,
    timestamp,
  );
}

/** Records that a known model is present, with its current file details. */
export function markPresent(
  db: Db,
  id: number,
  file: { path: string; name: string; size: number; mtimeMs: number; hash: string },
  now: Date,
): void {
  db.prepare(
    `UPDATE models
        SET path = ?, name = ?, size = ?, mtime_ms = ?, hash = ?,
            status = 'present', last_seen_at = ?, missing_since = NULL
      WHERE id = ?`,
  ).run(file.path, file.name, file.size, file.mtimeMs, file.hash, now.toISOString(), id);
}

/** Records that a known model is still present and its file has not changed. */
export function touchModel(db: Db, id: number, now: Date): void {
  db.prepare(
    `UPDATE models
        SET status = 'present', last_seen_at = ?, missing_since = NULL
      WHERE id = ?`,
  ).run(now.toISOString(), id);
}

export function markMissing(db: Db, id: number, now: Date): void {
  db.prepare(`UPDATE models SET status = 'missing', missing_since = ? WHERE id = ?`).run(
    now.toISOString(),
    id,
  );
}
