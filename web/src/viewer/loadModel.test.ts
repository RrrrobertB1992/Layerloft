import { Mesh, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadModelObject } from './loadModel';

const ASCII_STL = `solid tri
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 10 0 0
  vertex 0 10 0
 endloop
endfacet
endsolid tri`;

function binaryStl(triangles: number): ArrayBuffer {
  const buffer = new ArrayBuffer(84 + triangles * 50);
  const view = new DataView(buffer);
  view.setUint32(80, triangles, true);
  for (let index = 0; index < triangles; index += 1) {
    const at = 84 + index * 50;
    [0, 0, 1, 0, 0, 0, 10, 0, 0, 0, 10, 0].forEach((value, i) => {
      view.setFloat32(at + i * 4, value, true);
    });
  }
  return buffer;
}

function respond(body: BodyInit, status = 200) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status })));
}

function meshes(object: Object3D): Mesh[] {
  const found: Mesh[] = [];
  object.traverse((child) => {
    if (child instanceof Mesh) {
      found.push(child);
    }
  });
  return found;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadModelObject', () => {
  it('loads an ASCII STL', async () => {
    respond(ASCII_STL);
    const object = await loadModelObject('/cone.stl', 'stl');
    const [mesh] = meshes(object);
    expect(mesh?.geometry.getAttribute('position').count).toBe(3);
  });

  it('loads a binary STL', async () => {
    respond(binaryStl(2));
    const object = await loadModelObject('/cone.stl', 'stl');
    expect(meshes(object)[0]?.geometry.getAttribute('position').count).toBe(6);
  });

  it('loads an OBJ, and works out normals when it has none', async () => {
    respond('v 0 0 0\nv 10 0 0\nv 0 10 0\nf 1 2 3\n');
    const object = await loadModelObject('/cone.obj', 'obj');
    const [mesh] = meshes(object);
    expect(mesh?.geometry.getAttribute('position').count).toBe(3);
    expect(mesh?.geometry.getAttribute('normal')).toBeDefined();
  });

  it('asks only for the url it was given, and passes the abort signal on', async () => {
    respond(ASCII_STL);
    const controller = new AbortController();
    await loadModelObject('/api/files/3/content', 'stl', controller.signal);
    expect(fetch).toHaveBeenCalledWith('/api/files/3/content', { signal: controller.signal });
  });

  it('says so when the file could not be loaded', async () => {
    respond('nope', 404);
    await expect(loadModelObject('/x.stl', 'stl')).rejects.toThrow('status 404');
  });

  it('says so when the file has no shape', async () => {
    respond('solid empty\nendsolid empty');
    await expect(loadModelObject('/x.stl', 'stl')).rejects.toThrow(/no shape|couldn’t be read/);
    respond('# only a comment\n');
    await expect(loadModelObject('/x.obj', 'obj')).rejects.toThrow('no shape');
  });

  it('says so when the file is not a 3D model at all', async () => {
    respond(new Uint8Array([1, 2, 3]));
    await expect(loadModelObject('/x.stl', 'stl')).rejects.toThrow(/no shape|couldn’t be read/);
  });

  it('passes on a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(loadModelObject('/x.stl', 'stl')).rejects.toThrow('Failed to fetch');
  });
});
