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

function filled(triangles: number): Uint8Array {
  const colors = new Uint8Array(triangles * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors.set(DEFAULT_COLOR, i);
  }
  return colors;
}

/** Binary or ASCII STL. */
export function parseStl(data: Buffer): Mesh {
  const BINARY_HEADER = 84;
  if (data.length >= BINARY_HEADER) {
    const count = data.readUInt32LE(80);
    if (BINARY_HEADER + count * 50 === data.length) {
      const positions = new Float32Array(count * 9);
      for (let t = 0; t < count; t++) {
        // 12 bytes of normal, 36 bytes of corners, 2 bytes of attributes.
        const base = BINARY_HEADER + t * 50 + 12;
        for (let k = 0; k < 9; k++) {
          positions[t * 9 + k] = data.readFloatLE(base + k * 4);
        }
      }
      return finish({ positions, colors: filled(count) });
    }
  }

  const text = data.toString('latin1');
  const values: number[] = [];
  for (const match of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
    values.push(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  const triangles = Math.floor(values.length / 9);
  return finish({
    positions: Float32Array.from(values.slice(0, triangles * 9)),
    colors: filled(triangles),
  });
}

/** OBJ: the vertices and faces only. Faces with more than three corners are split. */
export function parseObj(data: Buffer): Mesh {
  const vertices: number[] = [];
  const positions: number[] = [];
  for (const line of data.toString('utf8').split('\n')) {
    if (line.startsWith('v ')) {
      const [, x, y, z] = line.trim().split(/\s+/);
      vertices.push(Number(x), Number(y), Number(z));
    } else if (line.startsWith('f ')) {
      const total = vertices.length / 3;
      const corners = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((word) => {
          const index = Number.parseInt(word.split('/')[0] ?? '', 10);
          return index < 0 ? total + index : index - 1;
        });
      for (let i = 1; i + 1 < corners.length; i++) {
        for (const corner of [corners[0], corners[i], corners[i + 1]]) {
          const base = (corner ?? -1) * 3;
          positions.push(
            vertices[base] ?? Number.NaN,
            vertices[base + 1] ?? 0,
            vertices[base + 2] ?? 0,
          );
        }
      }
    }
  }
  return finish({
    positions: Float32Array.from(positions),
    colors: filled(positions.length / 9),
  });
}

/** Throws if there is no shape, and drops triangles with broken numbers. */
function finish(mesh: Mesh): Mesh {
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

export { finish as finishMesh };
