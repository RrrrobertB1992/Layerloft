import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { migrations } from './migrations.js';

export type Db = Database.Database;

export interface OpenOptions {
  /**
   * Where to put a copy of the database before a migration changes it. Without
   * it no copy is made. A new, empty database never needs one.
   */
  backupDir?: string;
  /** Only for tests: the time put in the name of the copy. */
  now?: () => Date;
}

/** How many copies made before a migration are kept. Older ones are deleted. */
export const KEPT_MIGRATION_BACKUPS = 5;

const BACKUP_NAME = /^layerloft-before-migration-\d{4}-.+-v\d+-to-v\d+\.db$/;

/**
 * Opens (and creates, if needed) the SQLite database and brings its schema up
 * to date. Use ":memory:" for a throwaway database in tests.
 *
 * With `backupDir`, a library that is about to be migrated is copied there
 * first, so an update can always be undone by putting the copy back.
 */
export function openDatabase(filename: string, options: OpenOptions = {}): Db {
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  if (options.backupDir !== undefined) {
    backupBeforeMigration(db, options.backupDir, options.now ?? (() => new Date()));
  }
  migrate(db);
  return db;
}

/**
 * Copies the database into `backupDir` if it has data and needs a migration,
 * and keeps only the newest few of these copies. If the copy cannot be made
 * (for example the disk is full) this throws, and nothing is migrated.
 */
function backupBeforeMigration(db: Db, backupDir: string, now: () => Date): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  // 0 is a new database with nothing to lose. Newer than this version is refused by `migrate`.
  if (current === 0 || current >= migrations.length) {
    return;
  }
  try {
    mkdirSync(backupDir, { recursive: true });
    // The time comes first in the name, so sorting the names sorts the copies by age.
    const stamp = now().toISOString().replace(/[:.]/g, '-');
    const name = `layerloft-before-migration-${stamp}-v${current}-to-v${migrations.length}.db`;
    // VACUUM INTO writes a complete, consistent copy, even while the database is in WAL mode.
    db.prepare('VACUUM INTO ?').run(path.join(backupDir, name));
    const copies = readdirSync(backupDir)
      .filter((file) => BACKUP_NAME.test(file))
      .sort();
    for (const old of copies.slice(0, Math.max(0, copies.length - KEPT_MIGRATION_BACKUPS))) {
      rmSync(path.join(backupDir, old), { force: true });
    }
  } catch (error) {
    db.close();
    throw new Error(
      `Layerloft could not make a copy of the library before updating it, so it was not changed. ` +
        `${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

export function migrate(db: Db): void {
  const current = db.pragma('user_version', { simple: true }) as number;

  // A database written by a newer Layerloft may have a schema this version
  // does not understand. Refuse to touch it rather than risk corrupting it.
  if (current > migrations.length) {
    throw new Error(
      `This library was created by a newer version of Layerloft ` +
        `(schema ${current}, this version supports up to ${migrations.length}).`,
    );
  }

  for (let version = current; version < migrations.length; version++) {
    const sql = migrations[version];
    if (sql === undefined) {
      throw new Error(`Missing migration ${version + 1}`);
    }
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version + 1}`);
    })();
  }
}
