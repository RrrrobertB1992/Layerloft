import { layoutOnPlate } from '@layerloft/shared';
import type { Mesh } from './mesh.js';

export interface Image {
  width: number;
  height: number;
  /** 8-bit RGBA, row by row. Pixels outside the model are transparent. */
  rgba: Uint8Array;
}

export interface RenderOptions {
  /** Width and height of the picture, in pixels. 512, like the pictures that slicers save. */
  size?: number;
}

/** A mesh and where it is moved to. */
interface Placed {
  mesh: Mesh;
  dx: number;
  dy: number;
  dz: number;
}

type Vec = [number, number, number];

/** The same size as the preview pictures that OrcaSlicer and Bambu Studio save. */
const DEFAULT_SIZE = 512;
const SAMPLES = 2;

// The look of OrcaSlicer's plate pictures, so a model looks the same here as in
// the slicer: the same corner (from the front left, 45° up), the same two
// lights, which stay fixed to the camera (x right, y up, z towards the viewer).
const TO_CAMERA: Vec = [-0.5, -0.5, Math.SQRT1_2];
const TOP_LIGHT: Vec = [-0.4574957, 0.4574957, 0.7624929];
const FRONT_LIGHT: Vec = [0.6985074, 0.1397015, 0.6985074];
const AMBIENT = 0.3;
const TOP_DIFFUSE = 0.8 * 0.6;
const TOP_SPECULAR = 0.125 * 0.6;
const SHININESS = 20;
const FRONT_DIFFUSE = 0.3 * 0.6;
/** Added to the light of every color. */
const EMISSION = 0.1;
/** Colors that are almost black are lifted to this (out of 255), or shading would not show. */
const BLACK_LIMIT = 51;
const PLATE_COLOR: Vec = [0x6b, 0x76, 0x86];
/** The triangles that are drawn before the loop gives the server a break. */
const BATCH = 20_000;

const normalize = (v: Vec): Vec => {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function bounds(mesh: Mesh): { min: Vec; max: Vec } {
  const min: Vec = [Infinity, Infinity, Infinity];
  const max: Vec = [-Infinity, -Infinity, -Infinity];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const value = p[i + k] as number;
      if (value < (min[k] as number)) min[k] = value;
      if (value > (max[k] as number)) max[k] = value;
    }
  }
  return { min, max };
}

/** A flat box, as 12 triangles. */
function boxMesh(min: Vec, max: Vec, color: Vec): Mesh {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const corner = (i: number): Vec => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
  const faces = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
  ];
  const positions: number[] = [];
  for (const [a, b, c, d] of faces as [number, number, number, number][]) {
    for (const index of [a, b, c, a, c, d]) {
      positions.push(...corner(index));
    }
  }
  const colors = new Uint8Array(12 * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors.set(color, i);
  }
  return { positions: Float32Array.from(positions), colors };
}

/** Several meshes go side by side on a plate. One mesh is drawn on its own. */
function arrange(meshes: Mesh[]): Placed[] {
  const [only] = meshes;
  if (meshes.length === 1 && only !== undefined) {
    return [{ mesh: only, dx: 0, dy: 0, dz: 0 }];
  }
  const boxes = meshes.map(bounds);
  const longest = Math.max(
    ...boxes.map((b) => Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1])),
    0.001,
  );
  const gap = longest * 0.15;
  const layout = layoutOnPlate(
    boxes.map((b) => ({ width: b.max[0] - b.min[0], depth: b.max[1] - b.min[1] })),
    gap,
  );
  const placed = meshes.map((mesh, i): Placed => {
    const box = boxes[i] as { min: Vec; max: Vec };
    const center = layout.centers[i] as { x: number; y: number };
    return {
      mesh,
      dx: center.x - (box.min[0] + box.max[0]) / 2,
      dy: center.y - (box.min[1] + box.max[1]) / 2,
      dz: -box.min[2],
    };
  });
  const thickness = longest * 0.03;
  const halfWidth = layout.width / 2 + gap;
  const halfDepth = layout.depth / 2 + gap;
  placed.push({
    mesh: boxMesh([-halfWidth, -halfDepth, -thickness], [halfWidth, halfDepth, 0], PLATE_COLOR),
    dx: 0,
    dy: 0,
    dz: 0,
  });
  return placed;
}

/** The color of a surface with this normal (seen from the camera) in this color. */
function shade(normal: Vec, color: Vec): Vec {
  const dark = color.every((channel) => channel < BLACK_LIMIT);
  const top = dot(normal, TOP_LIGHT);
  const intensity =
    AMBIENT +
    Math.max(top, 0) * TOP_DIFFUSE +
    Math.max(dot(normal, FRONT_LIGHT), 0) * FRONT_DIFFUSE;
  // The shine of the top light, seen straight on, as the camera has no perspective:
  // the z of the light mirrored in the surface.
  const mirrored = 2 * top * normal[2] - TOP_LIGHT[2];
  const specular = TOP_SPECULAR * Math.max(mirrored, 0) ** SHININESS * 255;
  return color.map((channel) =>
    Math.min(255, (dark ? BLACK_LIMIT : channel) * (intensity + EMISSION) + specular),
  ) as Vec;
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Draws the meshes the way OrcaSlicer draws its plate pictures: from the front
 * left and 45° up (Z is up), with its two camera-fixed lights, and with a depth buffer. It does the work in
 * plain code, so it needs no graphics card, and it gives the rest of the
 * server a turn every few thousand triangles.
 */
export async function renderMeshes(meshes: Mesh[], options: RenderOptions = {}): Promise<Image> {
  const size = options.size ?? DEFAULT_SIZE;
  const placed = arrange(meshes);

  // The overall box, to center the view and fit it.
  const min: Vec = [Infinity, Infinity, Infinity];
  const max: Vec = [-Infinity, -Infinity, -Infinity];
  for (const { mesh, dx, dy, dz } of placed) {
    const b = bounds(mesh);
    const shift = [dx, dy, dz];
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] as number, (b.min[k] as number) + (shift[k] as number));
      max[k] = Math.max(max[k] as number, (b.max[k] as number) + (shift[k] as number));
    }
  }
  const center: Vec = [0, 1, 2].map((k) => ((min[k] as number) + (max[k] as number)) / 2) as Vec;

  // Camera: looks at the middle from the corner OrcaSlicer's plate view uses.
  const toCamera = TO_CAMERA;
  const right = normalize(cross([0, 0, 1], toCamera));
  const up = cross(toCamera, right);

  let left = Infinity;
  let rightEdge = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (let i = 0; i < 8; i++) {
    const corner: Vec = [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]];
    const rel: Vec = [corner[0] - center[0], corner[1] - center[1], corner[2] - center[2]];
    left = Math.min(left, dot(rel, right));
    rightEdge = Math.max(rightEdge, dot(rel, right));
    bottom = Math.min(bottom, dot(rel, up));
    top = Math.max(top, dot(rel, up));
  }
  const width = size * SAMPLES;
  const scale = (width * 0.96) / Math.max(rightEdge - left, top - bottom, 1e-9);
  const offsetX = width / 2 - ((left + rightEdge) / 2) * scale;
  const offsetY = width / 2 + ((bottom + top) / 2) * scale;

  const depth = new Float32Array(width * width).fill(-Infinity);
  const rgb = new Uint8Array(width * width * 3);
  const covered = new Uint8Array(width * width);

  let drawn = 0;
  for (const { mesh, dx, dy, dz } of placed) {
    const p = mesh.positions;
    const triangles = p.length / 9;
    for (let t = 0; t < triangles; t++) {
      if (++drawn % BATCH === 0) {
        await nextTurn();
      }
      const world: Vec[] = [];
      const screen: Vec[] = [];
      for (let k = 0; k < 3; k++) {
        const v: Vec = [
          (p[t * 9 + k * 3] as number) + dx,
          (p[t * 9 + k * 3 + 1] as number) + dy,
          (p[t * 9 + k * 3 + 2] as number) + dz,
        ];
        world.push(v);
        const rel: Vec = [v[0] - center[0], v[1] - center[1], v[2] - center[2]];
        screen.push([
          offsetX + dot(rel, right) * scale,
          offsetY - dot(rel, up) * scale,
          dot(rel, toCamera),
        ]);
      }
      const [a, b, c] = screen as [Vec, Vec, Vec];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-12) {
        continue;
      }

      const [wa, wb, wc] = world as [Vec, Vec, Vec];
      const normal = normalize(
        cross(
          [wb[0] - wa[0], wb[1] - wa[1], wb[2] - wa[2]],
          [wc[0] - wa[0], wc[1] - wa[1], wc[2] - wa[2]],
        ),
      );
      // Faces turned away are lit as if the other way round, for meshes that are inside out.
      const facing = dot(normal, toCamera) < 0 ? -1 : 1;
      const lit = shade(
        [facing * dot(normal, right), facing * dot(normal, up), facing * dot(normal, toCamera)],
        [
          mesh.colors[t * 3] as number,
          mesh.colors[t * 3 + 1] as number,
          mesh.colors[t * 3 + 2] as number,
        ],
      );
      const [r, g, bl] = lit;

      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
      const x1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
      const y1 = Math.min(width - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
          const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) {
            continue;
          }
          const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
          const index = y * width + x;
          if (z > (depth[index] as number)) {
            depth[index] = z;
            rgb[index * 3] = r;
            rgb[index * 3 + 1] = g;
            rgb[index * 3 + 2] = bl;
            covered[index] = 1;
          }
        }
      }
    }
  }

  // Average each SAMPLES×SAMPLES block into one pixel, so edges are smooth.
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let count = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let j = 0; j < SAMPLES; j++) {
        for (let i = 0; i < SAMPLES; i++) {
          const index = (y * SAMPLES + j) * width + x * SAMPLES + i;
          if (covered[index] === 1) {
            count++;
            sr += rgb[index * 3] as number;
            sg += rgb[index * 3 + 1] as number;
            sb += rgb[index * 3 + 2] as number;
          }
        }
      }
      if (count > 0) {
        const out = (y * size + x) * 4;
        rgba[out] = Math.round(sr / count);
        rgba[out + 1] = Math.round(sg / count);
        rgba[out + 2] = Math.round(sb / count);
        rgba[out + 3] = Math.round((count / (SAMPLES * SAMPLES)) * 255);
      }
    }
  }
  return { width: size, height: size, rgba };
}
