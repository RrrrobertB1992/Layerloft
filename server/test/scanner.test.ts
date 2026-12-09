import { DEFAULT_MODEL_EXTENSIONS } from '@layerloft/shared';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../src/db/database.js';
import { addFolder, listModels, markFileMissing } from '../src/library/repository.js';
import { scanLibrary } from '../src/library/scanner.js';

let db: Db;
let root: string;

beforeEach(() => {
  db = openDatabase(':memory:');
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-scan-'));
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

/** Creates a file with the given content and a fixed modification time. */
function makeFile(relativePath: string, content: string, mtimeSeconds = 1_700_000_000): string {
  const fullPath = path.join(root, relativePath);
  mkdirSync(path.dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content);
  utimesSync(fullPath, mtimeSeconds, mtimeSeconds);
  return fullPath;
}

function watch(relativePath = '.', recursive = true): void {
  addFolder(
    db,
    {
      path: path.resolve(root, relativePath),
      recursive,
      extensions: [...DEFAULT_MODEL_EXTENSIONS],
      autoScan: false,
    },
    new Date(),
  );
}

function names(): string[] {
  return listModels(db).map((model) => model.name);
}

describe('scanLibrary: finding models', () => {
  it('adds model files, including in subfolders, and ignores other files', async () => {
    makeFile('benchy.stl', 'benchy');
    makeFile('parts/gear.3mf', 'gear');
    makeFile('parts/UPPER.STL', 'upper');
    makeFile('notes.txt', 'not a model');
    watch();

    const summary = await scanLibrary(db);

    expect(summary).toMatchObject({ added: 3, unchanged: 0, errors: [] });
    expect(names()).toEqual(['benchy.stl', 'gear.3mf', 'UPPER.STL']);
  });

  it('does not enter subfolders when the folder is not recursive', async () => {
    makeFile('top.stl', 'top');
    makeFile('sub/deep.stl', 'deep');
    watch('.', false);

    await scanLibrary(db);

    expect(names()).toEqual(['top.stl']);
  });

  it('skips symbolic links', async () => {
    const outside = mkdtempSync(path.join(tmpdir(), 'layerloft-outside-'));
    try {
      writeFileSync(path.join(outside, 'secret.stl'), 'secret');
      makeFile('real.stl', 'real');
      symlinkSync(path.join(outside, 'secret.stl'), path.join(root, 'link.stl'));
      watch();

      await scanLibrary(db);

      expect(names()).toEqual(['real.stl']);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('records the size, hash, and status of each model', async () => {
    makeFile('a.stl', 'abc');
    watch();

    await scanLibrary(db);

    const [model] = listModels(db);
    expect(model).toMatchObject({
      name: 'a.stl',
      size: 3,
      // SHA-256 of "abc"
      hash: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      status: 'present',
      source: 'scan',
      missingSince: null,
    });
  });
});

describe('scanLibrary: rescanning', () => {
  it('leaves unchanged files alone', async () => {
    makeFile('a.stl', 'a');
    makeFile('b.stl', 'b');
    watch();
    await scanLibrary(db);
    const before = listModels(db);

    const summary = await scanLibrary(db);

    expect(summary).toMatchObject({ added: 0, updated: 0, moved: 0, unchanged: 2 });
    expect(listModels(db).map((m) => [m.id, m.hash])).toEqual(before.map((m) => [m.id, m.hash]));
  });

  it('updates a model whose content changed', async () => {
    const file = makeFile('a.stl', 'first', 1_700_000_000);
    watch();
    await scanLibrary(db);
    const [before] = listModels(db);

    // Same size, different content, newer modification time.
    writeFileSync(file, 'other');
    utimesSync(file, 1_700_000_100, 1_700_000_100);
    const summary = await scanLibrary(db);

    const [after] = listModels(db);
    expect(summary).toMatchObject({ updated: 1, added: 0 });
    expect(after?.id).toBe(before?.id);
    expect(after?.hash).not.toBe(before?.hash);
  });
});

describe('scanLibrary: moved, missing, and restored files', () => {
  it('recognizes a file moved inside a watched folder and keeps the same model', async () => {
    makeFile('old/a.stl', 'content a');
    makeFile('other.stl', 'other');
    watch();
    await scanLibrary(db);
    const before = listModels(db).find((m) => m.name === 'a.stl');

    mkdirSync(path.join(root, 'new'));
    renameSync(path.join(root, 'old/a.stl'), path.join(root, 'new/renamed.stl'));
    const summary = await scanLibrary(db);

    const after = listModels(db).find((m) => m.name === 'renamed.stl');
    expect(summary).toMatchObject({ moved: 1, added: 0, markedMissing: 0 });
    expect(after?.id).toBe(before?.id);
    expect(after?.path).toBe(path.join(root, 'new/renamed.stl'));
    expect(listModels(db)).toHaveLength(2);
  });

  it('keeps a model, marked missing, when its file is deleted', async () => {
    const file = makeFile('a.stl', 'a');
    watch();
    await scanLibrary(db);

    unlinkSync(file);
    const summary = await scanLibrary(db, { now: () => new Date('2026-01-02T03:04:05.000Z') });

    const [model] = listModels(db);
    expect(summary).toMatchObject({ markedMissing: 1, unchanged: 0 });
    expect(model).toMatchObject({
      name: 'a.stl',
      status: 'missing',
      missingSince: '2026-01-02T03:04:05.000Z',
    });
  });

  it('does not report an already missing file as newly missing', async () => {
    const file = makeFile('a.stl', 'a');
    watch();
    await scanLibrary(db);
    unlinkSync(file);
    await scanLibrary(db, { now: () => new Date('2026-01-02T00:00:00.000Z') });

    const summary = await scanLibrary(db, { now: () => new Date('2026-01-03T00:00:00.000Z') });

    expect(summary.markedMissing).toBe(0);
    // The time it first went missing is kept.
    expect(listModels(db)[0]?.missingSince).toBe('2026-01-02T00:00:00.000Z');
  });

  it('restores a missing model when the same file comes back', async () => {
    const file = makeFile('a.stl', 'a');
    watch();
    await scanLibrary(db);
    const [before] = listModels(db);
    unlinkSync(file);
    await scanLibrary(db);

    makeFile('a.stl', 'a');
    const summary = await scanLibrary(db);

    const [after] = listModels(db);
    expect(summary).toMatchObject({ restored: 1, added: 0 });
    expect(after).toMatchObject({ id: before?.id, status: 'present', missingSince: null });
  });

  it('marks a file missing when it leaves the watched folder, and restores it in another', async () => {
    makeFile('watched/a.stl', 'content a');
    mkdirSync(path.join(root, 'elsewhere'));
    mkdirSync(path.join(root, 'later'));
    watch('watched');
    await scanLibrary(db);
    const [before] = listModels(db);

    renameSync(path.join(root, 'watched/a.stl'), path.join(root, 'elsewhere/a.stl'));
    const afterMove = await scanLibrary(db);
    expect(afterMove.markedMissing).toBe(1);
    expect(listModels(db)[0]?.status).toBe('missing');

    // The file turns up in a second watched folder.
    watch('later');
    renameSync(path.join(root, 'elsewhere/a.stl'), path.join(root, 'later/a.stl'));
    const afterReturn = await scanLibrary(db);

    const [after] = listModels(db);
    expect(afterReturn).toMatchObject({ restored: 1, added: 0 });
    expect(after).toMatchObject({
      id: before?.id,
      status: 'present',
      path: path.join(root, 'later/a.stl'),
    });
  });

  it('keeps tracking a model whose watched folder was removed from the settings', async () => {
    // A model that is not inside any watched folder (for example one that was
    // added by hand) must stay present as long as its file exists.
    makeFile('a.stl', 'a');
    watch();
    await scanLibrary(db);
    db.prepare('DELETE FROM folders').run();

    const summary = await scanLibrary(db);

    expect(summary).toMatchObject({ unchanged: 1, markedMissing: 0 });
    expect(listModels(db)[0]?.status).toBe('present');
  });

  it('tracks identical copies separately and marks only the deleted one', async () => {
    makeFile('one/copy.stl', 'same content');
    const second = makeFile('two/copy.stl', 'same content');
    watch();
    await scanLibrary(db);
    expect(listModels(db)).toHaveLength(2);

    unlinkSync(second);
    const summary = await scanLibrary(db);

    const models = listModels(db);
    expect(summary).toMatchObject({ markedMissing: 1, unchanged: 1 });
    expect(models.filter((m) => m.status === 'present')).toHaveLength(1);
    expect(models.find((m) => m.status === 'missing')?.path).toBe(second);
  });

  it('marks models missing and reports an error when a watched folder disappears', async () => {
    makeFile('gone/a.stl', 'a');
    watch('gone');
    await scanLibrary(db);

    rmSync(path.join(root, 'gone'), { recursive: true });
    const summary = await scanLibrary(db);

    expect(summary.markedMissing).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]).toContain('Cannot read folder');
    expect(listModels(db)[0]?.status).toBe('missing');
  });
});

describe('scanLibrary: never changes your files', () => {
  it('leaves file content, modification times, and folder contents untouched', async () => {
    const a = makeFile('a.stl', 'content a');
    const b = makeFile('sub/b.3mf', 'content b', 1_600_000_000);
    watch();

    const snapshot = () => ({
      files: [a, b].map((file) => ({
        content: readFileSync(file, 'utf8'),
        mtimeMs: statSync(file).mtimeMs,
      })),
      listing: [readdirSync(root).sort(), readdirSync(path.join(root, 'sub')).sort()],
    });
    const before = snapshot();

    await scanLibrary(db);
    await scanLibrary(db);

    expect(snapshot()).toEqual(before);
  });
});

describe('models with several files', () => {
  it('lists the file of a scanned model, matching the model fields', async () => {
    makeFile('benchy.stl', 'benchy');
    watch();

    await scanLibrary(db);

    const [model] = listModels(db);
    expect(model?.files).toHaveLength(1);
    expect(model?.files[0]).toMatchObject({
      path: model?.path,
      name: 'benchy.stl',
      size: model?.size,
      mtimeMs: model?.mtimeMs,
      hash: model?.hash,
      status: 'present',
      missingSince: null,
    });
  });

  it('is missing when any file is missing, and present again when all are back', () => {
    const now = new Date('2026-12-09T12:00:00Z');
    db.prepare(
      `INSERT INTO models (id, name, status, source, first_seen_at, last_seen_at)
       VALUES (1, 'puzzle', 'present', 'scan', 'x', 'x')`,
    ).run();
    const insertFile = db.prepare(
      `INSERT INTO model_files (id, model_id, path, name, size, mtime_ms, hash, status)
       VALUES (?, 1, ?, ?, 1, 1, ?, 'present')`,
    );
    insertFile.run(1, '/p/one.stl', 'one.stl', 'h1');
    insertFile.run(2, '/p/two.stl', 'two.stl', 'h2');

    markFileMissing(db, 2, now);

    expect(listModels(db)[0]).toMatchObject({
      status: 'missing',
      missingSince: now.toISOString(),
      path: '/p/one.stl',
    });
    expect(listModels(db)[0]?.files.map((file) => file.status)).toEqual(['present', 'missing']);

    db.prepare(
      `UPDATE model_files SET status = 'present', missing_since = NULL WHERE id = 2`,
    ).run();
    markFileMissing(db, 1, now);
    expect(listModels(db)[0]?.status).toBe('missing');
  });
});
