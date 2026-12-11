import { DEFAULT_COLOR, finishMesh, type Mesh } from './mesh.js';

type Rgb = readonly [number, number, number];

const toByte = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 255);

/** The three numbers after a keyword, as a color, or null if they are not numbers. */
function rgbOf(words: string[], from: number): Rgb | null {
  const values = [words[from], words[from + 1], words[from + 2]].map((word) =>
    word === undefined ? Number.NaN : Number(word),
  );
  return values.every(Number.isFinite)
    ? [toByte(values[0] as number), toByte(values[1] as number), toByte(values[2] as number)]
    : null;
}

/**
 * The names of the material libraries (`.mtl` files) that an OBJ asks for,
 * from its `mtllib` lines. The names are only what the file says. Whether
 * and where a name is read from is up to the caller.
 */
export function objMaterialLibraries(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('mtllib')) {
      const name = line.slice('mtllib'.length).trim();
      if (name !== '' && !names.includes(name)) {
        names.push(name);
      }
    }
  }
  return names;
}

/** The diffuse color (`Kd`) of each material in the text of one or more `.mtl` files. */
export function parseMaterials(text: string): Map<string, Rgb> {
  const colors = new Map<string, Rgb>();
  let current: string | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('newmtl')) {
      current = line.slice('newmtl'.length).trim();
    } else if (current !== null && /^Kd\s/.test(line)) {
      const color = rgbOf(line.split(/\s+/), 1);
      if (color !== null) {
        colors.set(current, color);
      }
    }
  }
  return colors;
}

/**
 * Reads an OBJ: the vertices and faces, and the colors it has, if any. Faces
 * with more than three corners are split. A face gets the diffuse color of
 * its material (`usemtl`, from `materials`, the text of the `.mtl` file), or
 * else the average of the colors of its vertices (`v x y z r g b`), or else
 * the plain color. Textures are not read.
 */
export function parseObj(text: string, materials = ''): { mesh: Mesh; colored: boolean } {
  const library = parseMaterials(materials);
  const vertices: number[] = [];
  const vertexColors: (Rgb | null)[] = [];
  const positions: number[] = [];
  const colors: number[] = [];
  let material: Rgb | null = null;
  let colored = false;

  for (const raw of text.split('\n')) {
    if (raw.startsWith('v ')) {
      const words = raw.trim().split(/\s+/);
      vertices.push(Number(words[1]), Number(words[2]), Number(words[3]));
      // `v x y z r g b`. A fourth number alone is a weight, not a color.
      vertexColors.push(words.length >= 7 ? rgbOf(words, 4) : null);
    } else if (raw.startsWith('usemtl')) {
      material = library.get(raw.slice('usemtl'.length).trim()) ?? null;
    } else if (raw.startsWith('f ')) {
      const total = vertices.length / 3;
      const corners = raw
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((word) => {
          const index = Number.parseInt(word.split('/')[0] ?? '', 10);
          return index < 0 ? total + index : index - 1;
        });
      for (let i = 1; i + 1 < corners.length; i++) {
        const triangle = [corners[0], corners[i], corners[i + 1]];
        for (const corner of triangle) {
          const base = (corner ?? -1) * 3;
          positions.push(
            vertices[base] ?? Number.NaN,
            vertices[base + 1] ?? 0,
            vertices[base + 2] ?? 0,
          );
        }
        let color: Rgb | null = material;
        if (color === null) {
          const own = triangle.map((corner) => vertexColors[corner ?? -1] ?? null);
          if (own.every((value) => value !== null)) {
            const sum = (channel: 0 | 1 | 2) =>
              Math.round(own.reduce((total, value) => total + (value as Rgb)[channel], 0) / 3);
            color = [sum(0), sum(1), sum(2)];
          }
        }
        colored ||= color !== null;
        colors.push(...(color ?? DEFAULT_COLOR));
      }
    }
  }
  return {
    mesh: finishMesh({ positions: Float32Array.from(positions), colors: Uint8Array.from(colors) }),
    colored,
  };
}
