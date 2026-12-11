import { XMLParser } from 'fast-xml-parser';
import { DEFAULT_COLOR, MeshError, finishMesh, type Mesh } from './mesh.js';
import { decodePaint, type Vec3 } from './paintColor.js';

export { DEFAULT_COLOR, MeshError, finishMesh, type Mesh };
export { objMaterialLibraries, parseMaterials, parseObj } from './obj.js';
export { decodePaint, type PaintedPiece, type Vec3 } from './paintColor.js';

const MAX_DEPTH = 8;

/** 12 numbers: a 3×3 matrix and a shift, row by row, as in the 3MF format. */
type Affine = readonly number[];
const IDENTITY: Affine = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

function parseTransform(text: unknown): Affine {
  if (typeof text !== 'string') {
    return IDENTITY;
  }
  const numbers = text.trim().split(/\s+/).map(Number);
  return numbers.length === 12 && numbers.every(Number.isFinite) ? numbers : IDENTITY;
}

/** The transform that does `first`, then `second`. */
function compose(first: Affine, second: Affine): Affine {
  const a = first as number[];
  const b = second as number[];
  const at = (m: number[], i: number) => m[i] as number;
  const out: number[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out.push(
        at(a, row * 3) * at(b, col) +
          at(a, row * 3 + 1) * at(b, 3 + col) +
          at(a, row * 3 + 2) * at(b, 6 + col),
      );
    }
  }
  for (let col = 0; col < 3; col++) {
    out.push(
      at(a, 9) * at(b, col) +
        at(a, 10) * at(b, 3 + col) +
        at(a, 11) * at(b, 6 + col) +
        at(b, 9 + col),
    );
  }
  return out;
}

const ARRAY_TAGS = new Set([
  'part',
  'metadata',
  'object',
  'item',
  'component',
  'vertex',
  'triangle',
  'basematerials',
  'colorgroup',
  'base',
  'color',
  'Relationship',
]);

// Available in Node and in every browser, but not in this package's type libraries.
declare const TextDecoder: new () => { decode(input: Uint8Array): string };
const decoder = new TextDecoder();
const text = (data: Uint8Array): string => decoder.decode(data);

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseAttributeValue: false,
  parseTagValue: false,
  // The colors of OpenSCAD and others are `m:colorgroup`, and paths are `p:path`.
  removeNSPrefix: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

type Node = Record<string, unknown>;
const asNode = (value: unknown): Node | undefined =>
  typeof value === 'object' && value !== null ? (value as Node) : undefined;
const asList = (value: unknown): Node[] => (Array.isArray(value) ? (value as Node[]) : []);
const attr = (node: Node, name: string): string | undefined => {
  const value = node[`@_${name}`];
  return typeof value === 'string' ? value : undefined;
};

function colorOf(text: string | undefined): [number, number, number] | null {
  const match = /^#?([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/.exec(text ?? '');
  if (match === null) {
    return null;
  }
  const value = Number.parseInt(match[1] as string, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * The triangles of one `<triangles>` list. A model can have hundreds of
 * thousands of them, so they are read straight into numbers and never become
 * an XML tree, which is what made big models slow to open.
 */
type TriangleExtra = { pid?: string; p1?: string; pindex?: string; paint?: string };

interface TriangleData {
  /** v1, v2, v3 of each triangle, times 3, as the numbers in the file (NaN if there is none). */
  corners: Float64Array;
  /** The few attributes that only some triangles carry, by the number of the triangle. */
  extras: Map<number, TriangleExtra>;
}

interface ModelFile {
  objects: Map<string, Node>;
  /** Property group id → colors, from `basematerials` and `colorgroup`. */
  colors: Map<string, ([number, number, number] | null)[]>;
  items: Node[];
  /** x, y, z of the vertices of each `<vertices>` list, by the number the list was given. */
  vertices: Map<string, Float64Array>;
  triangles: Map<string, TriangleData>;
}

/** The attribute that stands in for a `<vertices>` or `<triangles>` list in the tree. */
const LIST_ATTRIBUTE = 'llist';

const LIST = /<((?:[\w.-]+:)?)(vertices|triangles)\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1\2\s*>)/g;
const ELEMENT = /<(?:[\w.-]+:)?(?:vertex|triangle)\b([^>]*?)\/?>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The attributes of the start tag text `attributes`, calling `use` for each, without a namespace prefix. */
function eachAttribute(attributes: string, use: (name: string, value: string) => void): void {
  ATTRIBUTE.lastIndex = 0;
  for (let match = ATTRIBUTE.exec(attributes); match !== null; match = ATTRIBUTE.exec(attributes)) {
    const name = match[1] as string;
    use(name.slice(name.lastIndexOf(':') + 1), match[2] ?? (match[3] as string));
  }
}

// The usual way a program writes a vertex and a triangle. Anything else, such
// as another order, other quotes, or more attributes, is read attribute by attribute.
const PLAIN_VERTEX = /^\s*x="([^"]*)"\s+y="([^"]*)"\s+z="([^"]*)"\s*$/;
const PLAIN_TRIANGLE = /^\s*v1="([^"]*)"\s+v2="([^"]*)"\s+v3="([^"]*)"\s*$/;

function readVertexList(body: string): Float64Array {
  const numbers: number[] = [];
  ELEMENT.lastIndex = 0;
  for (let match = ELEMENT.exec(body); match !== null; match = ELEMENT.exec(body)) {
    const plain = PLAIN_VERTEX.exec(match[1] as string);
    if (plain !== null) {
      numbers.push(Number(plain[1]), Number(plain[2]), Number(plain[3]));
      continue;
    }
    let x = NaN;
    let y = NaN;
    let z = NaN;
    eachAttribute(match[1] as string, (name, value) => {
      if (name === 'x') {
        x = Number(value);
      } else if (name === 'y') {
        y = Number(value);
      } else if (name === 'z') {
        z = Number(value);
      }
    });
    numbers.push(x, y, z);
  }
  return Float64Array.from(numbers);
}

function readTriangleList(body: string): TriangleData {
  const numbers: number[] = [];
  const extras: TriangleData['extras'] = new Map();
  ELEMENT.lastIndex = 0;
  for (let match = ELEMENT.exec(body); match !== null; match = ELEMENT.exec(body)) {
    const plain = PLAIN_TRIANGLE.exec(match[1] as string);
    if (plain !== null) {
      numbers.push(Number(plain[1]) * 3, Number(plain[2]) * 3, Number(plain[3]) * 3);
      continue;
    }
    let v1 = NaN;
    let v2 = NaN;
    let v3 = NaN;
    let extra: TriangleExtra | undefined;
    eachAttribute(match[1] as string, (name, value) => {
      if (name === 'v1') {
        v1 = Number(value) * 3;
      } else if (name === 'v2') {
        v2 = Number(value) * 3;
      } else if (name === 'v3') {
        v3 = Number(value) * 3;
      } else if (name === 'pid' || name === 'p1' || name === 'pindex') {
        extra ??= {};
        extra[name] = value;
      } else if (name === 'paint_color') {
        extra ??= {};
        extra.paint = value;
      }
    });
    if (extra !== undefined) {
      extras.set(numbers.length / 3, extra);
    }
    numbers.push(v1, v2, v3);
  }
  return { corners: Float64Array.from(numbers), extras };
}

function readModelFile(data: Uint8Array): ModelFile {
  // The lists of vertices and triangles are taken out of the text first and
  // read on their own, so the XML parser only sees the small rest.
  const vertices = new Map<string, Float64Array>();
  const triangles = new Map<string, TriangleData>();
  let lists = 0;
  const rest = text(data).replace(LIST, (_all, prefix: string, name: string, body?: string) => {
    const id = String(lists++);
    if (name === 'vertices') {
      vertices.set(id, readVertexList(body ?? ''));
    } else {
      triangles.set(id, readTriangleList(body ?? ''));
    }
    return `<${prefix}${name} ${LIST_ATTRIBUTE}="${id}"/>`;
  });
  const model = asNode(asNode(xml.parse(rest))?.['model']);
  const resources = asNode(model?.['resources']);
  const objects = new Map<string, Node>();
  for (const object of asList(resources?.['object'])) {
    const id = attr(object, 'id');
    if (id !== undefined) {
      objects.set(id, object);
    }
  }
  const colors: ModelFile['colors'] = new Map();
  for (const group of asList(resources?.['basematerials'])) {
    const id = attr(group, 'id');
    if (id !== undefined) {
      colors.set(
        id,
        asList(group['base']).map((base) => colorOf(attr(base, 'displaycolor'))),
      );
    }
  }
  for (const group of asList(resources?.['colorgroup'])) {
    const id = attr(group, 'id');
    if (id !== undefined) {
      colors.set(
        id,
        asList(group['color']).map((color) => colorOf(attr(color, 'color'))),
      );
    }
  }
  const items = asList(asNode(model?.['build'])?.['item']);
  return { objects, colors, items, vertices, triangles };
}

/**
 * What slicers (OrcaSlicer, Bambu Studio) keep outside the model data: which
 * filament each object and part is printed with, and the color of each filament.
 */
interface SlicerColors {
  /**
   * Object id → its filament, the filament of each of its parts, and the parts
   * that are not printed as they are (modifiers, negative parts, supports).
   */
  objects: Map<
    string,
    { extruder: number | undefined; parts: Map<string, number>; hidden: Set<string> }
  >;
  /** The color of filament 1, 2, 3, ... */
  filaments: ([number, number, number] | null)[];
}

export const SLICER_MODEL_SETTINGS = 'Metadata/model_settings.config';
export const SLICER_PROJECT_SETTINGS = 'Metadata/project_settings.config';

const NO_SLICER_COLORS: SlicerColors = { objects: new Map(), filaments: [] };

const positiveInteger = (text: unknown): number | undefined => {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : undefined;
};

function readSlicerColors(
  modelSettings: Uint8Array | undefined,
  projectSettings: Uint8Array | undefined,
): SlicerColors {
  if (modelSettings === undefined || projectSettings === undefined) {
    return NO_SLICER_COLORS;
  }
  let filaments: SlicerColors['filaments'];
  try {
    const settings = JSON.parse(text(projectSettings)) as Record<string, unknown>;
    const list = settings['filament_colour'];
    if (!Array.isArray(list)) {
      return NO_SLICER_COLORS;
    }
    filaments = list.map((entry) => colorOf(typeof entry === 'string' ? entry : undefined));
  } catch {
    return NO_SLICER_COLORS;
  }

  const metadataOf = (node: Node, key: string): string | undefined => {
    for (const entry of asList(node['metadata'])) {
      if (attr(entry, 'key') === key) {
        return attr(entry, 'value');
      }
    }
    return undefined;
  };

  const extruderOf = (node: Node): number | undefined => {
    return positiveInteger(metadataOf(node, 'extruder'));
  };

  const objects: SlicerColors['objects'] = new Map();
  const config = asNode(asNode(xml.parse(text(modelSettings)))?.['config']);
  for (const object of asList(config?.['object'])) {
    const id = attr(object, 'id');
    if (id === undefined) {
      continue;
    }
    const parts = new Map<string, number>();
    const hidden = new Set<string>();
    for (const part of asList(object['part'])) {
      const partId = attr(part, 'id');
      if (partId === undefined) {
        continue;
      }
      const extruder = extruderOf(part);
      if (extruder !== undefined) {
        parts.set(partId, extruder);
      }
      // Only normal parts are printed. The others change how the object is printed.
      const subtype = attr(part, 'subtype');
      if (subtype !== undefined && subtype !== 'normal_part') {
        hidden.add(partId);
      }
    }
    objects.set(id, { extruder: extruderOf(object), parts, hidden });
  }
  return { objects, filaments };
}

function normalizePath(path: string): string {
  return path.replace(/^\/+/, '');
}

/** The names of the files inside a 3MF that `parse3mfFiles` needs. */
export const needed3mfFile = (name: string): boolean =>
  /\.model$/i.test(name) ||
  /\.rels$/i.test(name) ||
  name === SLICER_MODEL_SETTINGS ||
  name === SLICER_PROJECT_SETTINGS;

/**
 * True if the two settings files that OrcaSlicer and Bambu Studio keep in a
 * 3MF are there and name the colors of the filaments.
 */
export function hasSlicerColors(
  modelSettings: Uint8Array | undefined,
  projectSettings: Uint8Array | undefined,
): boolean {
  return readSlicerColors(modelSettings, projectSettings).filaments.length > 0;
}

/**
 * The triangles found so far, in typed arrays that grow as needed. (Pushing
 * every number into ordinary arrays was slow for models with many triangles.)
 */
class TriangleBuffer {
  private positions = new Float32Array(9 * 1024);
  private colors = new Uint8Array(3 * 1024);
  private count = 0;

  private room(): void {
    if ((this.count + 1) * 9 > this.positions.length) {
      const positions = new Float32Array(this.positions.length * 2);
      positions.set(this.positions);
      this.positions = positions;
      const colors = new Uint8Array(this.colors.length * 2);
      colors.set(this.colors);
      this.colors = colors;
    }
  }

  /** A triangle whose corners are at these positions (already times 3) of `coordinates`. */
  add(
    coordinates: Float64Array,
    c0: number,
    c1: number,
    c2: number,
    color: readonly number[],
  ): void {
    this.room();
    const at = this.count * 9;
    for (let k = 0; k < 3; k++) {
      this.positions[at + k] = coordinates[c0 + k] as number;
      this.positions[at + 3 + k] = coordinates[c1 + k] as number;
      this.positions[at + 6 + k] = coordinates[c2 + k] as number;
    }
    this.setColor(color);
  }

  /** A triangle given as its three corners. */
  addCorners(corners: readonly [Vec3, Vec3, Vec3], color: readonly number[]): void {
    this.room();
    const at = this.count * 9;
    for (let corner = 0; corner < 3; corner++) {
      const point = corners[corner] as Vec3;
      for (let k = 0; k < 3; k++) {
        this.positions[at + corner * 3 + k] = point[k] as number;
      }
    }
    this.setColor(color);
  }

  private setColor(color: readonly number[]): void {
    const at = this.count * 3;
    this.colors[at] = color[0] as number;
    this.colors[at + 1] = color[1] as number;
    this.colors[at + 2] = color[2] as number;
    this.count++;
  }

  toMesh(): Mesh {
    return {
      positions: this.positions.subarray(0, this.count * 9),
      colors: this.colors.subarray(0, this.count * 3),
    };
  }
}

/**
 * Reads the shape of a 3MF from the files inside it (`needed3mfFile` names
 * the ones that are needed): every item of the build, with its position and
 * its colors. Parts that are kept in other files of the 3MF (as slicers do)
 * are followed. Throws a `MeshError` if there is no shape.
 */
export function parse3mfFiles(files: ReadonlyMap<string, Uint8Array>): Mesh {
  const slicer = readSlicerColors(
    files.get(SLICER_MODEL_SETTINGS),
    files.get(SLICER_PROJECT_SETTINGS),
  );

  let rootPath = '3D/3dmodel.model';
  const rels = files.get('_rels/.rels');
  if (rels !== undefined) {
    for (const rel of asList(
      asNode(asNode(xml.parse(text(rels)))?.['Relationships'])?.['Relationship'],
    )) {
      if (/3dmodel$/i.test(attr(rel, 'Type') ?? '')) {
        rootPath = normalizePath(attr(rel, 'Target') ?? rootPath);
      }
    }
  }

  const parsed = new Map<string, ModelFile>();
  const load = (path: string): ModelFile | undefined => {
    const key = normalizePath(path);
    const existing = parsed.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const data = files.get(key);
    if (data === undefined) {
      return undefined;
    }
    const file = readModelFile(data);
    parsed.set(key, file);
    return file;
  };

  const root = load(rootPath);
  if (root === undefined) {
    throw new MeshError('the 3MF has no model');
  }

  const out = new TriangleBuffer();

  const addObject = (
    file: ModelFile,
    filePath: string,
    id: string,
    matrix: Affine,
    depth: number,
    /** The object of the build, and the part of it, that this is inside of. */
    owner: { object: string; part: string | undefined } | undefined,
  ): void => {
    const object = file.objects.get(id);
    if (object === undefined || depth > MAX_DEPTH) {
      return;
    }
    const mesh = asNode(object['mesh']);
    if (mesh !== undefined) {
      const listOf = (name: string): string | undefined => {
        const list = asNode(mesh[name]);
        return list === undefined ? undefined : attr(list, LIST_ATTRIBUTE);
      };
      const raw = file.vertices.get(listOf('vertices') ?? '') ?? new Float64Array(0);
      const triangleData = file.triangles.get(listOf('triangles') ?? '');
      const coordinates = new Float64Array(raw.length);
      const m = matrix as number[];
      for (let i = 0; i + 2 < raw.length; i += 3) {
        const x = raw[i] as number;
        const y = raw[i + 1] as number;
        const z = raw[i + 2] as number;
        coordinates[i] =
          x * (m[0] as number) + y * (m[3] as number) + z * (m[6] as number) + (m[9] as number);
        coordinates[i + 1] =
          x * (m[1] as number) + y * (m[4] as number) + z * (m[7] as number) + (m[10] as number);
        coordinates[i + 2] =
          x * (m[2] as number) + y * (m[5] as number) + z * (m[8] as number) + (m[11] as number);
      }
      // The color of the filament a slicer prints this object or part with.
      const settings = slicer.objects.get(owner?.object ?? id);
      const filament =
        (owner?.part === undefined ? undefined : settings?.parts.get(owner.part)) ??
        settings?.extruder;
      const slicerColor = filament === undefined ? null : (slicer.filaments[filament - 1] ?? null);
      const objectGroup = attr(object, 'pid');
      const objectIndex = Number(attr(object, 'pindex') ?? 0);
      const corners = triangleData?.corners ?? new Float64Array(0);
      for (let t = 0; t * 3 < corners.length; t++) {
        const c0 = corners[t * 3] as number;
        const c1 = corners[t * 3 + 1] as number;
        const c2 = corners[t * 3 + 2] as number;
        const limit = coordinates.length;
        if (
          !(c0 >= 0) ||
          c0 + 2 >= limit ||
          !(c1 >= 0) ||
          c1 + 2 >= limit ||
          !(c2 >= 0) ||
          c2 + 2 >= limit
        ) {
          continue;
        }
        const extra = triangleData?.extras.get(t);
        const group = extra?.pid ?? objectGroup;
        const index = Number(extra?.p1 ?? extra?.pindex ?? objectIndex);
        // The colors of the 3MF itself come first, then those of the slicer.
        const color =
          (group === undefined ? null : file.colors.get(group)?.[index]) ??
          slicerColor ??
          DEFAULT_COLOR;
        // Parts of a triangle can be painted with other filaments.
        const pieces =
          extra?.paint === undefined || slicer.filaments.length === 0
            ? null
            : decodePaint(
                extra.paint,
                [coordinates[c0], coordinates[c0 + 1], coordinates[c0 + 2]] as Vec3,
                [coordinates[c1], coordinates[c1 + 1], coordinates[c1 + 2]] as Vec3,
                [coordinates[c2], coordinates[c2 + 1], coordinates[c2 + 2]] as Vec3,
              );
        if (pieces === null) {
          out.add(coordinates, c0, c1, c2, color);
        } else {
          for (const piece of pieces) {
            const painted = piece.state === 0 ? null : slicer.filaments[piece.state - 1];
            out.addCorners(piece.corners, painted ?? color);
          }
        }
      }
    }
    for (const component of asList(asNode(object['components'])?.['component'])) {
      const target = attr(component, 'objectid');
      if (target === undefined) {
        continue;
      }
      if (owner === undefined && slicer.objects.get(id)?.hidden.has(target)) {
        continue;
      }
      const placed = compose(parseTransform(attr(component, 'transform')), matrix);
      const otherPath = attr(component, 'path');
      const other = otherPath === undefined ? file : load(otherPath);
      if (other !== undefined) {
        addObject(
          other,
          otherPath === undefined ? filePath : otherPath,
          target,
          placed,
          depth + 1,
          // The first level of components are the parts of the object.
          owner ?? { object: id, part: target },
        );
      }
    }
  };

  for (const item of root.items) {
    const id = attr(item, 'objectid');
    if (id !== undefined) {
      addObject(root, rootPath, id, parseTransform(attr(item, 'transform')), 0, undefined);
    }
  }

  return finishMesh(out.toMesh());
}
