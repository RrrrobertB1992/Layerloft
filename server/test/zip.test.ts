import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listZipModels } from '../src/library/zip.js';
import { makeZip } from './helpers/zip.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-zip-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeZip(name: string, entries: Record<string, string | Buffer>): string {
  const file = path.join(root, name);
  writeFileSync(file, makeZip(entries));
  return file;
}

describe('listZipModels', () => {
  it('lists the model files with their sizes, sorted by name', async () => {
    const file = writeZip('parts.zip', {
      'lid.stl': 'lid!',
      'base.3MF': 'base-data',
      'inner/gear.obj': 'gear',
      'a.step': '',
    });

    expect(await listZipModels(file)).toEqual([
      { name: 'a.step', size: 0 },
      { name: 'base.3MF', size: 9 },
      { name: 'inner/gear.obj', size: 4 },
      { name: 'lid.stl', size: 4 },
    ]);
  });

  it('ignores folders, other file types, nested zips and macOS resource-fork files', async () => {
    const file = writeZip('mixed.zip', {
      'parts/': '',
      'parts/lid.stl': 'lid',
      'photo.png': 'png',
      'README.txt': 'read me',
      'nested.zip': 'zip',
      '__MACOSX/parts/._lid.stl': 'fork',
      'parts/._base.stl': 'fork',
    });

    expect(await listZipModels(file)).toEqual([{ name: 'parts/lid.stl', size: 3 }]);
  });

  it('returns an empty list for a zip with no model files', async () => {
    const file = writeZip('photos.zip', { 'cat.png': 'png', 'notes.txt': 'notes' });

    expect(await listZipModels(file)).toEqual([]);
  });

  it('rejects a file that is not a zip', async () => {
    const file = path.join(root, 'fake.zip');
    writeFileSync(file, 'this is not a zip file at all, it is just some text');

    await expect(listZipModels(file)).rejects.toThrow();
  });

  it('rejects a zip file that is cut short', async () => {
    const file = path.join(root, 'cut.zip');
    writeFileSync(file, makeZip({ 'lid.stl': 'lid' }).subarray(0, 40));

    await expect(listZipModels(file)).rejects.toThrow();
  });

  it('rejects a file that does not exist', async () => {
    await expect(listZipModels(path.join(root, 'missing.zip'))).rejects.toThrow();
  });
});
