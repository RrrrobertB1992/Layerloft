import Database from 'better-sqlite3';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KEPT_MIGRATION_BACKUPS, openDatabase } from '../src/db/database.js';
import { migrations } from '../src/db/migrations.js';

let dir: string;
let file: string;
let backups: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'layerloft-backup-'));
  file = path.join(dir, 'layerloft.db');
  backups = path.join(dir, 'backups');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A library as an older Layerloft left it: migrated up to `version` only, with one folder in it. */
function oldLibrary(version: number): void {
  const raw = new Database(file);
  raw.pragma('journal_mode = WAL');
  for (const [index, sql] of migrations.slice(0, version).entries()) {
    raw.exec(sql);
    raw.pragma(`user_version = ${index + 1}`);
  }
  raw.exec(
    "INSERT INTO folders (path, recursive, extensions, created_at) VALUES ('/models', 1, '.stl', 'then')",
  );
  raw.close();
}

const at = (iso: string) => () => new Date(iso);

describe('the copy made before a migration', () => {
  it('is a complete copy of the library as it was, made before anything changed', () => {
    oldLibrary(2);

    const db = openDatabase(file, { backupDir: backups, now: at('2026-12-12T10:20:30.456Z') });
    db.close();

    const names = readdirSync(backups);
    expect(names).toEqual([
      `layerloft-before-migration-2026-12-12T10-20-30-456Z-v2-to-v${migrations.length}.db`,
    ]);
    const copy = new Database(path.join(backups, names[0]!), { readonly: true });
    expect(copy.pragma('user_version', { simple: true })).toBe(2);
    expect(copy.prepare('SELECT path FROM folders').all()).toEqual([{ path: '/models' }]);
    copy.close();

    const migrated = new Database(file, { readonly: true });
    expect(migrated.pragma('user_version', { simple: true })).toBe(migrations.length);
    migrated.close();
  });

  it('is not made for a new library, or one that is up to date', () => {
    openDatabase(file, { backupDir: backups }).close();
    openDatabase(file, { backupDir: backups }).close();

    expect(existsSync(backups)).toBe(false);
  });

  it('is not made without a backup folder, like in the tests of the other features', () => {
    oldLibrary(2);

    openDatabase(file).close();

    expect(existsSync(backups)).toBe(false);
  });

  it('is not made for a library of a newer version, which is refused as before', () => {
    const raw = new Database(file);
    raw.pragma(`user_version = ${migrations.length + 1}`);
    raw.close();

    expect(() => openDatabase(file, { backupDir: backups })).toThrow(/newer version/);
    expect(existsSync(backups)).toBe(false);
  });

  it('keeps only the newest few, and leaves other files in the folder alone', () => {
    mkdirSync(backups);
    writeFileSync(path.join(backups, 'my-own-note.txt'), 'keep me');
    const total = KEPT_MIGRATION_BACKUPS + 2;
    for (let day = 1; day <= total; day++) {
      oldLibrary(2);
      openDatabase(file, {
        backupDir: backups,
        now: at(`2026-12-${String(day).padStart(2, '0')}T08:00:00.000Z`),
      }).close();
      rmSync(file);
      rmSync(`${file}-wal`, { force: true });
      rmSync(`${file}-shm`, { force: true });
    }

    const names = readdirSync(backups).sort();
    expect(names).toHaveLength(KEPT_MIGRATION_BACKUPS + 1);
    expect(names).toContain('my-own-note.txt');
    expect(names.filter((name) => name.endsWith('.db'))[0]).toContain('2026-12-03');
    expect(names.filter((name) => name.endsWith('.db')).at(-1)).toContain(`2026-12-0${total}`);
  });

  it('stops the update, and leaves the library as it was, when the copy cannot be made', () => {
    oldLibrary(2);
    // A file where the folder should be.
    writeFileSync(backups, 'in the way');

    expect(() => openDatabase(file, { backupDir: backups })).toThrow(
      /could not make a copy of the library before updating it, so it was not changed/,
    );

    const raw = new Database(file, { readonly: true });
    expect(raw.pragma('user_version', { simple: true })).toBe(2);
    raw.close();
  });
});
