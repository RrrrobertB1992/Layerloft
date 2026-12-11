/**
 * A triangle mesh read from a model file. Everything the thumbnail needs and
 * nothing more: no normals, no textures.
 */
export interface Mesh {
  /** x, y, z of the three corners of each triangle, one triangle after the other. */
  positions: Float32Array;
  /** r, g, b of each triangle. */
  colors: Uint8Array;
}

export const DEFAULT_COLOR: readonly [number, number, number] = [0xb8, 0xc4, 0xd6];

/** A file that can't be read as a model. The message is meant for the log. */
export class MeshError extends Error {}

/** Throws if there is no shape, and drops triangles with broken numbers. */
export function finishMesh(mesh: Mesh): Mesh {
  const triangles = mesh.positions.length / 9;
  let kept = 0;
  const positions = new Float32Array(mesh.positions.length);
  const colors = new Uint8Array(mesh.colors.length);
  for (let t = 0; t < triangles; t++) {
    let good = true;
    for (let k = 0; k < 9; k++) {
      if (!Number.isFinite(mesh.positions[t * 9 + k])) {
        good = false;
        break;
      }
    }
    if (good) {
      positions.set(mesh.positions.subarray(t * 9, t * 9 + 9), kept * 9);
      colors.set(mesh.colors.subarray(t * 3, t * 3 + 3), kept * 3);
      kept++;
    }
  }
  if (kept === 0) {
    throw new MeshError('the file has no shape');
  }
  return { positions: positions.slice(0, kept * 9), colors: colors.slice(0, kept * 3) };
}
