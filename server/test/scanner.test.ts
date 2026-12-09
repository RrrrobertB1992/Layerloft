import { DEFAULT_FOLDER_EXTENSIONS, DEFAULT_MODEL_EXTENSIONS } from '@layerloft/shared';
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
import { addFolder, listModels, markFileMissing, removeFolder } from '../src/library/repository.js';
import { hashFile, scanLibrary } from '../src/library/scanner.js';
import { makeZip } from './helpers/zip.js';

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
function makeFile(
  relativePath: string,
  content: string | Buffer,
  mtimeSeconds = 1_700_000_000,
): string {
  const fullPath = path.join(root, relativePath);
  mkdirSync(path.dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content);
  utimesSync(fullPath, mtimeSeconds, mtimeSeconds);
  return fullPath;
}

function watch(
  relativePath = '.',
  recursive = true,
  extensions: readonly string[] = DEFAULT_FOLDER_EXTENSIONS,
): void {
  addFolder(
    db,
    {
      path: path.resolve(root, relativePath),
      recursive,
      extensions: [...extensions],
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

/** Creates a zip file with the given entries and a fixed modification time. */
function makeZipFile(
  relativePath: string,
  entries: Record<string, string>,
  mtimeSeconds = 1_700_000_000,
): string {
  return makeFile(relativePath, makeZip(entries), mtimeSeconds);
}

function partNames(modelName: string): string[] {
  const model = listModels(db).find((candidate) => candidate.name === modelName);
  return (model?.files[0]?.parts ?? []).map((part) => part.name);
}

describe('zip models', () => {
  it('makes one model from a zip, hashes the zip as a whole, and lists the model files inside', async () => {
    const zip = makeZipFile('puzzle.zip', {
      'one.stl': 'one',
      'two.stl': 'twotwo',
      'a.png': 'png',
    });
    watch();

    const summary = await scanLibrary(db);

    expect(summary).toMatchObject({ added: 1, errors: [] });
    const models = listModels(db);
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({ name: 'puzzle.zip', status: 'present', source: 'scan' });
    expect(models[0]?.files).toHaveLength(1);
    expect(models[0]?.files[0]?.hash).toBe(await hashFile(zip));
    expect(partNames('puzzle.zip')).toEqual(['one.stl', 'two.stl']);
    expect(models[0]?.files[0]?.parts.map((part) => part.size)).toEqual([3, 6]);
  });

  it('never extracts the zip', async () => {
    makeZipFile('puzzle.zip', { 'one.stl': 'one' });
    watch();

    await scanLibrary(db);

    expect(readdirSync(root)).toEqual(['puzzle.zip']);
  });

  it('treats the same model file in two zips as two separate models', async () => {
    makeZipFile('a.zip', { 'lid.stl': 'same lid' });
    makeZipFile('b.zip', { 'lid.stl': 'same lid' });
    watch();

    await scanLibrary(db);

    expect(names()).toEqual(['a.zip', 'b.zip']);
    expect(partNames('a.zip')).toEqual(['lid.stl']);
    expect(partNames('b.zip')).toEqual(['lid.stl']);
  });

  it('does not make a model from a zip with no model files, and picks it up if one is added later', async () => {
    makeZipFile('photos.zip', { 'cat.png': 'png' });
    watch();

    const first = await scanLibrary(db);
    expect(first).toMatchObject({ added: 0, errors: [] });
    expect(names()).toEqual([]);

    makeZipFile('photos.zip', { 'cat.png': 'png', 'cat.stl': 'cat' }, 1_700_000_100);
    const second = await scanLibrary(db);

    expect(second).toMatchObject({ added: 1, errors: [] });
    expect(partNames('photos.zip')).toEqual(['cat.stl']);
  });

  it('reports a zip it cannot read and skips it, then adds it once it is complete', async () => {
    const whole = makeZip({ 'lid.stl': 'lid' });
    makeFile('half.zip', whole.subarray(0, 40));
    watch();

    const first = await scanLibrary(db);
    expect(first.added).toBe(0);
    expect(first.errors).toHaveLength(1);
    expect(first.errors[0]).toContain('half.zip');
    expect(names()).toEqual([]);

    makeFile('half.zip', whole, 1_700_000_100);
    const second = await scanLibrary(db);

    expect(second).toMatchObject({ added: 1, errors: [] });
    expect(partNames('half.zip')).toEqual(['lid.stl']);
  });

  it('does not read an unchanged zip again', async () => {
    makeZipFile('puzzle.zip', { 'one.stl': 'one' });
    watch();
    const now = () => new Date('2026-12-09T12:00:00Z');
    await scanLibrary(db, { now });
    const before = listModels(db)[0];

    const summary = await scanLibrary(db, { now });

    expect(summary).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
    expect(listModels(db)[0]).toEqual(before);
  });

  it('updates the model files when the zip changes, and keeps the model', async () => {
    makeZipFile('puzzle.zip', { 'one.stl': 'one', 'two.stl': 'two' });
    watch();
    await scanLibrary(db);
    const id = listModels(db)[0]?.id;

    makeZipFile('puzzle.zip', { 'two.stl': 'two', 'three.stl': 'three' }, 1_700_000_100);
    const summary = await scanLibrary(db);

    expect(summary).toMatchObject({ added: 0, updated: 1, errors: [] });
    expect(listModels(db)[0]?.id).toBe(id);
    expect(partNames('puzzle.zip')).toEqual(['three.stl', 'two.stl']);
  });

  it('keeps a model as it was when its zip becomes unreadable, and reports it', async () => {
    const zip = makeZipFile('puzzle.zip', { 'one.stl': 'one' });
    watch();
    await scanLibrary(db);
    const before = listModels(db)[0];

    writeFileSync(zip, 'half-written');
    utimesSync(zip, 1_700_000_100, 1_700_000_100);
    const summary = await scanLibrary(db);

    expect(summary.errors).toHaveLength(1);
    expect(summary).toMatchObject({ updated: 0, markedMissing: 0 });
    expect(listModels(db)[0]).toEqual(before);
  });

  it('follows a moved zip by its hash and keeps its model files', async () => {
    const zip = makeZipFile('old/puzzle.zip', { 'one.stl': 'one' });
    watch();
    await scanLibrary(db);
    const id = listModels(db)[0]?.id;

    mkdirSync(path.join(root, 'new'));
    renameSync(zip, path.join(root, 'new', 'puzzle.zip'));
    const summary = await scanLibrary(db);

    expect(summary).toMatchObject({ added: 0, moved: 1, markedMissing: 0 });
    expect(listModels(db)[0]).toMatchObject({ id, status: 'present' });
    expect(listModels(db)[0]?.path).toBe(path.join(root, 'new', 'puzzle.zip'));
    expect(partNames('puzzle.zip')).toEqual(['one.stl']);
  });

  it('marks a deleted zip missing, keeps its model files, and restores it when it returns', async () => {
    const zip = makeZipFile('puzzle.zip', { 'one.stl': 'one' });
    watch();
    await scanLibrary(db);
    const content = readFileSync(zip);

    unlinkSync(zip);
    const gone = await scanLibrary(db);
    expect(gone.markedMissing).toBe(1);
    expect(listModels(db)[0]?.status).toBe('missing');
    expect(partNames('puzzle.zip')).toEqual(['one.stl']);

    makeFile('puzzle.zip', content);
    const back = await scanLibrary(db);
    expect(back).toMatchObject({ restored: 1, added: 0 });
    expect(listModels(db)[0]?.status).toBe('present');
  });

  it('ignores zips in a folder whose file types do not include .zip', async () => {
    makeZipFile('puzzle.zip', { 'one.stl': 'one' });
    makeFile('loose.stl', 'loose');
    watch('.', true, DEFAULT_MODEL_EXTENSIONS);

    await scanLibrary(db);

    expect(names()).toEqual(['loose.stl']);
  });

  it('removes the model files of a zip when its folder is removed', async () => {
    makeZipFile('puzzle.zip', { 'one.stl': 'one' });
    watch();
    await scanLibrary(db);
    const folderId = (db.prepare('SELECT id FROM folders').get() as { id: number }).id;

    const result = removeFolder(db, folderId);

    expect(result).toEqual({ removedModels: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM model_parts').get()).toEqual({ n: 0 });
  });
});
