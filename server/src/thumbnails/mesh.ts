import {
  DEFAULT_COLOR,
  MeshError,
  finishMesh,
  parseObj as parseObjText,
  type Mesh,
} from '@layerloft/shared/threeMf';

export { DEFAULT_COLOR, MeshError, type Mesh };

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
      return finishMesh({ positions, colors: filled(count) });
    }
  }

  const text = data.toString('latin1');
  const values: number[] = [];
  for (const match of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
    values.push(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  const triangles = Math.floor(values.length / 9);
  return finishMesh({
    positions: Float32Array.from(values.slice(0, triangles * 9)),
    colors: filled(triangles),
  });
}

/** OBJ, with the colors of its vertices and of its materials (`materials` is the text of the `.mtl` file). */
export function parseObj(data: Buffer, materials = ''): Mesh {
  return parseObjText(data.toString('utf8'), materials).mesh;
}
