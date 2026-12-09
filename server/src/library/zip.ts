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
