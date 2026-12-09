/**
 * Database migrations, applied in order. The number of migrations that have
 * run is stored in SQLite's `user_version`.
 *
 * Never edit or reorder a migration that has been released. Add a new one at
 * the end instead.
 */
export const migrations: readonly string[] = [
  // 1: folders to scan, and the models found in them or added by hand
  `
  CREATE TABLE folders (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    recursive INTEGER NOT NULL DEFAULT 1 CHECK (recursive IN (0, 1)),
    extensions TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE models (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime_ms INTEGER NOT NULL,
    hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('present', 'missing')),
    source TEXT NOT NULL CHECK (source IN ('scan', 'manual')),
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    missing_since TEXT
  ) STRICT;

  CREATE INDEX models_hash ON models (hash);
  CREATE INDEX models_status ON models (status);
  `,

  // 2: per-folder switch for automatic scanning. Folders that already exist
  // stay off, so an update never starts watching anything on its own.
  `
  ALTER TABLE folders ADD COLUMN auto_scan INTEGER NOT NULL DEFAULT 0 CHECK (auto_scan IN (0, 1));
  `,
];
