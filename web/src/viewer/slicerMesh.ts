import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Object3D,
} from 'three';
import type { Mesh as TriangleMesh } from '@layerloft/shared/threeMf';

export { readSlicerMesh } from './readSlicerMesh';

const PLAIN_COLOR = 0xb8c4d6;

const slicerFlag = 'slicerColors';

/**
 * The normal of every triangle, for each of its three corners, the way
 * three.js works them out for a geometry with no index (`computeVertexNormals`),
 * but in one plain loop, which is much faster for a model with a million
 * triangles.
 */
function flatNormals(positions: Float32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let at = 0; at + 8 < positions.length; at += 9) {
    const ax = positions[at] as number;
    const ay = positions[at + 1] as number;
    const az = positions[at + 2] as number;
    const bx = positions[at + 3] as number;
    const by = positions[at + 4] as number;
    const bz = positions[at + 5] as number;
    const cx = positions[at + 6] as number;
    const cy = positions[at + 7] as number;
    const cz = positions[at + 8] as number;
    // (C - B) x (A - B), as three.js does, kept as 32-bit numbers before it is made 1 long.
    const dx = cx - bx;
    const dy = cy - by;
    const dz = cz - bz;
    const ex = ax - bx;
    const ey = ay - by;
    const ez = az - bz;
    const nx = Math.fround(dy * ez - dz * ey);
    const ny = Math.fround(dz * ex - dx * ez);
    const nz = Math.fround(dx * ey - dy * ex);
    const length = Math.hypot(nx, ny, nz);
    const scale = length === 0 ? 1 : 1 / length;
    for (let corner = 0; corner < 9; corner += 3) {
      normals[at + corner] = nx * scale;
      normals[at + corner + 1] = ny * scale;
      normals[at + corner + 2] = nz * scale;
    }
  }
  return normals;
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
    const [lr, lg, lb] = value;
    const at = t * 9;
    colors[at] = colors[at + 3] = colors[at + 6] = lr;
    colors[at + 1] = colors[at + 4] = colors[at + 7] = lg;
    colors[at + 2] = colors[at + 5] = colors[at + 8] = lb;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  // Not indexed, so each triangle is flat, as in the thumbnails.
  geometry.setAttribute('normal', new BufferAttribute(flatNormals(mesh.positions), 3));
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
