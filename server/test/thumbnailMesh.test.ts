import { describe, expect, it } from 'vitest';
import { DEFAULT_COLOR, MeshError, parseObj, parseStl } from '../src/thumbnails/mesh.js';
import { parse3mf } from '../src/thumbnails/threeMf.js';
import { boxStl, modelXml, TRIANGLE_MESH } from './helpers/mesh.js';
import { makeZip } from './helpers/zip.js';

const bounds = (positions: Float32Array) => {
  const out = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    out.min[axis] = Math.min(out.min[axis] as number, positions[i] as number);
    out.max[axis] = Math.max(out.max[axis] as number, positions[i] as number);
  }
  return out;
};

describe('parseStl', () => {
  it('reads a binary STL', () => {
    const mesh = parseStl(boxStl([2, 3, 4]));
    expect(mesh.positions.length / 9).toBe(12);
    expect(mesh.colors.length / 3).toBe(12);
    expect(bounds(mesh.positions)).toEqual({ min: [0, 0, 0], max: [2, 3, 4] });
  });

  it('reads an ASCII STL', () => {
    const text = `solid t
 facet normal 0 0 1
  outer loop
   vertex 0 0 0
   vertex 1 0 0
   vertex 0 1.5e0 2
  endloop
 endfacet
endsolid t`;
    const mesh = parseStl(Buffer.from(text));
    expect(Array.from(mesh.positions)).toEqual([0, 0, 0, 1, 0, 0, 0, 1.5, 2]);
  });

  it('refuses a file with no shape', () => {
    expect(() => parseStl(Buffer.from('solid empty\nendsolid empty'))).toThrow(MeshError);
    expect(() => parseStl(Buffer.from('not a model at all'))).toThrow(MeshError);
  });

  it('drops triangles with broken numbers', () => {
    const data = boxStl();
    data.writeFloatLE(Number.NaN, 84 + 12);
    expect(parseStl(data).positions.length / 9).toBe(11);
  });
});

describe('parseObj', () => {
  it('splits a quad and reads negative indexes and slashes', () => {
    const mesh = parseObj(
      Buffer.from(
        '# a square\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1/1/1 2/2/2 3/3/3 4/4/4\nf -4 -3 -2\n',
      ),
    );
    expect(mesh.positions.length / 9).toBe(3);
    expect(Array.from(mesh.positions.slice(0, 9))).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0]);
    expect(Array.from(mesh.positions.slice(18, 27))).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0]);
  });

  it('refuses a file with no faces, or faces that point nowhere', () => {
    expect(() => parseObj(Buffer.from('v 0 0 0\n'))).toThrow(MeshError);
    expect(() => parseObj(Buffer.from('v 0 0 0\nf 1 2 3\n'))).toThrow(MeshError);
  });
});

describe('parse3mf', () => {
  const rels = (target: string) =>
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="${target}" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;

  it('reads the build items with their transforms', () => {
    const xml = modelXml(
      `<resources><object id="1" type="model">${TRIANGLE_MESH}</object></resources>` +
        '<build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 100 200 300"/></build>',
    );
    const mesh = parse3mf(makeZip({ '3D/3dmodel.model': xml }));
    return mesh.then((result) => {
      expect(Array.from(result.positions)).toEqual([100, 200, 300, 110, 200, 300, 100, 210, 305]);
    });
  });

  it('follows components, and applies the component transform before the item transform', async () => {
    const xml = modelXml(
      `<resources><object id="1">${TRIANGLE_MESH}</object>` +
        '<object id="2"><components><component objectid="1" transform="2 0 0 0 2 0 0 0 2 0 0 0"/></components></object></resources>' +
        '<build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></build>',
    );
    const mesh = await parse3mf(makeZip({ '3D/3dmodel.model': xml }));
    // scaled by 2 first, then moved 5 along x
    expect(Array.from(mesh.positions.slice(0, 6))).toEqual([5, 0, 0, 25, 0, 0]);
  });

  it('uses the colors of the file, per object and per triangle', async () => {
    const mesh2 =
      '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices>' +
      '<triangles><triangle v1="0" v2="1" v3="2" pid="5" p1="1"/><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';
    const xml = modelXml(
      '<resources><basematerials id="5"><base name="a" displaycolor="#FF0000FF"/><base name="b" displaycolor="#00FF00"/></basematerials>' +
        `<object id="1" pid="5" pindex="0">${mesh2}</object></resources><build><item objectid="1"/></build>`,
    );
    const mesh = await parse3mf(makeZip({ '3D/3dmodel.model': xml }));
    expect(Array.from(mesh.colors)).toEqual([0, 255, 0, 255, 0, 0]);
  });

  it('reads colors from the materials extension, as OpenSCAD writes them', async () => {
    const xml = modelXml(
      '<resources><m:colorgroup id="1"><m:color color="#F9D72CFF"/><m:color color="#FF4500FF"/></m:colorgroup>' +
        '<object id="2" pid="1" pindex="0"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices>' +
        '<triangles><triangle v1="0" v2="1" v3="2" pid="1" p1="1"/></triangles></mesh></object></resources><build><item objectid="2"/></build>',
      ' xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"',
    );
    const mesh = await parse3mf(makeZip({ '3D/3dmodel.model': xml }));
    expect(Array.from(mesh.colors)).toEqual([0xff, 0x45, 0x00]);
  });

  describe('colors that a slicer keeps in its own settings', () => {
    const tri = (n: number) =>
      `<object id="${n}" type="model">${TRIANGLE_MESH}</object>`.replace('<mesh>', '<mesh>');
    const root = modelXml(
      '<resources><object id="4" type="model"><components>' +
        '<component p:path="/3D/Objects/o.model" objectid="1"/>' +
        '<component p:path="/3D/Objects/o.model" objectid="2"/>' +
        '<component p:path="/3D/Objects/o.model" objectid="3"/>' +
        '</components></object></resources><build><item objectid="4"/></build>',
    );
    const parts = modelXml(`<resources>${tri(1)}${tri(2)}${tri(3)}</resources>`);
    const settings = (body: string) =>
      `<?xml version="1.0"?><config><object id="4"><metadata key="name" value="cone"/>${body}</object></config>`;
    const part = (id: number, extruder: number | undefined) =>
      `<part id="${id}" subtype="normal_part"><metadata key="name" value="p${id}"/>${
        extruder === undefined ? '' : `<metadata key="extruder" value="${extruder}"/>`
      }</part>`;
    const project = JSON.stringify({
      filament_colour: ['#505050', '#FDF7F8', '#FF5B17', '#FFCB47'],
    });
    const build = (modelSettings: string | undefined, projectSettings: string | null = project) =>
      makeZip({
        '3D/3dmodel.model': root,
        '3D/Objects/o.model': parts,
        ...(modelSettings === undefined ? {} : { 'Metadata/model_settings.config': modelSettings }),
        ...(projectSettings === null
          ? {}
          : { 'Metadata/project_settings.config': projectSettings }),
      });
    const triangleColors = (colors: Uint8Array) =>
      [0, 1, 2].map((t) => Array.from(colors.slice(t * 3, t * 3 + 3)));

    it('uses the filament of each part, and of the object for a part with none', async () => {
      const mesh = await parse3mf(
        build(
          `<?xml version="1.0"?><config><object id="4"><metadata key="extruder" value="1"/>${part(1, undefined)}${part(2, 3)}${part(3, 2)}</object></config>`,
        ),
      );
      expect(triangleColors(mesh.colors)).toEqual([
        [0x50, 0x50, 0x50],
        [0xff, 0x5b, 0x17],
        [0xfd, 0xf7, 0xf8],
      ]);
    });

    it('does not guess a color for a part with no filament', async () => {
      const mesh = await parse3mf(build(settings(part(1, 2) + part(2, undefined))));
      expect(triangleColors(mesh.colors)).toEqual([
        [0xfd, 0xf7, 0xf8],
        [...DEFAULT_COLOR],
        [...DEFAULT_COLOR],
      ]);
    });

    it('keeps the plain color for a filament that does not exist or is not a color', async () => {
      const mesh = await parse3mf(
        build(
          settings(part(1, 9) + part(2, 0) + part(3, 2)),
          JSON.stringify({ filament_colour: ['x', 'y'] }),
        ),
      );
      expect(triangleColors(mesh.colors)).toEqual([
        [...DEFAULT_COLOR],
        [...DEFAULT_COLOR],
        [...DEFAULT_COLOR],
      ]);
    });

    it('needs both of the slicer files, and ignores ones that are broken', async () => {
      const both = settings(part(1, 3));
      for (const zip of [
        build(both, null),
        build(undefined),
        build(both, 'not json'),
        build('<config><object id="4">', project),
        build(both, JSON.stringify({ filament_colour: 'red' })),
      ]) {
        const mesh = await parse3mf(zip);
        expect(triangleColors(mesh.colors)[0]).toEqual([...DEFAULT_COLOR]);
      }
    });

    it('lets the colors of the 3MF itself win', async () => {
      const colored = modelXml(
        '<resources><m:colorgroup id="9"><m:color color="#00FF00"/></m:colorgroup>' +
          `<object id="1" pid="9" pindex="0">${TRIANGLE_MESH}</object></resources>`,
        ' xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"',
      );
      const rootFile = modelXml(
        '<resources><object id="4"><components><component p:path="/3D/Objects/o.model" objectid="1"/></components></object></resources><build><item objectid="4"/></build>',
      );
      const mesh = await parse3mf(
        makeZip({
          '3D/3dmodel.model': rootFile,
          '3D/Objects/o.model': colored,
          'Metadata/model_settings.config': settings(part(1, 3)),
          'Metadata/project_settings.config': project,
        }),
      );
      expect(triangleColors(mesh.colors)[0]).toEqual([0, 255, 0]);
    });

    it('uses the filament of the part for everything nested inside of it', async () => {
      const nested = modelXml(
        `<resources><object id="1">${TRIANGLE_MESH}</object>` +
          '<object id="5"><components><component objectid="1"/></components></object>' +
          '<object id="4"><components><component objectid="5"/></components></object></resources>' +
          '<build><item objectid="4"/></build>',
      );
      const mesh = await parse3mf(
        makeZip({
          '3D/3dmodel.model': nested,
          'Metadata/model_settings.config': settings(part(5, 2)),
          'Metadata/project_settings.config': project,
        }),
      );
      expect(triangleColors(mesh.colors)[0]).toEqual([0xfd, 0xf7, 0xf8]);
    });

    it('colors an object that has a mesh itself with the filament of the object', async () => {
      const flat = modelXml(
        `<resources><object id="4" type="model">${TRIANGLE_MESH}</object></resources><build><item objectid="4"/></build>`,
      );
      const mesh = await parse3mf(
        makeZip({
          '3D/3dmodel.model': flat,
          'Metadata/model_settings.config':
            '<config><object id="4"><metadata key="extruder" value="4"/></object></config>',
          'Metadata/project_settings.config': project,
        }),
      );
      expect(triangleColors(mesh.colors)[0]).toEqual([0xff, 0xcb, 0x47]);
    });

    it('leaves out modifiers, negative parts and supports, which are not printed as they are', async () => {
      const subtypes = ['negative_part', 'modifier_part', 'support_blocker', 'support_enforcer'];
      const hidden = (subtype: string) =>
        `<part id="2" subtype="${subtype}"><metadata key="extruder" value="2"/></part>`;
      for (const subtype of subtypes) {
        const mesh = await parse3mf(
          build(
            `<config><object id="4"><metadata key="extruder" value="1"/>${part(1, 3)}${hidden(subtype)}${part(3, 2)}</object></config>`,
          ),
        );
        expect(mesh.positions.length / 9, subtype).toBe(2);
        expect(Array.from(mesh.colors), subtype).toEqual([0xff, 0x5b, 0x17, 0xfd, 0xf7, 0xf8]);
      }
      // A part with no subtype is a normal part.
      const plain = await parse3mf(
        build(
          '<config><object id="4"><part id="1"/><part id="2"/><part id="3"/></object></config>',
        ),
      );
      expect(plain.positions.length / 9).toBe(3);
    });

    describe('painted colors', () => {
      const painted = (paint: string | undefined, settings = '') =>
        makeZip({
          '3D/3dmodel.model': modelXml(
            '<resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="8" y="0" z="0"/><vertex x="0" y="8" z="0"/></vertices>' +
              `<triangles><triangle v1="0" v2="1" v3="2"${paint === undefined ? '' : ` paint_color="${paint}"`}/></triangles></mesh></object></resources><build><item objectid="1"/></build>`,
          ),
          'Metadata/model_settings.config':
            '<config><object id="1"><metadata key="extruder" value="1"/></object></config>',
          ...(settings === 'none' ? {} : { 'Metadata/project_settings.config': project }),
        });

      it('colors a whole triangle with the filament it is painted with', async () => {
        const mesh = await parse3mf(painted('0C'));
        expect(mesh.positions.length / 9).toBe(1);
        expect(Array.from(mesh.colors)).toEqual([0xff, 0x5b, 0x17]);
        const second = await parse3mf(painted('8'));
        expect(Array.from(second.colors)).toEqual([0xfd, 0xf7, 0xf8]);
      });

      it('keeps the color of the object for the parts that are not painted', async () => {
        const mesh = await parse3mf(painted('481'));
        // Two pieces: filament 2 on one, and filament 1 on the other.
        expect(mesh.positions.length / 9).toBe(2);
        expect(Array.from(mesh.colors)).toEqual([0xfd, 0xf7, 0xf8, 0x50, 0x50, 0x50]);
        const unpainted = await parse3mf(painted('0'));
        expect(Array.from(unpainted.colors)).toEqual([0x50, 0x50, 0x50]);
      });

      it('draws the pieces where the paint stops, in the middle of a triangle', async () => {
        const mesh = await parse3mf(painted('481'));
        // The first piece is from the middle of the long side (4, 4) to the corner (0, 8), and back.
        expect(Array.from(mesh.positions.slice(0, 9))).toEqual([4, 4, 0, 0, 8, 0, 0, 0, 0]);
      });

      it('ignores paint that is broken, or has no filament colors to use', async () => {
        for (const zip of [painted('zz'), painted('1'), painted('C')]) {
          const mesh = await parse3mf(zip);
          expect(Array.from(mesh.colors)).toEqual([0x50, 0x50, 0x50]);
        }
        const noColors = await parse3mf(painted('0C', 'none'));
        expect(noColors.positions.length / 9).toBe(1);
        expect(Array.from(noColors.colors)).toEqual([...DEFAULT_COLOR]);
      });

      it('uses the default color for a filament that does not exist', async () => {
        // Filament 17 is not in the list of 4.
        const mesh = await parse3mf(painted('EC'));
        expect(Array.from(mesh.colors)).toEqual([0x50, 0x50, 0x50]);
      });
    });
  });

  it('follows the model path of _rels/.rels, and objects kept in other files', async () => {
    const parts = modelXml(`<resources><object id="7">${TRIANGLE_MESH}</object></resources>`);
    const root = modelXml(
      '<resources><object id="1"><components><component p:path="/3D/Objects/o.model" objectid="7"/></components></object></resources><build><item objectid="1"/></build>',
    );
    const mesh = await parse3mf(
      makeZip({
        '_rels/.rels': rels('/3D/main.model'),
        '3D/main.model': root,
        '3D/Objects/o.model': parts,
      }),
    );
    expect(mesh.positions.length / 9).toBe(1);
  });

  it('does not loop forever on components that contain themselves', async () => {
    const xml = modelXml(
      `<resources><object id="1">${TRIANGLE_MESH}<components><component objectid="1"/></components></object></resources><build><item objectid="1"/></build>`,
    );
    const mesh = await parse3mf(makeZip({ '3D/3dmodel.model': xml }));
    expect(mesh.positions.length / 9).toBeGreaterThan(0);
    expect(mesh.positions.length / 9).toBeLessThan(20);
  });

  it('refuses a 3MF with no shape, no model, or that is not a zip', async () => {
    await expect(
      parse3mf(makeZip({ '3D/3dmodel.model': modelXml('<resources/><build/>') })),
    ).rejects.toThrow(MeshError);
    await expect(parse3mf(makeZip({ 'readme.txt': 'hi' }))).rejects.toThrow(MeshError);
    await expect(parse3mf(Buffer.from('plain text'))).rejects.toThrow();
  });
});
