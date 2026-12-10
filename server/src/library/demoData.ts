import { cp, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SamplesResponse } from '@layerloft/shared';
import { listSamples } from './samples.js';

/** Where the sample files are served from in the demo, next to `demo-data.json`. */
const DEMO_SAMPLES_DIR = 'samples';

/** The name of the file with the sample list, in the demo's output folder. */
export const DEMO_DATA_FILE = 'demo-data.json';

/**
 * Prepares the static demo: writes the list of sample models, as the real
 * server would answer `GET /api/samples`, to `demo-data.json` in `outDir`, and
 * copies the sample files next to it. The list comes from the real sample
 * code, so the demo shows what Layerloft really finds in each sample, such as
 * the model files inside a zip.
 *
 * Paths in the list are relative (`samples/traffic-cone.stl`), so the build
 * machine's folders do not end up in the demo, and they match the copied files.
 * Only reads from `samplesDir`.
 */
export async function exportDemoData(samplesDir: string, outDir: string): Promise<number> {
  const samples = await listSamples(samplesDir);
  const relative = (absolute: string): string => `${DEMO_SAMPLES_DIR}/${path.basename(absolute)}`;

  const response: SamplesResponse = {
    samples: samples.map((sample) => ({
      ...sample,
      path: relative(sample.path),
      files: sample.files.map((file) => ({ ...file, path: relative(file.path) })),
    })),
  };

  await mkdir(outDir, { recursive: true });
  await cp(samplesDir, path.join(outDir, DEMO_SAMPLES_DIR), { recursive: true });
  await writeFile(path.join(outDir, DEMO_DATA_FILE), `${JSON.stringify(response, null, 2)}\n`);
  return samples.length;
}
