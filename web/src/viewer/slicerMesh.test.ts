import { Color, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadModelObject } from './loadModel';
import { hasSlicerObject, readSlicerMesh, showSlicerColors, slicerObject } from './slicerMesh';

const CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';

const TRIANGLE = (id: number) =>
  `<object id="${id}" type="model"><mesh><vertices>` +
  '<vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/>' +
  '</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>';

const model = (body: string) =>
  `<?xml version="1.0"?><model unit="millimeter" xmlns="${CORE}">${body}</model>`;

const ROOT = model(
  `<resources>${TRIANGLE(1)}${TRIANGLE(2)}` +
    '<object id="4"><components><component objectid="1"/><component objectid="2"/></components></object>' +
    '</resources><build><item objectid="4"/></build>',
);

const FILAMENTS = JSON.stringify({ filament_colour: ['#505050', '#FF5B17', '#FFFFFF'] });

function part(id: number, subtype: string, extruder: number): string {
  return `<part id="${id}" subtype="${subtype}"><metadata key="extruder" value="${extruder}"/></part>`;
}

function build(files: Record<string, string>): ArrayBuffer {
  const zipped = zipSync(
    Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])),
  );
  return zipped.buffer.slice(
    zipped.byteOffset,
    zipped.byteOffset + zipped.byteLength,
  ) as ArrayBuffer;
}

const slicerFile = (second = 'modifier_part') =>
  build({
    '3D/3dmodel.model': ROOT,
    'Metadata/model_settings.config': `<config><object id="4">${part(1, 'normal_part', 2)}${part(2, second, 3)}</object></config>`,
    'Metadata/project_settings.config': FILAMENTS,
  });

const colorAttribute = (mesh: Mesh) => mesh.geometry.getAttribute('color');

afterEach(() => vi.unstubAllGlobals());

describe('readSlicerMesh', () => {
  it('gives the shape and the filament colors of a slicer file, without the modifier', () => {
    const mesh = readSlicerMesh(slicerFile());

    expect(mesh?.positions.length).toBe(9);
    expect(Array.from(mesh?.colors ?? [])).toEqual([0xff, 0x5b, 0x17]);
  });

  it('draws a part that is printed, whatever its number', () => {
    const mesh = readSlicerMesh(slicerFile('normal_part'));

    expect(mesh?.positions.length).toBe(18);
    expect(Array.from(mesh?.colors ?? [])).toEqual([0xff, 0x5b, 0x17, 0xff, 0xff, 0xff]);
  });

  it('is null for a 3MF that has no slicer colors', () => {
    expect(readSlicerMesh(build({ '3D/3dmodel.model': ROOT }))).toBeNull();
    expect(
      readSlicerMesh(
        build({
          '3D/3dmodel.model': ROOT,
          'Metadata/model_settings.config': '<config/>',
          'Metadata/project_settings.config': '{"filament_colour": []}',
        }),
      ),
    ).toBeNull();
  });

  it('throws for a slicer file that has no shape', () => {
    expect(() =>
      readSlicerMesh(
        build({
          '3D/3dmodel.model': model('<resources/><build/>'),
          'Metadata/model_settings.config': '<config/>',
          'Metadata/project_settings.config': FILAMENTS,
        }),
      ),
    ).toThrow('no shape');
  });
});

describe('slicerObject', () => {
  const mesh = {
    positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1]),
    colors: Uint8Array.from([255, 0, 0, 0, 128, 255]),
  };

  it('has a color for each corner, in the working color space of three.js', () => {
    const object = slicerObject(mesh);
    const colors = colorAttribute(object);
    const expected = new Color().setRGB(0, 128 / 255, 1, SRGBColorSpace);

    expect(colors.count).toBe(6);
    expect([colors.getX(0), colors.getY(0), colors.getZ(0)]).toEqual([1, 0, 0]);
    expect(colors.getY(3)).toBeCloseTo(expected.g, 5);
    expect(colors.getX(5)).toBe(0);
    expect(colors.getZ(5)).toBeCloseTo(1, 5);
    expect(object.geometry.getAttribute('normal').count).toBe(6);
  });

  it('is marked, so the viewer knows it has colors to switch', () => {
    expect(hasSlicerObject(slicerObject(mesh))).toBe(true);
    expect(hasSlicerObject(new Mesh())).toBe(false);
  });
});

describe('showSlicerColors', () => {
  const material = (object: Mesh) => object.material as MeshStandardMaterial;
  const object = () =>
    slicerObject({ positions: new Float32Array(9), colors: Uint8Array.from([1, 2, 3]) });

  it('switches between the colors and the plain color', () => {
    const colored = object();
    expect(material(colored).vertexColors).toBe(true);

    showSlicerColors(colored, false);
    expect(material(colored).vertexColors).toBe(false);
    expect(material(colored).color.getHex()).not.toBe(0xffffff);

    showSlicerColors(colored, true);
    expect(material(colored).vertexColors).toBe(true);
    expect(material(colored).color.getHex()).toBe(0xffffff);
  });

  it('leaves other objects alone', () => {
    const other = new Mesh(undefined, new MeshStandardMaterial({ color: 0x123456 }));

    showSlicerColors(other, false);

    expect(material(other).color.getHex()).toBe(0x123456);
  });
});

describe('loadModelObject with a slicer 3MF', () => {
  it('shows the slicer colors instead of the plain 3MF colors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(slicerFile())));

    const object = await loadModelObject('/x.3mf', '3mf');

    expect(hasSlicerObject(object)).toBe(true);
    expect((object as Mesh).geometry.getAttribute('position').count).toBe(3);
  });

  it('keeps the standard loader for any other 3MF', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          build({
            '_rels/.rels':
              '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="r" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
            '3D/3dmodel.model': ROOT,
          }),
        ),
      ),
    );

    const object = await loadModelObject('/x.3mf', '3mf');

    expect(hasSlicerObject(object)).toBe(false);
  });
});
