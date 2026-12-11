import { createWriteStream } from 'node:fs';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { demoPartMaterialsPath, demoPartPath, type SamplesResponse } from '@layerloft/shared';
import { listSamples } from './samples.js';
import { generateThumbnails } from '../thumbnails/generate.js';
import { loadMaterials, readHeadOfZipEntry, zipReader } from '../thumbnails/materials.js';
import { openZipModelEntry } from './zip.js';

/** Where the sample files are served from in the demo, next to `demo-data.json`. */
const DEMO_SAMPLES_DIR = 'samples';

/** Where the thumbnails of the samples are, in the demo's output folder. They are named `<hash>.png`. */
export const DEMO_THUMBNAILS_DIR = 'thumbnails';

/** The name of the file with the sample list, in the demo's output folder. */
export const DEMO_DATA_FILE = 'demo-data.json';

/**
 * Prepares the static demo: writes the list of sample models, as the real
 * server would answer `GET /api/samples`, to `demo-data.json` in `outDir`, and
 * copies the sample files next to it. The list comes from the real sample
 * code, so the demo shows what Layerloft really finds in each sample, such as
 * the model files inside a zip.
 *
 * The model files inside sample zips are unpacked too, one file each, so the
 * demo can show a piece without a server. They are named by `demoPartPath`.
 *
 * A thumbnail of each sample is drawn into `thumbnails`, the same way the
 * server draws them after a scan.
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
  for (const sample of samples) {
    for (const file of sample.files) {
      for (const part of file.parts) {
        const target = path.join(outDir, demoPartPath(part));
        await mkdir(path.dirname(target), { recursive: true });
        const entry = await openZipModelEntry(file.path, part.name);
        await pipeline(entry.stream, createWriteStream(target));
        if (part.name.toLowerCase().endsWith('.obj')) {
          // The material library the server would find for this OBJ, so the demo shows its colors.
          const head = await readHeadOfZipEntry(file.path, part.name);
          const materials = await loadMaterials(head, zipReader(file.path, part.name));
          if (materials !== '') {
            await writeFile(path.join(outDir, demoPartMaterialsPath(part)), materials);
          }
        }
      }
    }
  }
  // A sample that can't be drawn just keeps the cube icon in the demo.
  await generateThumbnails(
    path.join(outDir, DEMO_THUMBNAILS_DIR),
    samples.flatMap((sample) =>
      sample.files.map((file) => ({
        hash: file.hash,
        path: file.path,
        name: file.name,
        parts: file.parts,
      })),
    ),
    { onError: (message) => console.warn(message) },
  );
  await writeFile(path.join(outDir, DEMO_DATA_FILE), `${JSON.stringify(response, null, 2)}\n`);
  return samples.length;
}
