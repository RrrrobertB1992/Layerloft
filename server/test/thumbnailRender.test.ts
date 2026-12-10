import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Mesh } from '../src/thumbnails/mesh.js';
import { parseStl } from '../src/thumbnails/mesh.js';
import { encodePng } from '../src/thumbnails/png.js';
import { renderMeshes } from '../src/thumbnails/render.js';
import { boxStl } from './helpers/mesh.js';

const box = (size?: [number, number, number], color?: [number, number, number]): Mesh => {
  const mesh = parseStl(boxStl(size));
  if (color !== undefined) {
    for (let i = 0; i < mesh.colors.length; i += 3) {
      mesh.colors.set(color, i);
    }
  }
  return mesh;
};

const pixel = (image: { width: number; rgba: Uint8Array }, x: number, y: number) => {
  const i = (y * image.width + x) * 4;
  return Array.from(image.rgba.slice(i, i + 4));
};

function opaqueBounds(image: { width: number; height: number; rgba: Uint8Array }) {
  let minX = Infinity;
  let maxX = -1;
  let minY = Infinity;
  let maxY = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if ((pixel(image, x, y)[3] as number) > 0) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return { minX, maxX, minY, maxY };
}

describe('renderMeshes', () => {
  it('draws the model in the middle and leaves the rest transparent', async () => {
    const image = await renderMeshes([box()], { size: 64 });
    expect(image.width).toBe(64);
    expect(image.rgba.length).toBe(64 * 64 * 4);
    expect(pixel(image, 32, 32)[3]).toBe(255);
    expect(pixel(image, 0, 0)[3]).toBe(0);
    expect(pixel(image, 63, 63)[3]).toBe(0);
    const { minX, maxX, minY, maxY } = opaqueBounds(image);
    expect(minX).toBeGreaterThan(0);
    expect(maxX).toBeLessThan(63);
    expect(minY).toBeGreaterThan(0);
    expect(maxY).toBeLessThan(63);
  });

  it('draws a tiny model as big as a huge one', async () => {
    const small = opaqueBounds(await renderMeshes([box([0.001, 0.001, 0.001])], { size: 64 }));
    const big = opaqueBounds(await renderMeshes([box([5000, 5000, 5000])], { size: 64 }));
    expect(small).toEqual(big);
  });

  it('uses the colors of the mesh, lit from above', async () => {
    const image = await renderMeshes([box(undefined, [255, 0, 0])], { size: 64 });
    const [r, g, b] = pixel(image, 32, 32) as [number, number, number];
    expect(r).toBeGreaterThan(80);
    expect(g).toBe(0);
    expect(b).toBe(0);
  });

  it('shades the faces differently, so the shape can be seen', async () => {
    const image = await renderMeshes([box()], { size: 64 });
    const shades = new Set<number>();
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const p = pixel(image, x, y);
        if (p[3] === 255) {
          shades.add(p[0] as number);
        }
      }
    }
    expect(shades.size).toBeGreaterThanOrEqual(3);
  });

  it('lights a box the way OrcaSlicer does', async () => {
    // These are the colors in the picture OrcaSlicer saved of a box with this color (#75787B).
    const image = await renderMeshes([box(undefined, [0x75, 0x78, 0x7b])], { size: 64 });
    const found = (expected: number[]) => {
      for (let i = 0; i < image.rgba.length; i += 4) {
        if (
          image.rgba[i + 3] === 255 &&
          expected.every((value, k) => Math.abs((image.rgba[i + k] as number) - value) <= 1)
        ) {
          return true;
        }
      }
      return false;
    };
    expect(found([108, 110, 113])).toBe(true); // top
    expect(found([74, 75, 77])).toBe(true); // left
    expect(found([63, 65, 66])).toBe(true); // front
  });

  it('keeps a black model from drawing as a flat black shape', async () => {
    const image = await renderMeshes([box(undefined, [8, 0, 3])], { size: 64 });
    const [r, g, b] = pixel(image, 32, 32) as [number, number, number];
    expect(Math.min(r, g, b)).toBeGreaterThan(20);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  it('puts several meshes side by side on a plate', async () => {
    const one = opaqueBounds(await renderMeshes([box()], { size: 96 }));
    const four = await renderMeshes([box(), box(), box(), box()], { size: 96 });
    const many = opaqueBounds(four);
    // the plate is drawn too, in its own color
    const plate = [0x6b, 0x76, 0x86];
    let plateSeen = false;
    for (let y = 0; y < 96 && !plateSeen; y++) {
      for (let x = 0; x < 96; x++) {
        const p = pixel(four, x, y);
        if (p[3] === 255 && Math.abs((p[2] as number) - plate[2]!) < 40 && (p[0] as number) < 120) {
          plateSeen = true;
          break;
        }
      }
    }
    expect(plateSeen).toBe(true);
    expect(many.maxX - many.minX).toBeGreaterThan(one.maxX - one.minX - 1);
  });

  it('hides what is behind', async () => {
    // Red on the faces the camera sees (top, front and left), green on the three it can't see.
    const mesh = parseStl(boxStl());
    const visible = new Set([2, 3, 4, 5, 8, 9]);
    for (let t = 0; t < 12; t++) {
      mesh.colors.set(visible.has(t) ? [255, 0, 0] : [0, 255, 0], t * 3);
    }
    const image = await renderMeshes([mesh], { size: 64 });

    let red = 0;
    for (let i = 0; i < image.rgba.length; i += 4) {
      if (image.rgba[i + 3] === 255) {
        expect(image.rgba[i + 1]).toBe(0);
        red++;
      }
    }
    expect(red).toBeGreaterThan(100);
  });

  it('gives the rest of the server a turn while it draws', async () => {
    let turns = 0;
    const timer = setInterval(() => turns++, 0);
    const mesh: Mesh = {
      positions: new Float32Array(60_000 * 9).map((_, i) => ((i * 7919) % 1000) / 10),
      colors: new Uint8Array(60_000 * 3),
    };
    await renderMeshes([mesh], { size: 32 });
    clearInterval(timer);
    expect(turns).toBeGreaterThan(0);
  });
});

describe('encodePng', () => {
  it('writes a PNG that decodes to the same pixels', () => {
    const rgba = Uint8Array.from([
      255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 10, 20, 30, 40, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    const png = encodePng(3, 2, rgba);
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );

    const chunks: Record<string, Buffer> = {};
    for (let at = 8; at < png.length;) {
      const length = png.readUInt32BE(at);
      const type = png.toString('ascii', at + 4, at + 8);
      chunks[type] = png.subarray(at + 8, at + 8 + length);
      at += 12 + length;
    }
    expect(chunks['IHDR']?.readUInt32BE(0)).toBe(3);
    expect(chunks['IHDR']?.readUInt32BE(4)).toBe(2);
    expect(chunks['IHDR']?.[9]).toBe(6);
    const raw = inflateSync(chunks['IDAT'] as Buffer);
    expect(raw.length).toBe((12 + 1) * 2);
    expect(Array.from(raw.subarray(1, 13))).toEqual(Array.from(rgba.subarray(0, 12)));
    expect(Array.from(raw.subarray(14, 26))).toEqual(Array.from(rgba.subarray(12, 24)));
    expect(chunks['IEND']?.length).toBe(0);
  });
});
