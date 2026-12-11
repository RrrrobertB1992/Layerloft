import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import {
  hasSlicerColors,
  needed3mfFile,
  parse3mfFiles,
  SLICER_MODEL_SETTINGS,
  SLICER_PROJECT_SETTINGS,
  type Mesh as TriangleMesh,
} from '@layerloft/shared/threeMf';

const toMap = (files: Record<string, Uint8Array>): Map<string, Uint8Array> =>
  new Map(Object.entries(files));

/**
 * The shape and colors of a 3MF that OrcaSlicer or Bambu Studio saved: the
 * colors of its filaments, painted areas included, and without the modifiers
 * and other shapes that only change how it is printed. Null for any other
 * 3MF. Reads the two small settings files first, so a plain 3MF is not
 * unpacked twice. Throws if the file is a slicer file but can't be read.
 */
export function readSlicerMesh(data: ArrayBuffer): TriangleMesh | null {
  const bytes = new Uint8Array(data);
  const settings = toMap(
    unzipSync(bytes, {
      filter: (file) =>
        file.name === SLICER_MODEL_SETTINGS || file.name === SLICER_PROJECT_SETTINGS,
    }),
  );
  if (
    !hasSlicerColors(settings.get(SLICER_MODEL_SETTINGS), settings.get(SLICER_PROJECT_SETTINGS))
  ) {
    return null;
  }
  return parse3mfFiles(toMap(unzipSync(bytes, { filter: (file) => needed3mfFile(file.name) })));
}
