import { lstat, open, readFile } from 'node:fs/promises';
import path from 'node:path';
import { objMaterialLibraries } from '@layerloft/shared/threeMf';
import { openZipMaterialEntry, openZipModelEntry } from '../library/zip.js';

/** A material library (`.mtl`) bigger than this is not read. */
export const MAX_MATERIAL_BYTES = 1024 * 1024;

/** The `mtllib` lines of an OBJ are in the first part of it, so that is all that is read of it. */
const HEAD_BYTES = 64 * 1024;

/** Reads the text of the material library with this name, or null if there is none to use. */
export type MaterialReader = (name: string) => Promise<string | null>;

/**
 * A name that is only a file name, ending in `.mtl`. Anything with a folder in
 * it is refused, so an OBJ can't make Layerloft read a file elsewhere.
 */
function isPlainMaterialName(name: string): boolean {
  return (
    name !== '' &&
    !/[\\/\0]/.test(name) &&
    name !== '.' &&
    name !== '..' &&
    path.extname(name).toLowerCase() === '.mtl'
  );
}

/**
 * The text of the material libraries that the start of an OBJ asks for, one
 * after the other, or an empty text if there are none. A library that can't
 * be found or read is skipped.
 */
export async function loadMaterials(objHead: string, read: MaterialReader): Promise<string> {
  const texts: string[] = [];
  for (const name of objMaterialLibraries(objHead)) {
    if (!isPlainMaterialName(name)) {
      continue;
    }
    try {
      const text = await read(name);
      if (text !== null) {
        texts.push(text);
      }
    } catch {
      // A library that is gone or can't be read just means no colors from it.
    }
  }
  return texts.join('\n');
}

/** The start of an OBJ, cut at the end of its last whole line. */
export function headOf(data: Buffer): string {
  const head = data.subarray(0, HEAD_BYTES).toString('utf8');
  return data.length > HEAD_BYTES ? head.slice(0, head.lastIndexOf('\n') + 1) : head;
}

/** Reads the start of a file, and no more of it. */
export async function readHeadOfFile(filePath: string): Promise<string> {
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return headOf(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

/** Looks for a material library next to the OBJ, in the same folder. It is only read. */
export function siblingReader(objPath: string): MaterialReader {
  return async (name) => {
    const libraryPath = path.join(path.dirname(objPath), name);
    const info = await lstat(libraryPath);
    // A symbolic link, or anything that is not a file, is never followed.
    if (!info.isFile() || info.size > MAX_MATERIAL_BYTES) {
      return null;
    }
    return readFile(libraryPath, 'utf8');
  };
}

async function collectText(stream: AsyncIterable<unknown>, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer);
    length += (chunk as Buffer).length;
    if (length >= limit) {
      (stream as { destroy?: () => void }).destroy?.();
      break;
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** The start of one OBJ inside a zip. Only that much of the entry is unpacked. */
export async function readHeadOfZipEntry(zipPath: string, pieceName: string): Promise<string> {
  const entry = await openZipModelEntry(zipPath, pieceName);
  return headOf(Buffer.from(await collectText(entry.stream, HEAD_BYTES), 'utf8'));
}

/** Looks for a material library inside the zip, next to the OBJ and then at the top of the zip. */
export function zipReader(zipPath: string, pieceName: string): MaterialReader {
  const folder = path.posix.dirname(pieceName);
  return async (name) => {
    const candidates = folder === '.' ? [name] : [path.posix.join(folder, name), name];
    for (const candidate of candidates) {
      try {
        const entry = await openZipMaterialEntry(zipPath, candidate, MAX_MATERIAL_BYTES);
        return await collectText(entry.stream, MAX_MATERIAL_BYTES + 1);
      } catch {
        // Not there. Try the next place.
      }
    }
    return null;
  };
}
