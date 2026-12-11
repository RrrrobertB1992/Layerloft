import { Mesh, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { checkUnpackedSize, loadModelObject, materialsUrls } from './loadModel';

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

function threeMf(modelXml: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(
    zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      '3D/3dmodel.model': strToU8(modelXml),
    }),
  );
}

const CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';

const RED_TETRAHEDRON = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="${CORE}">
 <resources>
  <basematerials id="2"><base name="red" displaycolor="#FF0000FF"/></basematerials>
  <object id="1" type="model" pid="2" pindex="0">
   <mesh>
    <vertices>
     <vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/>
    </vertices>
    <triangles>
     <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/>
     <triangle v1="1" v2="2" v3="3"/><triangle v1="2" v2="0" v3="3"/>
    </triangles>
   </mesh>
  </object>
 </resources>
 <build><item objectid="1"/></build>
</model>`;

const NO_MESH = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="${CORE}"><resources/><build/></model>`;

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

  describe('colored OBJ', () => {
    const FACE = 'v 0 0 0 1 0 0\nv 10 0 0 1 0 0\nv 0 10 0 1 0 0\nf 1 2 3\n';

    function colorsOf(object: Object3D): number[] {
      const [mesh] = meshes(object);
      return [...((mesh?.geometry.getAttribute('color').array ?? []) as Float32Array)];
    }

    it('shows the colors of the vertices', async () => {
      respond(FACE);
      const object = await loadModelObject('/api/files/3/content', 'obj');
      expect(object.userData.slicerColors).toBe(true);
      expect(colorsOf(object)[0]).toBeGreaterThan(0.5);
      expect(colorsOf(object)[1]).toBe(0);
    });

    it('asks for the materials of an OBJ that names a library', async () => {
      const fetchMock = vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        text: async () =>
          url.endsWith('/materials')
            ? 'newmtl blue\nKd 0 0 1\n'
            : 'mtllib a.mtl\nv 0 0 0\nv 10 0 0\nv 0 10 0\nusemtl blue\nf 1 2 3\n',
      }));
      vi.stubGlobal('fetch', fetchMock);
      const object = await loadModelObject('/api/files/3/content', 'obj');
      expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
        '/api/files/3/content',
        '/api/files/3/materials',
      ]);
      expect(colorsOf(object)[2]).toBeGreaterThan(0.5);
      expect(colorsOf(object)[0]).toBe(0);
    });

    it('draws the plain OBJ when the library is missing', async () => {
      const fetchMock = vi.fn(async (url: string) =>
        url.endsWith('/materials')
          ? { ok: false, status: 404, text: async () => '' }
          : {
              ok: true,
              status: 200,
              text: async () => 'mtllib a.mtl\nv 0 0 0\nv 10 0 0\nv 0 10 0\nusemtl blue\nf 1 2 3\n',
            },
      );
      vi.stubGlobal('fetch', fetchMock);
      const object = await loadModelObject('/api/files/3/content', 'obj');
      expect(object.userData.slicerColors).toBeUndefined();
      expect(meshes(object)[0]?.geometry.getAttribute('position').count).toBe(3);
    });

    it('finds the .mtl next to the OBJ when there is no server (the demo)', async () => {
      const fetchMock = vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        text: async () =>
          url.endsWith('.mtl')
            ? 'newmtl blue\nKd 0 0 1\n'
            : 'mtllib my cone.mtl\nv 0 0 0\nv 10 0 0\nv 0 10 0\nusemtl blue\nf 1 2 3\n',
      }));
      vi.stubGlobal('fetch', fetchMock);
      const object = await loadModelObject('samples/cone.obj', 'obj');
      expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
        'samples/cone.obj',
        'samples/my%20cone.mtl',
      ]);
      expect(colorsOf(object)[2]).toBeGreaterThan(0.5);
    });

    it('only asks for plain .mtl names without a server', () => {
      const text = 'mtllib ../a.mtl\nmtllib sub/b.mtl\nmtllib c.txt\nmtllib .mtl\nmtllib ok.mtl\n';
      expect(materialsUrls('samples/x.obj', text)).toEqual(['samples/ok.mtl']);
      // A piece of a sample zip in the demo has its materials unpacked next to it, by id.
      expect(materialsUrls('parts/-10002.obj', text)).toEqual(['parts/-10002.mtl']);
      expect(materialsUrls('/api/files/3/content', text)).toEqual(['/api/files/3/materials']);
    });
  });

  it('loads a 3MF, and keeps the color it has', async () => {
    respond(threeMf(RED_TETRAHEDRON));
    const object = await loadModelObject('/cone.3mf', '3mf');
    const [mesh] = meshes(object);
    expect(mesh?.geometry.getAttribute('position').count).toBe(12);
    const material = (Array.isArray(mesh?.material) ? mesh?.material[0] : mesh?.material) as
      { color: { r: number; g: number; b: number } } | undefined;
    expect(material?.color.r).toBeGreaterThan(0.5);
    expect(material?.color.g).toBeLessThan(0.1);
    expect(material?.color.b).toBeLessThan(0.1);
  });

  it('says so when a 3MF has no shape', async () => {
    respond(threeMf(NO_MESH));
    await expect(loadModelObject('/x.3mf', '3mf')).rejects.toThrow(/no shape|couldn’t be read/);
  });

  it('says so when a 3MF is not a zip', async () => {
    respond(new Uint8Array([1, 2, 3, 4, 5]));
    await expect(loadModelObject('/x.3mf', '3mf')).rejects.toThrow(/no shape|couldn’t be read/);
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

describe('checkUnpackedSize', () => {
  function zipOf(bytes: number): ArrayBuffer {
    const zipped = zipSync({ 'big.bin': new Uint8Array(bytes) });
    return zipped.buffer.slice(
      zipped.byteOffset,
      zipped.byteOffset + zipped.byteLength,
    ) as ArrayBuffer;
  }

  it('lets a zip through when it unpacks to less than the limit', () => {
    expect(() => checkUnpackedSize(zipOf(5000), 6000)).not.toThrow();
  });

  it('refuses a small zip that unpacks to more than the limit, without unpacking it', () => {
    const data = zipOf(5_000_000);
    expect(data.byteLength).toBeLessThan(10_000);
    expect(() => checkUnpackedSize(data, 1_000_000)).toThrow('too big to preview');
  });

  it('is applied to a 3MF before it is loaded', async () => {
    const entries: Record<string, Uint8Array> = {};
    for (let index = 0; index < 5001; index += 1) {
      entries[`part${index}.txt`] = new Uint8Array(1);
    }
    respond(new Uint8Array(zipSync(entries)));
    await expect(loadModelObject('/x.3mf', '3mf')).rejects.toThrow('too big to preview');
  });
});
