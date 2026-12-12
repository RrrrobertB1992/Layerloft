import type { Readable } from 'node:stream';
import path from 'node:path';
import { DEFAULT_MODEL_EXTENSIONS, type ModelPartInfo } from '@layerloft/shared';
import yauzl from 'yauzl';

/** A zip with more entries than this is refused, so a hostile zip cannot use up memory. */
const MAX_ZIP_ENTRIES = 20_000;

const MODEL_EXTENSIONS = new Set(DEFAULT_MODEL_EXTENSIONS);

/**
 * True if a zip entry is a model file. Folders, other file types (images,
 * readmes, nested zips) and the resource-fork files that macOS adds to zips
 * (`__MACOSX/` and names starting with `._`) are not.
 */
function isModelEntry(fileName: string): boolean {
  if (fileName.endsWith('/')) {
    return false;
  }
  const parts = fileName.split('/');
  if (parts[0] === '__MACOSX') {
    return false;
  }
  const base = parts[parts.length - 1] ?? '';
  return !base.startsWith('._') && MODEL_EXTENSIONS.has(path.extname(base).toLowerCase());
}

/**
 * Lists the model files inside a zip, sorted by name. Only the zip's index is
 * read: nothing is extracted or decompressed, and the zip is never modified.
 * Rejects if the file is not a readable zip.
 */
export function listZipModels(zipPath: string): Promise<ModelPartInfo[]> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openError, zipfile) => {
      if (openError !== null) {
        reject(openError);
        return;
      }
      if (zipfile.entryCount > MAX_ZIP_ENTRIES) {
        zipfile.close();
        reject(new Error(`The zip has too many entries (more than ${MAX_ZIP_ENTRIES}).`));
        return;
      }

      const parts = new Map<string, ModelPartInfo>();
      zipfile.on('error', reject);
      zipfile.on('end', () => {
        resolve([...parts.values()].sort((a, b) => a.name.localeCompare(b.name)));
      });
      zipfile.on('entry', (entry: yauzl.Entry) => {
        // A zip may repeat a name. Keep the first one.
        if (isModelEntry(entry.fileName) && !parts.has(entry.fileName)) {
          parts.set(entry.fileName, { name: entry.fileName, size: entry.uncompressedSize });
        }
        zipfile.readEntry();
      });
      zipfile.readEntry();
    });
  });
}

/** One piece in a zip is refused above this size, whatever the viewer allows. */
export const MAX_PART_BYTES = 200 * 1024 * 1024;

/** Why a piece of a zip could not be opened. */
export class ZipEntryError extends Error {
  constructor(
    readonly reason: 'missing' | 'too-big' | 'unsupported',
    message: string,
  ) {
    super(message);
  }
}

export interface ZipEntryStream {
  /** The unpacked bytes of the entry. */
  stream: Readable;
  /** The size of the entry, as the zip says. The stream errors if the real size differs. */
  size: number;
}

/**
 * Opens one model file inside a zip and streams it unpacked. Nothing is
 * written to disk, only that one entry is unpacked, and the zip is never
 * modified. The entry is found by its exact name, so only a name that
 * `listZipModels` can return is served. Rejects with a `ZipEntryError` when the
 * entry is gone, too big, encrypted, or packed in a way that is not supported.
 */
export function openZipModelEntry(
  zipPath: string,
  entryName: string,
  maxBytes = MAX_PART_BYTES,
): Promise<ZipEntryStream> {
  return openZipEntry(zipPath, entryName, maxBytes, isModelEntry);
}

/**
 * One model file inside a zip, unpacked into memory, for reading a 3MF that is
 * inside a zip. Refused (a `ZipEntryError`) above `maxBytes`, and also if the
 * entry turns out to be bigger than the zip said. Nothing is written to disk.
 */
export async function readZipModelEntry(
  zipPath: string,
  entryName: string,
  maxBytes: number,
): Promise<Buffer> {
  const { stream } = await openZipModelEntry(zipPath, entryName, maxBytes);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const piece = chunk as Buffer;
    total += piece.length;
    if (total > maxBytes) {
      stream.destroy();
      throw new ZipEntryError('too-big', 'That piece is bigger than the zip said.');
    }
    chunks.push(piece);
  }
  return Buffer.concat(chunks);
}

/**
 * True if a zip entry is a material library (`.mtl`) that goes with an OBJ.
 * Folders and macOS resource-fork files are not.
 */
function isMaterialEntry(fileName: string): boolean {
  if (fileName.endsWith('/') || fileName.split('/')[0] === '__MACOSX') {
    return false;
  }
  const base = fileName.split('/').pop() ?? '';
  return !base.startsWith('._') && path.extname(base).toLowerCase() === '.mtl';
}

/** Like `openZipModelEntry`, for the material library of an OBJ. */
export function openZipMaterialEntry(
  zipPath: string,
  entryName: string,
  maxBytes: number,
): Promise<ZipEntryStream> {
  return openZipEntry(zipPath, entryName, maxBytes, isMaterialEntry);
}

/** The picture types a zip's own picture may be. */
const PICTURE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/** Words in a picture's name that say it is meant as the cover of the zip. */
const COVER_WORDS = /cover|thumb|preview/i;

/**
 * True if a zip entry is a picture (PNG, JPEG, or WebP) of the zip itself.
 * Folders and macOS resource-fork files are not.
 */
function isPictureEntry(fileName: string): boolean {
  if (fileName.endsWith('/') || fileName.split('/')[0] === '__MACOSX') {
    return false;
  }
  const base = fileName.split('/').pop() ?? '';
  return !base.startsWith('._') && PICTURE_EXTENSIONS.has(path.extname(base).toLowerCase());
}

/**
 * The picture a zip holds that best stands for it, or null if it holds none.
 * A picture with cover, thumb, or preview in its name comes first. Otherwise,
 * the first picture by name. Pictures over `maxBytes`, and encrypted ones, are
 * left out. Only the zip's index is read.
 */
export function findZipPicture(zipPath: string, maxBytes: number): Promise<ModelPartInfo | null> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openError, zipfile) => {
      if (openError !== null) {
        reject(openError);
        return;
      }
      if (zipfile.entryCount > MAX_ZIP_ENTRIES) {
        zipfile.close();
        resolve(null);
        return;
      }
      const pictures = new Map<string, ModelPartInfo>();
      zipfile.on('error', reject);
      zipfile.on('end', () => {
        const base = (name: string) => name.split('/').pop() ?? name;
        const sorted = [...pictures.values()].sort(
          (a, b) =>
            Number(!COVER_WORDS.test(base(a.name))) - Number(!COVER_WORDS.test(base(b.name))) ||
            a.name.localeCompare(b.name),
        );
        resolve(sorted[0] ?? null);
      });
      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (
          isPictureEntry(entry.fileName) &&
          !pictures.has(entry.fileName) &&
          !entry.isEncrypted() &&
          entry.uncompressedSize > 0 &&
          entry.uncompressedSize <= maxBytes
        ) {
          pictures.set(entry.fileName, { name: entry.fileName, size: entry.uncompressedSize });
        }
        zipfile.readEntry();
      });
      zipfile.readEntry();
    });
  });
}

/** Like `openZipModelEntry`, for a picture that `findZipPicture` named. */
export function openZipPictureEntry(
  zipPath: string,
  entryName: string,
  maxBytes: number,
): Promise<ZipEntryStream> {
  return openZipEntry(zipPath, entryName, maxBytes, isPictureEntry);
}

function openZipEntry(
  zipPath: string,
  entryName: string,
  maxBytes: number,
  allowed: (fileName: string) => boolean,
): Promise<ZipEntryStream> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openError, zipfile) => {
      if (openError !== null) {
        reject(openError);
        return;
      }
      if (zipfile.entryCount > MAX_ZIP_ENTRIES) {
        zipfile.close();
        reject(new Error(`The zip has too many entries (more than ${MAX_ZIP_ENTRIES}).`));
        return;
      }

      let settled = false;
      const fail = (error: Error) => {
        if (!settled) {
          settled = true;
          zipfile.close();
          reject(error);
        }
      };
      zipfile.on('error', fail);
      zipfile.on('end', () =>
        fail(new ZipEntryError('missing', 'That piece is no longer in the zip.')),
      );
      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName !== entryName || !allowed(entry.fileName)) {
          zipfile.readEntry();
          return;
        }
        if (entry.isEncrypted()) {
          fail(new ZipEntryError('unsupported', 'That piece is encrypted.'));
          return;
        }
        if (entry.uncompressedSize > maxBytes) {
          fail(new ZipEntryError('too-big', 'That piece is too big to preview.'));
          return;
        }
        zipfile.openReadStream(entry, (streamError, stream) => {
          if (streamError !== null) {
            fail(
              new ZipEntryError(
                'unsupported',
                'That piece is packed in a way Layerloft can’t read.',
              ),
            );
            return;
          }
          settled = true;
          // The file closes by itself once the stream is done.
          zipfile.close();
          resolve({ stream, size: entry.uncompressedSize });
        });
      });
      zipfile.readEntry();
    });
  });
}
