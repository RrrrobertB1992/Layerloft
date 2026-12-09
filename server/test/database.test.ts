import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate, openDatabase } from '../src/db/database.js';
import { migrations } from '../src/db/migrations.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'layerloft-db-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('openDatabase', () => {
  it('creates the schema and records the migration version', () => {
    const db = openDatabase(':memory:');

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as { name: string }[];
    expect(tables.map((table) => table.name)).toEqual(['folders', 'models']);
    expect(db.pragma('user_version', { simple: true })).toBe(migrations.length);

    db.close();
  });

  it('keeps existing data when a database is opened again', () => {
    const file = path.join(dir, 'library.db');
    const first = openDatabase(file);
    first
      .prepare(
        `INSERT INTO folders (path, recursive, extensions, created_at) VALUES ('/models', 1, '.stl', 'now')`,
      )
      .run();
    first.close();

    const second = openDatabase(file);

    expect(second.prepare('SELECT path FROM folders').all()).toEqual([{ path: '/models' }]);
    second.close();
  });

  it('is safe to migrate more than once', () => {
    const db = openDatabase(':memory:');

    expect(() => migrate(db)).not.toThrow();
    expect(db.pragma('user_version', { simple: true })).toBe(migrations.length);

    db.close();
  });

  it('refuses a database created by a newer version of Layerloft', () => {
    const file = path.join(dir, 'newer.db');
    const raw = new Database(file);
    raw.pragma(`user_version = ${migrations.length + 1}`);
    raw.close();

    expect(() => openDatabase(file)).toThrow('newer version of Layerloft');
  });
});

describe('migration 2 (auto-scan)', () => {
  it('turns auto-scan off for folders that already existed', () => {
    const db = new Database(':memory:');
    db.exec(migrations[0] as string);
    db.pragma('user_version = 1');
    db.prepare(
      `INSERT INTO folders (path, recursive, extensions, created_at)
       VALUES ('/models', 1, '.stl', '2026-12-01T00:00:00.000Z')`,
    ).run();

    migrate(db);

    expect(db.prepare('SELECT auto_scan FROM folders').get()).toEqual({ auto_scan: 0 });
    expect(db.pragma('user_version', { simple: true })).toBe(migrations.length);
    db.close();
  });
});
