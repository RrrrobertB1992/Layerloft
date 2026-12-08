import Database from 'better-sqlite3';
import { migrations } from './migrations.js';

export type Db = Database.Database;

/**
 * Opens (and creates, if needed) the SQLite database and brings its schema up
 * to date. Use ":memory:" for a throwaway database in tests.
 */
export function openDatabase(filename: string): Db {
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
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
