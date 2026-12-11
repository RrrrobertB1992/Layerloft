import { createWriteStream } from 'node:fs';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  demoInfoPath,
  demoPartInfoPath,
  demoPartMaterialsPath,
  demoPartPath,
  demoPartPicturePath,
  demoPicturePath,
  type FileInfoResponse,
  type SamplesResponse,
} from '@layerloft/shared';
import { listSamples } from './samples.js';
import { generateThumbnails } from '../thumbnails/generate.js';
import { loadMaterials, readHeadOfZipEntry, zipReader } from '../thumbnails/materials.js';
import { MAX_NESTED_THREE_MF_BYTES } from './fileInfo.js';
import { readThreeMfContents, readThreeMfPicture, type ThreeMfContents } from './threeMfInfo.js';
import { openZipModelEntry, readZipModelEntry } from './zip.js';

/** Where the sample files are served from in the demo, next to `demo-data.json`. */
const DEMO_SAMPLES_DIR = 'samples';

/**
 * Where the thumbnails of the samples are, in the demo's output folder, in the
 * same layout as the data folder of the server (`thumbnailFolder`).
 */
export const DEMO_THUMBNAILS_DIR = 'files';

/** The name of the file with the sample list, in the demo's output folder. */
export const DEMO_DATA_FILE = 'demo-data.json';

/**
 * Writes what a 3MF says about itself, and its project pictures, into the demo,
 * under the paths that `infoPath` and `picturePath` give. Nothing is written for a
 * file that can't be read.
 */
async function exportInfo(
  outDir: string,
  contents: ThreeMfContents,
  source: string | Buffer,
  infoPath: string,
  picturePath: (picture: { index: number; name: string }) => string,
): Promise<void> {
  const pictures = contents.pictures.map((picture, index) => ({
    index,
    name: picture.name.slice(picture.name.lastIndexOf('/') + 1),
    size: picture.size,
  }));
  const response: FileInfoResponse = { info: contents.info, pictures };
  const infoFile = path.join(outDir, infoPath);
  await mkdir(path.dirname(infoFile), { recursive: true });
  await writeFile(infoFile, `${JSON.stringify(response, null, 2)}\n`);
  for (const [index, entry] of contents.pictures.entries()) {
    const data = await readThreeMfPicture(source, entry.name);
    const picture = pictures[index];
    if (data !== null && picture !== undefined) {
      const target = path.join(outDir, picturePath(picture));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data);
    }
  }
}

/** Writes what a sample 3MF says about itself, and its project pictures, into the demo. A file that can't be read gets none. */
async function exportFileInfo(outDir: string, file: { id: number; path: string }): Promise<void> {
  let contents;
  try {
    contents = await readThreeMfContents(file.path);
  } catch (error) {
    console.warn(`Cannot read the information in ${file.path}: ${String(error)}`);
    return;
  }
  await exportInfo(outDir, contents, file.path, demoInfoPath(file.id), (picture) =>
    demoPicturePath(file.id, picture),
  );
}

/** The same for each 3MF inside a sample zip. */
async function exportPartInfo(
  outDir: string,
  zipPath: string,
  parts: { id: number; name: string }[],
): Promise<void> {
  for (const part of parts.filter((candidate) => candidate.name.toLowerCase().endsWith('.3mf'))) {
    try {
      const data = await readZipModelEntry(zipPath, part.name, MAX_NESTED_THREE_MF_BYTES);
      const contents = await readThreeMfContents(data);
      await exportInfo(outDir, contents, data, demoPartInfoPath(part.id), (picture) =>
        demoPartPicturePath(part.id, picture),
      );
    } catch (error) {
      console.warn(`Cannot read the information in ${part.name} in ${zipPath}: ${String(error)}`);
    }
  }
}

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
 * What each sample 3MF says about itself is written to `info/<id>.json`, and
 * its project pictures are unpacked to `pictures/<id>/<number>.<type>` (see
 * `demoInfoPath` and `demoPicturePath`), so the demo shows them without a server.
 * The same goes for each 3MF inside a sample zip (`demoPartInfoPath` and
 * `demoPartPicturePath`).
 *
 * A thumbnail of each sample is drawn into `files`, the same way the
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
  for (const sample of samples) {
    for (const file of sample.files) {
      if (file.name.toLowerCase().endsWith('.3mf')) {
        await exportFileInfo(outDir, file);
      } else if (file.name.toLowerCase().endsWith('.zip')) {
        await exportPartInfo(outDir, file.path, file.parts);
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
