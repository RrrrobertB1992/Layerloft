/** A binary STL of a box, 12 triangles, from `min` to `max`. Only for tests. */
export function boxStl(
  size: [number, number, number] = [10, 10, 10],
  at: [number, number, number] = [0, 0, 0],
): Buffer {
  const [x0, y0, z0] = at;
  const [x1, y1, z1] = [x0 + size[0], y0 + size[1], z0 + size[2]];
  const c = (i: number): number[] => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
  const quads = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
  ];
  const triangles: number[][] = [];
  for (const [a, b, d, e] of quads as [number, number, number, number][]) {
    triangles.push([a, b, d], [a, d, e]);
  }
  const out = Buffer.alloc(84 + triangles.length * 50);
  out.writeUInt32LE(triangles.length, 80);
  triangles.forEach((triangle, t) => {
    triangle.forEach((corner, k) => {
      c(corner).forEach((value, axis) => {
        out.writeFloatLE(value, 84 + t * 50 + 12 + (k * 3 + axis) * 4);
      });
    });
  });
  return out;
}

/** The text of a 3MF model with one triangle per object, for tests. */
export function modelXml(body: string, extraRoot = ''): string {
  return `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"${extraRoot}>${body}</model>`;
}

export const TRIANGLE_MESH =
  '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="5"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';
