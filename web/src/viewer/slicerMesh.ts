import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Object3D,
} from 'three';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import {
  hasSlicerColors,
  needed3mfFile,
  parse3mfFiles,
  SLICER_MODEL_SETTINGS,
  SLICER_PROJECT_SETTINGS,
  type Mesh as TriangleMesh,
} from '@layerloft/shared/threeMf';

const PLAIN_COLOR = 0xb8c4d6;

const slicerFlag = 'slicerColors';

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

/**
 * A three.js object for the mesh, with the color of each triangle. It can be
 * switched to the plain color with `showSlicerColors`.
 */
export function slicerObject(mesh: TriangleMesh): Mesh {
  const triangles = mesh.positions.length / 9;
  // The colors are sRGB in the file, and three.js wants them in its working space.
  const linear = new Map<number, [number, number, number]>();
  const colors = new Float32Array(triangles * 9);
  const scratch = new Color();
  for (let t = 0; t < triangles; t++) {
    const r = mesh.colors[t * 3] as number;
    const g = mesh.colors[t * 3 + 1] as number;
    const b = mesh.colors[t * 3 + 2] as number;
    const key = (r << 16) | (g << 8) | b;
    let value = linear.get(key);
    if (value === undefined) {
      scratch.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
      value = [scratch.r, scratch.g, scratch.b];
      linear.set(key, value);
    }
    for (let corner = 0; corner < 3; corner++) {
      colors.set(value, t * 9 + corner * 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  // Not indexed, so each triangle is flat, as in the thumbnails.
  geometry.computeVertexNormals();
  const object = new Mesh(
    geometry,
    new MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.1,
    }),
  );
  object.userData[slicerFlag] = true;
  return object;
}

/** True if the object, or anything inside it, has the colors of a slicer file. */
export function hasSlicerObject(object: Object3D): boolean {
  let found = false;
  object.traverse((child) => {
    if (child.userData[slicerFlag] === true) {
      found = true;
    }
  });
  return found;
}

/** Shows the colors of the slicer, or the plain color instead. Everything else is left alone. */
export function showSlicerColors(object: Object3D, on: boolean): void {
  object.traverse((child) => {
    if (child.userData[slicerFlag] !== true) {
      return;
    }
    const material = (child as Mesh).material as MeshStandardMaterial;
    material.vertexColors = on;
    material.color.set(on ? 0xffffff : PLAIN_COLOR);
    material.needsUpdate = true;
  });
}
