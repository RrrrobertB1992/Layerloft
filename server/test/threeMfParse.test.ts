import { parse3mfFiles } from '@layerloft/shared/threeMf';
import { describe, expect, it } from 'vitest';
import { modelXml } from './helpers/mesh.js';

/** A 3MF with only a model file, given as the text of the `<resources>` and `<build>`. */
function parse(model: string) {
  return parse3mfFiles(new Map([['3D/3dmodel.model', new TextEncoder().encode(model)]]));
}

const object = (mesh: string, attributes = '') => `<object id="1"${attributes}>${mesh}</object>`;
const build = '<build><item objectid="1"/></build>';
const resources = (inner: string) => `<resources>${inner}</resources>${build}`;

const corner = (n: number) => [n, n * 2, n * 3];

/** The same triangle written in different ways must read the same. */
describe('reading the lists of vertices and triangles', () => {
  const expected = [...corner(0), ...corner(1), ...corner(2)];

  it('reads the usual way of writing them', () => {
    const mesh = parse(
      modelXml(
        resources(
          object(
            '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="2" z="3"/><vertex x="2" y="4" z="6"/></vertices>' +
              '<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>',
          ),
        ),
      ),
    );
    expect([...mesh.positions]).toEqual(expected);
  });

  it('reads attributes in any order, with single quotes, spaces, line breaks, and other attributes', () => {
    const mesh = parse(
      modelXml(
        resources(
          object(
            `<mesh><vertices>
              <vertex z='0' y="0" x="0"/>
              <vertex  x = "1"
                       y="2" z="3" />
              <vertex x="2" y="4" z="6" extra="yes"></vertex>
            </vertices><triangles>
              <triangle v3='2' v2="1" v1="0"/>
            </triangles></mesh>`,
          ),
        ),
      ),
    );
    expect([...mesh.positions]).toEqual(expected);
  });

  it('reads elements and attributes that have a namespace prefix', () => {
    const mesh = parse(
      `<?xml version="1.0"?><c:model xmlns:c="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="urn:p">` +
        `<c:resources><c:object id="1"><c:mesh><c:vertices>` +
        `<c:vertex c:x="0" c:y="0" c:z="0"/><c:vertex c:x="1" c:y="2" c:z="3"/><c:vertex c:x="2" c:y="4" c:z="6"/>` +
        `</c:vertices><c:triangles><c:triangle c:v1="0" c:v2="1" c:v3="2"/></c:triangles></c:mesh></c:object></c:resources>` +
        `<c:build><c:item objectid="1"/></c:build></c:model>`,
    );
    expect([...mesh.positions]).toEqual(expected);
  });

  it('applies the transform of the item to every vertex', () => {
    const mesh = parse(
      modelXml(
        `<resources>${object(
          '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>',
        )}</resources><build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 10 20 30"/></build>`,
      ),
    );
    expect([...mesh.positions]).toEqual([10, 20, 30, 11, 20, 30, 10, 21, 30]);
  });

  it('skips triangles that point at vertices that are not there, or have broken numbers', () => {
    const mesh = parse(
      modelXml(
        resources(
          object(
            '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="2" z="3"/><vertex x="2" y="4" z="6"/></vertices>' +
              '<triangles><triangle v1="0" v2="1" v3="9"/><triangle v1="-1" v2="1" v3="2"/><triangle v1="a" v2="1" v3="2"/>' +
              '<triangle v1="0" v2="1"/><triangle v1="0" v2="1" v3="2"/></triangles></mesh>',
          ),
        ),
      ),
    );
    expect([...mesh.positions]).toEqual(expected);
  });

  it('drops a triangle with a broken coordinate, and refuses a model with no shape', () => {
    const mesh = parse(
      modelXml(
        resources(
          object(
            '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="2" z="3"/><vertex x="2" y="4" z="6"/><vertex x="x" y="1" z="1"/></vertices>' +
              '<triangles><triangle v1="0" v2="1" v3="3"/><triangle v1="0" v2="1" v3="2"/></triangles></mesh>',
          ),
        ),
      ),
    );
    expect(mesh.positions.length).toBe(9);
    expect(() =>
      parse(modelXml(resources(object('<mesh><vertices/><triangles/></mesh>')))),
    ).toThrow();
    expect(() => parse(modelXml(resources(object('<mesh></mesh>'))))).toThrow();
  });

  it('reads the colors of triangles from the property attributes, also when they are given in another order', () => {
    const mesh = parse(
      modelXml(
        resources(
          '<basematerials id="5"><base name="red" displaycolor="#FF0000"/><base name="blue" displaycolor="#0000FF"/></basematerials>' +
            object(
              '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="2" z="3"/><vertex x="2" y="4" z="6"/></vertices>' +
                '<triangles><triangle v1="0" v2="1" v3="2" pid="5" p1="1"/><triangle p1="0" pid="5" v3="2" v2="1" v1="0"/>' +
                '<triangle v1="0" v2="1" v3="2"/></triangles></mesh>',
              ' pid="5" pindex="1"',
            ),
        ),
      ),
    );
    expect([...mesh.colors]).toEqual([0, 0, 255, 255, 0, 0, 0, 0, 255]);
  });

  it('reads a model that is much bigger than the usual test file, and keeps every triangle', () => {
    const count = 40_000;
    const vertices = Array.from(
      { length: count + 2 },
      (_, i) => `<vertex x="${i}" y="${i % 7}" z="${i % 11}"/>`,
    ).join('');
    const triangles = Array.from(
      { length: count },
      (_, i) => `<triangle v1="${i}" v2="${i + 1}" v3="${i + 2}"/>`,
    ).join('');
    const mesh = parse(
      modelXml(
        resources(
          object(
            `<mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh>`,
          ),
        ),
      ),
    );
    expect(mesh.positions.length).toBe(count * 9);
    // The last triangle uses the last three vertices.
    const last = Array.from(mesh.positions.slice(-9));
    expect(last).toEqual([
      count - 1,
      (count - 1) % 7,
      (count - 1) % 11,
      count,
      count % 7,
      count % 11,
      count + 1,
      (count + 1) % 7,
      (count + 1) % 11,
    ]);
  });

  it('reads numbers with an exponent, and with many digits, the way `Number` does', () => {
    const mesh = parse(
      modelXml(
        resources(
          object(
            '<mesh><vertices><vertex x="1.5e-05" y="-2E+2" z="0.1234567890123456789"/><vertex x="1" y="2" z="3"/><vertex x="1234567890123456789" y="0" z="0"/></vertices>' +
              '<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>',
          ),
        ),
      ),
    );
    expect([...mesh.positions]).toEqual(
      ['1.5e-05', '-200', '0.1234567890123456789', '1', '2', '3', '1234567890123456789', '0', '0']
        .map(Number)
        .map(Math.fround),
    );
  });

  it('gives the same mesh for the usual way of writing a list and for the same list written another way', () => {
    const count = 300;
    const usualVertices = Array.from(
      { length: count },
      (_, i) => `<vertex x="${i * 0.25}" y="${-i}" z="${(i % 9) / 8}"/>`,
    );
    const usualTriangles = Array.from(
      { length: count - 2 },
      (_, i) =>
        `<triangle v1="${i}" v2="${i + 1}" v3="${i + 2}"${i % 3 === 0 ? ' paint_color="4"' : ''}/>`,
    );
    const build = (vertices: string[], triangles: string[], settings = '') =>
      parse(
        modelXml(
          resources(
            object(
              `<mesh><vertices>${vertices.join('\n')}</vertices><triangles>${triangles.join('\n')}</triangles></mesh>`,
            ),
          ) + settings,
        ),
      );
    const usual = build(usualVertices, usualTriangles);
    // The same, with a space before the end of each element: not the usual form.
    const other = build(
      usualVertices.map((v) => v.replace('/>', ' />')),
      usualTriangles.map((t) => t.replace('/>', ' />')),
    );
    expect(usual.positions.length).toBe((count - 2) * 9);
    expect(
      Buffer.from(other.positions.buffer, other.positions.byteOffset, other.positions.byteLength),
    ).toEqual(
      Buffer.from(usual.positions.buffer, usual.positions.byteOffset, usual.positions.byteLength),
    );
    expect([...other.colors]).toEqual([...usual.colors]);
  });
});
