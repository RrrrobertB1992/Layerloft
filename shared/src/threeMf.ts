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
declare const TextDecoder: new (label?: string) => { decode(input: Uint8Array): string };
const decoder = new TextDecoder();
const text = (data: Uint8Array): string => decoder.decode(data);
/** One character for each byte, so a position in the text is a position in the bytes. For finding things, not for names. */
const latin1Decoder = new TextDecoder('latin1');
const latin1 = (data: Uint8Array): string => latin1Decoder.decode(data);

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
type TriangleExtra = { pid?: string; p1?: string; pindex?: string };

interface TriangleData {
  /** v1, v2, v3 of each triangle, times 3, as the numbers in the file (NaN if there is none). */
  corners: Float64Array;
  /** The few attributes that only some triangles carry, by the number of the triangle. */
  extras: Map<number, TriangleExtra>;
  /** For each triangle, the place of its `paint_color` in `paintCodes`, or 0 for none. */
  paints: Float64Array;
  /** The different `paint_color` values of the list. A model has few, for many triangles. */
  paintCodes: string[];
}

/** The different `paint_color` values of a list, so each is only made into a string once. */
class PaintTable {
  readonly codes: string[] = [''];
  private readonly places = new Map<number | string, number>();

  private place(key: number | string, code: () => string): number {
    let place = this.places.get(key);
    if (place === undefined) {
      place = this.codes.length;
      this.codes.push(code());
      this.places.set(key, place);
    }
    return place;
  }

  add(code: string): number {
    return this.place(code, () => code);
  }

  /** The same for the bytes `from` up to `to`, which are one character each. Short codes make no string unless they are new. */
  addBytes(data: Uint8Array, source: string, from: number, to: number): number {
    if (to - from > 6) {
      return this.add(source.slice(from, to));
    }
    let key = 1;
    for (let i = from; i < to; i++) {
      key = key * 256 + (data[i] as number);
    }
    return this.place(key, () => source.slice(from, to));
  }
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

/** Numbers that are collected one by one, in a typed array that grows as needed. */
class Doubles {
  private values = new Float64Array(1 << 16);
  private count = 0;

  push(value: number): void {
    if (this.count === this.values.length) {
      const bigger = new Float64Array(this.values.length * 2);
      bigger.set(this.values);
      this.values = bigger;
    }
    this.values[this.count++] = value;
  }

  get length(): number {
    return this.count;
  }

  toArray(): Float64Array {
    return this.values.slice(0, this.count);
  }
}

const POWERS_OF_TEN = [
  1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15,
];

/**
 * The number written in `source` from `from` up to `to`, the same as
 * `Number(source.slice(from, to))` but without making a string. A plain
 * decimal with up to 15 digits is the same whole number divided by a power of
 * ten, which is exact. Anything else, such as an exponent, is left to `Number`.
 */
function readNumber(source: string, from: number, to: number): number {
  let i = from;
  let negative = false;
  const sign = source.charCodeAt(i);
  if (sign === 45) {
    negative = true;
    i++;
  } else if (sign === 43) {
    i++;
  }
  let whole = 0;
  let digits = 0;
  let decimals = 0;
  let afterPoint = false;
  for (; i < to; i++) {
    const c = source.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      if (++digits > 15) {
        return Number(source.slice(from, to));
      }
      whole = whole * 10 + (c - 48);
      if (afterPoint) {
        decimals++;
      }
    } else if (c === 46 && !afterPoint) {
      afterPoint = true;
    } else {
      return Number(source.slice(from, to));
    }
  }
  if (digits === 0) {
    return Number(source.slice(from, to));
  }
  const value = decimals === 0 ? whole : whole / (POWERS_OF_TEN[decimals] as number);
  return negative ? -value : value;
}

const isBlank = (c: number): boolean => c === 32 || c === 10 || c === 13 || c === 9;

/**
 * Reads the `<vertex>` or `<triangle>` elements between `from` and `to` of
 * `source`, one attribute at a time, without regular expressions or an XML
 * tree. A name may have a namespace prefix, and values may be in single or
 * double quotes. `use` is called for each attribute of each element, with
 * the positions of the (local) name and of the value, and `done` after the
 * last attribute of each element. Other elements are skipped.
 */
function walkElements(
  source: string,
  from: number,
  to: number,
  element: 'vertex' | 'triangle',
  use: (nameFrom: number, nameTo: number, valueFrom: number, valueTo: number) => void,
  done: () => void,
): void {
  let i = from;
  for (;;) {
    i = source.indexOf('<', i);
    if (i < 0 || i >= to) {
      return;
    }
    let n = i + 1;
    const first = source.charCodeAt(n);
    if (first === 47 || first === 33 || first === 63) {
      // A closing tag, a comment, or a declaration.
      i = n;
      continue;
    }
    let local = n;
    for (; n < to; n++) {
      const c = source.charCodeAt(n);
      if (isBlank(c) || c === 47 || c === 62) {
        break;
      }
      if (c === 58) {
        local = n + 1;
      }
    }
    const wanted = source.startsWith(element, local) && n - local === element.length;
    i = n;
    // The attributes, up to the end of the tag. Values may hold a `>`.
    for (;;) {
      while (i < to && isBlank(source.charCodeAt(i))) {
        i++;
      }
      const c = source.charCodeAt(i);
      if (i >= to || c === 62) {
        i++;
        break;
      }
      if (c === 47) {
        i++;
        continue;
      }
      let attributeLocal = i;
      let k = i;
      for (; k < to; k++) {
        const d = source.charCodeAt(k);
        if (d === 61 || isBlank(d) || d === 62 || d === 47) {
          break;
        }
        if (d === 58) {
          attributeLocal = k + 1;
        }
      }
      const attributeTo = k;
      while (k < to && isBlank(source.charCodeAt(k))) {
        k++;
      }
      if (source.charCodeAt(k) !== 61) {
        // An attribute without a value. Not valid, so skip it.
        i = Math.max(k, i + 1);
        continue;
      }
      k++;
      while (k < to && isBlank(source.charCodeAt(k))) {
        k++;
      }
      const quote = source.charCodeAt(k);
      if (quote !== 34 && quote !== 39) {
        i = k + 1;
        continue;
      }
      const valueFrom = k + 1;
      const valueTo = source.indexOf(quote === 34 ? '"' : "'", valueFrom);
      if (valueTo < 0 || valueTo > to) {
        return;
      }
      if (wanted) {
        use(attributeLocal, attributeTo, valueFrom, valueTo);
      }
      i = valueTo + 1;
    }
    if (wanted) {
      done();
    }
  }
}

/** x, y, z of every vertex in `source` from `from` to `to`. A missing or broken number is NaN. */
function readVertexList(source: string, from: number, to: number): Float64Array {
  const out = new Doubles();
  let x = NaN;
  let y = NaN;
  let z = NaN;
  walkElements(
    source,
    from,
    to,
    'vertex',
    (nameFrom, nameTo, valueFrom, valueTo) => {
      if (nameTo - nameFrom === 1) {
        const c = source.charCodeAt(nameFrom);
        if (c === 120) {
          x = readNumber(source, valueFrom, valueTo);
        } else if (c === 121) {
          y = readNumber(source, valueFrom, valueTo);
        } else if (c === 122) {
          z = readNumber(source, valueFrom, valueTo);
        }
      }
    },
    () => {
      out.push(x);
      out.push(y);
      out.push(z);
      x = NaN;
      y = NaN;
      z = NaN;
    },
  );
  return out.toArray();
}

/** v1, v2, v3 (times 3) of every triangle in `source` from `from` to `to`, and the extra attributes some have. */
function readTriangleList(source: string, from: number, to: number): TriangleData {
  const out = new Doubles();
  const paints = new Doubles();
  const table = new PaintTable();
  const extras: TriangleData['extras'] = new Map();
  let paint = 0;
  let v1 = NaN;
  let v2 = NaN;
  let v3 = NaN;
  let extra: TriangleExtra | undefined;
  walkElements(
    source,
    from,
    to,
    'triangle',
    (nameFrom, nameTo, valueFrom, valueTo) => {
      const length = nameTo - nameFrom;
      if (length === 2) {
        const letter = source.charCodeAt(nameFrom);
        const digit = source.charCodeAt(nameFrom + 1);
        if (letter === 118 && digit >= 49 && digit <= 51) {
          const value = readNumber(source, valueFrom, valueTo) * 3;
          if (digit === 49) {
            v1 = value;
          } else if (digit === 50) {
            v2 = value;
          } else {
            v3 = value;
          }
        } else if (letter === 112 && digit === 49) {
          extra ??= {};
          extra.p1 = source.slice(valueFrom, valueTo);
        }
      } else if (length === 3 && source.startsWith('pid', nameFrom)) {
        extra ??= {};
        extra.pid = source.slice(valueFrom, valueTo);
      } else if (length === 6 && source.startsWith('pindex', nameFrom)) {
        extra ??= {};
        extra.pindex = source.slice(valueFrom, valueTo);
      } else if (length === 11 && source.startsWith('paint_color', nameFrom)) {
        paint = table.add(source.slice(valueFrom, valueTo));
      }
    },
    () => {
      if (extra !== undefined) {
        extras.set(out.length / 3, extra);
        extra = undefined;
      }
      out.push(v1);
      out.push(v2);
      out.push(v3);
      paints.push(paint);
      paint = 0;
      v1 = NaN;
      v2 = NaN;
      v3 = NaN;
    },
  );
  return { corners: out.toArray(), extras, paints: paints.toArray(), paintCodes: table.codes };
}

const bytesOf = (literal: string): Uint8Array =>
  Uint8Array.from(literal, (character) => character.charCodeAt(0));

const VERTEX_START = bytesOf('<vertex x="');
const VERTEX_Y = bytesOf('" y="');
const VERTEX_Z = bytesOf('" z="');
const VERTEX_END = bytesOf('"/>');
const TRIANGLE_START = bytesOf('<triangle v1="');
const TRIANGLE_V2 = bytesOf('" v2="');
const TRIANGLE_V3 = bytesOf('" v3="');
const TRIANGLE_PAINT = bytesOf('" paint_color="');

/**
 * Reads the usual way a slicer writes vertices and triangles, one element
 * after the other with nothing but blanks between them, straight from the
 * bytes. It is for speed only: whenever something is written in another way,
 * `ok` turns false and the list is read again by `walkElements`, which
 * understands everything.
 */
class PlainReader {
  ok = true;
  i: number;

  constructor(
    private readonly data: Uint8Array,
    /** The same bytes as text, one character for each byte. */
    private readonly source: string,
    from: number,
    private readonly to: number,
  ) {
    this.i = from;
  }

  /** Moves past blanks. False at the end of the list. */
  more(): boolean {
    const { data, to } = this;
    let i = this.i;
    while (i < to && isBlank(data[i] as number)) {
      i++;
    }
    this.i = i;
    return i < to;
  }

  /** Moves past `literal` if it is next, otherwise the reader is not ok. */
  literal(literal: Uint8Array): boolean {
    const { data } = this;
    const i = this.i;
    if (i + literal.length > this.to) {
      this.ok = false;
      return false;
    }
    for (let k = 0; k < literal.length; k++) {
      if (data[i + k] !== literal[k]) {
        this.ok = false;
        return false;
      }
    }
    this.i = i + literal.length;
    return true;
  }

  /** True if `literal` is next. Nothing moves. */
  peeks(literal: Uint8Array): boolean {
    const { data } = this;
    const i = this.i;
    if (i + literal.length > this.to) {
      return false;
    }
    for (let k = 0; k < literal.length; k++) {
      if (data[i + k] !== literal[k]) {
        return false;
      }
    }
    return true;
  }

  /** A number, up to the next quote. Anything that is not a plain number makes the reader not ok. */
  number(): number {
    const { data, to } = this;
    const from = this.i;
    let i = from;
    let negative = false;
    if (data[i] === 45) {
      negative = true;
      i++;
    }
    let whole = 0;
    let digits = 0;
    let decimals = 0;
    let afterPoint = false;
    for (; i < to; i++) {
      const c = data[i] as number;
      if (c >= 48 && c <= 57) {
        digits++;
        whole = whole * 10 + (c - 48);
        if (afterPoint) {
          decimals++;
        }
      } else if (c === 46 && !afterPoint) {
        afterPoint = true;
      } else if (c === 34) {
        break;
      } else {
        // Something like `1.5e-05`. Rare, so it is left to `Number`.
        const quote = this.source.indexOf('"', i);
        if (quote < 0 || quote > to) {
          this.ok = false;
          return NaN;
        }
        this.i = quote;
        return Number(this.source.slice(from, quote));
      }
    }
    this.i = i;
    if (digits === 0 || i >= to) {
      this.ok = false;
      return NaN;
    }
    if (digits > 15) {
      return Number(this.source.slice(from, i));
    }
    const value = decimals === 0 ? whole : whole / (POWERS_OF_TEN[decimals] as number);
    return negative ? -value : value;
  }

  /** The place in `table` of the text up to the next quote. */
  paint(table: PaintTable): number {
    const from = this.i;
    const end = this.source.indexOf('"', from);
    if (end < 0 || end > this.to) {
      this.ok = false;
      return 0;
    }
    this.i = end;
    return table.addBytes(this.data, this.source, from, end);
  }
}

function readPlainVertices(
  data: Uint8Array,
  source: string,
  from: number,
  to: number,
): Float64Array | null {
  const reader = new PlainReader(data, source, from, to);
  const out = new Doubles();
  while (reader.more()) {
    reader.literal(VERTEX_START);
    const x = reader.number();
    reader.literal(VERTEX_Y);
    const y = reader.number();
    reader.literal(VERTEX_Z);
    const z = reader.number();
    reader.literal(VERTEX_END);
    if (!reader.ok) {
      return null;
    }
    out.push(x);
    out.push(y);
    out.push(z);
  }
  return out.toArray();
}

function readPlainTriangles(
  data: Uint8Array,
  source: string,
  from: number,
  to: number,
): TriangleData | null {
  const reader = new PlainReader(data, source, from, to);
  const out = new Doubles();
  const paints = new Doubles();
  const table = new PaintTable();
  while (reader.more()) {
    reader.literal(TRIANGLE_START);
    const v1 = reader.number() * 3;
    reader.literal(TRIANGLE_V2);
    const v2 = reader.number() * 3;
    reader.literal(TRIANGLE_V3);
    const v3 = reader.number() * 3;
    let paint = 0;
    if (reader.peeks(TRIANGLE_PAINT)) {
      reader.literal(TRIANGLE_PAINT);
      paint = reader.paint(table);
    }
    reader.literal(VERTEX_END);
    if (!reader.ok) {
      return null;
    }
    out.push(v1);
    out.push(v2);
    out.push(v3);
    paints.push(paint);
  }
  return {
    corners: out.toArray(),
    extras: new Map(),
    paints: paints.toArray(),
    paintCodes: table.codes,
  };
}

const isNameCharacter = (c: number): boolean =>
  (c >= 48 && c <= 57) ||
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c === 45 ||
  c === 46 ||
  c === 58 ||
  c === 95;

/**
 * Takes every `<vertices>` and `<triangles>` list out of the text of a model
 * file and reads it on its own, leaving a short stand-in element in the rest.
 * Gives the rest, which is small, for the XML parser. `source` is the same
 * bytes as `data`, as text with one character for each byte.
 */
function takeLists(
  data: Uint8Array,
  source: string,
  vertices: Map<string, Float64Array>,
  triangles: Map<string, TriangleData>,
): string {
  const pieces: string[] = [];
  let copied = 0;
  let lists = 0;
  const next = { vertices: 0, triangles: 0 };
  for (;;) {
    // The nearest of the two names. A name only counts as an element: `<` or `<prefix:` before it.
    let found = -1;
    let name: 'vertices' | 'triangles' = 'vertices';
    for (const candidate of ['vertices', 'triangles'] as const) {
      let at = source.indexOf(candidate, Math.max(next[candidate], copied));
      while (at >= 0) {
        let tagFrom = at;
        while (tagFrom > 0 && isNameCharacter(source.charCodeAt(tagFrom - 1))) {
          tagFrom--;
        }
        const after = source.charCodeAt(at + candidate.length);
        if (
          tagFrom > 0 &&
          source.charCodeAt(tagFrom - 1) === 60 &&
          (isBlank(after) || after === 47 || after === 62)
        ) {
          break;
        }
        at = source.indexOf(candidate, at + 1);
      }
      next[candidate] = at < 0 ? source.length : at + 1;
      if (at >= 0 && (found < 0 || at < found)) {
        found = at;
        name = candidate;
      }
    }
    if (found < 0) {
      break;
    }
    let tagFrom = found;
    while (isNameCharacter(source.charCodeAt(tagFrom - 1))) {
      tagFrom--;
    }
    const prefix = source.slice(tagFrom, found);
    const tagTo = source.indexOf('>', found);
    if (tagTo < 0) {
      break;
    }
    let bodyFrom = tagTo + 1;
    let bodyTo = bodyFrom;
    let end = tagTo + 1;
    if (source.charCodeAt(tagTo - 1) !== 47) {
      const close = source.indexOf(`</${prefix}${name}`, bodyFrom);
      const closeTo = close < 0 ? -1 : source.indexOf('>', close);
      if (closeTo < 0) {
        // Never closed. Leave it for the XML parser to say so.
        continue;
      }
      bodyTo = close;
      end = closeTo + 1;
    } else {
      bodyFrom = bodyTo;
    }
    const id = String(lists++);
    if (name === 'vertices') {
      vertices.set(
        id,
        readPlainVertices(data, source, bodyFrom, bodyTo) ??
          readVertexList(source, bodyFrom, bodyTo),
      );
    } else {
      triangles.set(
        id,
        readPlainTriangles(data, source, bodyFrom, bodyTo) ??
          readTriangleList(source, bodyFrom, bodyTo),
      );
    }
    // What is between the lists is real text, so it is decoded as such.
    pieces.push(
      text(data.subarray(copied, tagFrom - 1)),
      `<${prefix}${name} ${LIST_ATTRIBUTE}="${id}"/>`,
    );
    copied = end;
    next.vertices = end;
    next.triangles = end;
  }
  pieces.push(text(data.subarray(copied)));
  return pieces.join('');
}

function readModelFile(data: Uint8Array): ModelFile {
  // The lists of vertices and triangles are taken out of the text first and
  // read on their own, so the XML parser only sees the small rest.
  const vertices = new Map<string, Float64Array>();
  const triangles = new Map<string, TriangleData>();
  const rest = takeLists(data, latin1(data), vertices, triangles);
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
      const paints = triangleData?.paints;
      const paintCodes = triangleData?.paintCodes ?? [];
      const extras = triangleData?.extras;
      // The color of a triangle with nothing of its own, worked out once.
      const plainColor =
        (objectGroup === undefined ? null : file.colors.get(objectGroup)?.[objectIndex]) ??
        slicerColor ??
        DEFAULT_COLOR;
      // What a paint code makes of a triangle: -1 broken, -2 split into pieces, otherwise one filament for all of it.
      const wholeStates = new Map<number, number>();
      const wholeState = (place: number): number => {
        let state = wholeStates.get(place);
        if (state === undefined) {
          const pieces = decodePaint(paintCodes[place] as string, [0, 0, 0], [1, 0, 0], [0, 1, 0]);
          state =
            pieces === null
              ? -1
              : pieces.length === 1
                ? (pieces[0] as { state: number }).state
                : -2;
          wholeStates.set(place, state);
        }
        return state;
      };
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
        const extra = extras === undefined || extras.size === 0 ? undefined : extras.get(t);
        let color = plainColor;
        if (extra !== undefined) {
          const group = extra.pid ?? objectGroup;
          const index = Number(extra.p1 ?? extra.pindex ?? objectIndex);
          // The colors of the 3MF itself come first, then those of the slicer.
          color =
            (group === undefined ? null : file.colors.get(group)?.[index]) ??
            slicerColor ??
            DEFAULT_COLOR;
        }
        // Parts of a triangle can be painted with other filaments.
        const place = paints === undefined ? 0 : (paints[t] as number);
        if (place === 0 || slicer.filaments.length === 0) {
          out.add(coordinates, c0, c1, c2, color);
          continue;
        }
        const whole = wholeState(place);
        if (whole === -1) {
          out.add(coordinates, c0, c1, c2, color);
        } else if (whole >= 0) {
          const painted = whole === 0 ? null : slicer.filaments[whole - 1];
          out.add(coordinates, c0, c1, c2, painted ?? color);
        } else {
          const pieces = decodePaint(
            paintCodes[place] as string,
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
