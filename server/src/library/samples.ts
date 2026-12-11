import { readdir, readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  DEFAULT_MODEL_EXTENSIONS,
  ZIP_EXTENSION,
  type Model,
  type ModelPart,
} from '@layerloft/shared';
import { pieceThumbnailHash } from '../thumbnails/pieceHash.js';
import { listZipModels } from './zip.js';

/** Sample files can also be zips, for testing zipped models. */
const SAMPLE_EXTENSIONS = new Set([...DEFAULT_MODEL_EXTENSIONS, ZIP_EXTENSION]);

/**
 * The model files inside a sample zip. A sample that is not a readable zip has
 * none. Part ids are negative, like sample ids, so they never clash with parts
 * in the library database.
 */
async function listSampleParts(
  filePath: string,
  fileHash: string,
  sampleId: number,
): Promise<ModelPart[]> {
  if (path.extname(filePath).toLowerCase() !== ZIP_EXTENSION) {
    return [];
  }
  try {
    const parts = await listZipModels(filePath);
    return parts.map((part, position) => ({
      id: sampleId * 10_000 - position,
      ...part,
      thumbnail: pieceThumbnailHash(fileHash, part.name),
    }));
  } catch {
    return [];
  }
}

/**
 * Lists the sample models in a folder. Samples are not stored in the library
 * database. They get negative ids so they never clash with library models.
 * A folder that does not exist simply has no samples.
 */
export async function listSamples(dir: string): Promise<Model[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  const names = entries
    .filter(
      (entry) => entry.isFile() && SAMPLE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()),
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  return Promise.all(
    names.map(async (name, index): Promise<Model> => {
      const filePath = path.join(dir, name);
      const [info, content] = await Promise.all([stat(filePath), readFile(filePath)]);
      const hash = createHash('sha256').update(content).digest('hex');
      const modified = info.mtime.toISOString();
      const parts = await listSampleParts(filePath, hash, -(index + 1));
      return {
        id: -(index + 1),
        path: filePath,
        name,
        size: info.size,
        mtimeMs: info.mtimeMs,
        hash,
        status: 'present',
        source: 'sample',
        firstSeenAt: modified,
        lastSeenAt: modified,
        missingSince: null,
        tags: [],
        hasNotes: false,
        files: [
          {
            id: -(index + 1),
            path: filePath,
            name,
            size: info.size,
            mtimeMs: info.mtimeMs,
            hash,
            status: 'present',
            missingSince: null,
            parts,
          },
        ],
      };
    }),
  );
}
