import { XMLParser } from 'fast-xml-parser';
import yauzl from 'yauzl';
import { DEFAULT_COLOR, MeshError, finishMesh, type Mesh } from './mesh.js';
import { decodePaint, type Vec3 } from './paintColor.js';

/** The biggest model description (the XML) that is read from a 3MF. */
const MAX_XML_BYTES = 150 * 1024 * 1024;
const MAX_FILES = 200;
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

/** Reads some files of a zip into memory. Nothing is written to disk. */
function readZipFiles(
  zipData: Buffer,
  wanted: (name: string) => boolean,
): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(zipData, { lazyEntries: true }, (openError, zip) => {
      if (openError !== null) {
        reject(openError);
        return;
      }
      const files = new Map<string, Buffer>();
      let total = 0;
      zip.on('error', reject);
      zip.on('end', () => resolve(files));
      zip.on('entry', (entry: yauzl.Entry) => {
        if (!wanted(entry.fileName) || entry.isEncrypted()) {
          zip.readEntry();
          return;
        }
        total += entry.uncompressedSize;
        if (total > MAX_XML_BYTES || files.size >= MAX_FILES) {
          zip.close();
          reject(new MeshError('the 3MF description is too big'));
          return;
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError !== null) {
            reject(streamError);
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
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

interface ModelFile {
  objects: Map<string, Node>;
  /** Property group id → colors, from `basematerials` and `colorgroup`. */
  colors: Map<string, ([number, number, number] | null)[]>;
  items: Node[];
}

function readModelFile(data: Buffer): ModelFile {
  const model = asNode(asNode(xml.parse(data))?.['model']);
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
  return { objects, colors, items };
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

const NO_SLICER_COLORS: SlicerColors = { objects: new Map(), filaments: [] };

const positiveInteger = (text: unknown): number | undefined => {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : undefined;
};

function readSlicerColors(modelSettings: Buffer | undefined, projectSettings: Buffer | undefined) {
  if (modelSettings === undefined || projectSettings === undefined) {
    return NO_SLICER_COLORS;
  }
  let filaments: SlicerColors['filaments'];
  try {
    const settings = JSON.parse(projectSettings.toString('utf8')) as Record<string, unknown>;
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
  const config = asNode(asNode(xml.parse(modelSettings))?.['config']);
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

/**
 * Reads the shape of a 3MF: every item of the build, with its position and
 * its colors. Parts that are kept in other files of the 3MF (as slicers do)
 * are followed.
 */
export async function parse3mf(data: Buffer): Promise<Mesh> {
  const files = await readZipFiles(
    data,
    (name) =>
      /\.model$/i.test(name) ||
      /\.rels$/i.test(name) ||
      name === 'Metadata/model_settings.config' ||
      name === 'Metadata/project_settings.config',
  );
  const slicer = readSlicerColors(
    files.get('Metadata/model_settings.config'),
    files.get('Metadata/project_settings.config'),
  );

  let rootPath = '3D/3dmodel.model';
  const rels = files.get('_rels/.rels');
  if (rels !== undefined) {
    for (const rel of asList(
      asNode(asNode(xml.parse(rels))?.['Relationships'])?.['Relationship'],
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

  const positions: number[] = [];
  const colors: number[] = [];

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
      const vertices = asList(asNode(mesh['vertices'])?.['vertex']);
      const coordinates = new Float64Array(vertices.length * 3);
      const m = matrix as number[];
      vertices.forEach((vertex, i) => {
        const x = Number(attr(vertex, 'x'));
        const y = Number(attr(vertex, 'y'));
        const z = Number(attr(vertex, 'z'));
        coordinates[i * 3] =
          x * (m[0] as number) + y * (m[3] as number) + z * (m[6] as number) + (m[9] as number);
        coordinates[i * 3 + 1] =
          x * (m[1] as number) + y * (m[4] as number) + z * (m[7] as number) + (m[10] as number);
        coordinates[i * 3 + 2] =
          x * (m[2] as number) + y * (m[5] as number) + z * (m[8] as number) + (m[11] as number);
      });
      // The color of the filament a slicer prints this object or part with.
      const settings = slicer.objects.get(owner?.object ?? id);
      const filament =
        (owner?.part === undefined ? undefined : settings?.parts.get(owner.part)) ??
        settings?.extruder;
      const slicerColor = filament === undefined ? null : (slicer.filaments[filament - 1] ?? null);
      const objectGroup = attr(object, 'pid');
      const objectIndex = Number(attr(object, 'pindex') ?? 0);
      const addTriangle = (p0: Vec3, p1: Vec3, p2: Vec3, color: readonly number[]): void => {
        positions.push(...p0, ...p1, ...p2);
        colors.push(color[0] as number, color[1] as number, color[2] as number);
      };
      for (const triangle of asList(asNode(mesh['triangles'])?.['triangle'])) {
        const corners = [attr(triangle, 'v1'), attr(triangle, 'v2'), attr(triangle, 'v3')].map(
          (text) => Number(text) * 3,
        );
        if (corners.some((c) => !(c >= 0) || c + 2 >= coordinates.length)) {
          continue;
        }
        const [p0, p1, p2] = corners.map((c): Vec3 => [
          coordinates[c] as number,
          coordinates[c + 1] as number,
          coordinates[c + 2] as number,
        ]) as [Vec3, Vec3, Vec3];
        const group = attr(triangle, 'pid') ?? objectGroup;
        const index = Number(attr(triangle, 'p1') ?? attr(triangle, 'pindex') ?? objectIndex);
        // The colors of the 3MF itself come first, then those of the slicer.
        const color =
          (group === undefined ? null : file.colors.get(group)?.[index]) ??
          slicerColor ??
          DEFAULT_COLOR;
        // Parts of a triangle can be painted with other filaments.
        const paint = attr(triangle, 'paint_color');
        const pieces =
          paint === undefined || slicer.filaments.length === 0
            ? null
            : decodePaint(paint, p0, p1, p2);
        if (pieces === null) {
          addTriangle(p0, p1, p2, color);
        } else {
          for (const piece of pieces) {
            const painted = piece.state === 0 ? null : slicer.filaments[piece.state - 1];
            addTriangle(...piece.corners, painted ?? color);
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

  return finishMesh({ positions: Float32Array.from(positions), colors: Uint8Array.from(colors) });
}
