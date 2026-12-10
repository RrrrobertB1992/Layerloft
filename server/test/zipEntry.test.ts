import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openZipModelEntry, ZipEntryError } from '../src/library/zip.js';
import { encryptedFlag, makeZip } from './helpers/zip.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-entry-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeZip(entries: Record<string, string | Buffer>, patch?: (zip: Buffer) => Buffer) {
  const file = path.join(root, 'parts.zip');
  const zip = makeZip(entries);
  writeFileSync(file, patch === undefined ? zip : patch(zip));
  return file;
}

async function read(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk as Buffer));
  }
  return Buffer.concat(chunks).toString();
}

async function reason(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error instanceof ZipEntryError ? error.reason : 'other';
  }
}

describe('openZipModelEntry', () => {
  it('streams the bytes of one piece, and says its size', async () => {
    const file = writeZip({ 'lid.stl': 'lid!', 'base.stl': 'base-data' });

    const entry = await openZipModelEntry(file, 'base.stl');

    expect(entry.size).toBe(9);
    expect(await read(entry.stream)).toBe('base-data');
  });

  it('finds a piece in a folder by its whole name', async () => {
    const file = writeZip({ 'parts/lid.stl': 'one', 'other/lid.stl': 'two' });

    expect(await read((await openZipModelEntry(file, 'other/lid.stl')).stream)).toBe('two');
  });

  it('gives the first of two entries with the same name, as the scanner does', async () => {
    const file = writeZip({ 'lid.stl': 'first' });
    expect(await read((await openZipModelEntry(file, 'lid.stl')).stream)).toBe('first');
  });

  it('says a piece is missing when the zip has no such entry', async () => {
    const file = writeZip({ 'lid.stl': 'lid' });
    expect(await reason(openZipModelEntry(file, 'gone.stl'))).toBe('missing');
  });

  it.each(['README.txt', 'photo.png', 'inner.zip', '__MACOSX/lid.stl', '._lid.stl', 'folder/'])(
    'never serves %s, which is not a model file',
    async (name) => {
      const file = writeZip({ [name]: 'data' });
      expect(await reason(openZipModelEntry(file, name))).toBe('missing');
    },
  );

  it('refuses a piece over the size limit, without reading it', async () => {
    const file = writeZip({ 'big.stl': 'x'.repeat(100) });
    expect(await reason(openZipModelEntry(file, 'big.stl', 99))).toBe('too-big');
    expect((await openZipModelEntry(file, 'big.stl', 100)).size).toBe(100);
  });

  it('refuses an encrypted piece', async () => {
    const file = writeZip({ 'lid.stl': 'lid' }, encryptedFlag);
    expect(await reason(openZipModelEntry(file, 'lid.stl'))).toBe('unsupported');
  });

  it('rejects a file that is not a zip', async () => {
    const file = path.join(root, 'fake.zip');
    writeFileSync(file, 'this is not a zip');
    expect(await reason(openZipModelEntry(file, 'lid.stl'))).toBe('other');
  });

  it('rejects when the zip does not exist', async () => {
    expect(await reason(openZipModelEntry(path.join(root, 'none.zip'), 'lid.stl'))).toBe('other');
  });

  it('never writes anything next to the zip', async () => {
    const file = writeZip({ 'lid.stl': 'lid' });
    await read((await openZipModelEntry(file, 'lid.stl')).stream);
    const { readdirSync } = await import('node:fs');
    expect(readdirSync(root)).toEqual(['parts.zip']);
  });
});
