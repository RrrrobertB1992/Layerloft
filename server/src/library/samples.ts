import { readdir, readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { DEFAULT_MODEL_EXTENSIONS, type Model } from '@layerloft/shared';

/** Sample files can also be zips, for testing zipped models. */
const SAMPLE_EXTENSIONS = new Set([...DEFAULT_MODEL_EXTENSIONS, '.zip']);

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
          },
        ],
      };
    }),
  );
}
