import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ModelPartInfo } from '@layerloft/shared';
import { openZipModelEntry } from '../library/zip.js';
import { readEmbeddedPicture } from './embedded.js';
import { MeshError, parseObj, parseStl, type Mesh } from './mesh.js';
import { encodePng } from './png.js';
import {
  headOf,
  loadMaterials,
  siblingReader,
  zipReader,
  type MaterialReader,
} from './materials.js';
import { pieceThumbnailHash } from './pieceHash.js';
import { renderMeshes } from './render.js';
import { parse3mf } from './threeMf.js';

/**
 * Changes when a thumbnail would look different, or files that failed before
 * could work now. Thumbnails that failed with an older version are tried again.
 */
export const RENDERER_VERSION = 1;

/** The biggest model that gets a thumbnail. */
export const DEFAULT_THUMBNAIL_MAX_BYTES = 50 * 1024 * 1024;

/**
 * A zip with more pieces than this shows its first piece only, and only this
 * many of its pieces get a thumbnail of their own.
 */
const MAX_PLATE_PIECES = 50;

/** What a thumbnail is made from. */
export interface ThumbnailTarget {
  /** SHA-256 of the file, which is also the name of its thumbnail. */
  hash: string;
  path: string;
  name: string;
  /** The model files inside, if it is a zip. */
  parts: ModelPartInfo[];
}

export interface ThumbnailSummary {
  created: number;
  failed: number;
  /** Models that already have a thumbnail, or failed before, or are over the limit. */
  skipped: number;
}

export interface ThumbnailOptions {
  maxBytes?: number;
  /** Told about each file that could not be drawn. */
  onError?: (message: string) => void;
}

const HASH = /^[0-9a-f]{64}$/;

/** True for something that can be the name of a thumbnail. */
export const isThumbnailHash = (text: string): boolean => HASH.test(text);

export const thumbnailPath = (dir: string, hash: string): string => path.join(dir, `${hash}.png`);
const failedPath = (dir: string, hash: string): string => path.join(dir, `${hash}.failed`);

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

async function failedBefore(dir: string, hash: string): Promise<boolean> {
  try {
    return Number((await readFile(failedPath(dir, hash), 'utf8')).trim()) >= RENDERER_VERSION;
  } catch {
    return false;
  }
}

type Format = 'stl' | 'obj' | '3mf';

function formatOf(name: string): Format | null {
  const extension = path.extname(name).toLowerCase().slice(1);
  return extension === 'stl' || extension === 'obj' || extension === '3mf' ? extension : null;
}

/** Where an OBJ finds its material library: next to it, or in the same zip. */
type MaterialSource = MaterialReader | null;

async function parseMesh(
  format: Format,
  data: Buffer,
  materials: MaterialSource = null,
): Promise<Mesh> {
  if (format === '3mf') {
    return parse3mf(data);
  }
  if (format === 'stl') {
    return parseStl(data);
  }
  return parseObj(data, materials === null ? '' : await loadMaterials(headOf(data), materials));
}

async function collect(stream: AsyncIterable<unknown>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** The pieces of a zip that get a thumbnail: the ones that can be drawn, up to the same number as a plate. */
function drawablePieces(target: ThumbnailTarget): ModelPartInfo[] {
  return target.parts.filter((part) => formatOf(part.name) !== null);
}

async function readPiece(target: ThumbnailTarget, piece: ModelPartInfo, maxBytes: number) {
  const entry = await openZipModelEntry(target.path, piece.name, maxBytes);
  return collect(entry.stream);
}

/** The picture a 3MF carries, if it has a usable one. A file that can't be read is the renderer's to report. */
async function embeddedPicture(source: string | Buffer): Promise<Buffer | null> {
  try {
    return await readEmbeddedPicture(source);
  } catch {
    return null;
  }
}

/** The meshes to draw for a target, or null if it is not drawn (too big, or nothing to show). */
async function loadMeshes(target: ThumbnailTarget, maxBytes: number): Promise<Mesh[] | null> {
  if (path.extname(target.path).toLowerCase() !== '.zip') {
    const format = formatOf(target.path);
    if (format === null || (await stat(target.path)).size > maxBytes) {
      return null;
    }
    return [await parseMesh(format, await readFile(target.path), siblingReader(target.path))];
  }

  const pieces = drawablePieces(target);
  // All the pieces on a plate if they fit, else the first piece that does.
  let chosen = pieces.slice(0, MAX_PLATE_PIECES);
  if (
    pieces.length > MAX_PLATE_PIECES ||
    chosen.reduce((total, piece) => total + piece.size, 0) > maxBytes
  ) {
    chosen = pieces.slice(0, 1);
  }
  chosen = chosen.filter((piece) => piece.size <= maxBytes);
  if (chosen.length === 0) {
    return null;
  }
  const meshes: Mesh[] = [];
  for (const piece of chosen) {
    const data = await readPiece(target, piece, maxBytes);
    meshes.push(
      await parseMesh(formatOf(piece.name) as Format, data, zipReader(target.path, piece.name)),
    );
  }
  return meshes;
}

/**
 * The picture for a whole target: its own for a 3MF, or the one of its only
 * piece for a zip that holds a single 3MF. Null if there is none to use.
 */
async function targetPicture(target: ThumbnailTarget, maxBytes: number): Promise<Buffer | null> {
  const extension = path.extname(target.path).toLowerCase();
  if (extension === '.3mf') {
    return embeddedPicture(target.path);
  }
  if (extension === '.zip') {
    const pieces = drawablePieces(target);
    const [only] = pieces;
    if (pieces.length === 1 && only !== undefined && formatOf(only.name) === '3mf') {
      if (only.size > maxBytes) {
        return null;
      }
      try {
        return await embeddedPicture(await readPiece(target, only, maxBytes));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The thumbnail of one piece of a zip: the picture its 3MF carries, else a drawing of it. */
async function piecePng(
  target: ThumbnailTarget,
  piece: ModelPartInfo,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const format = formatOf(piece.name) as Format;
  if (piece.size > maxBytes) {
    return null;
  }
  const data = await readPiece(target, piece, maxBytes);
  if (format === '3mf') {
    const picture = await embeddedPicture(data);
    if (picture !== null) {
      return picture;
    }
  }
  const image = await renderMeshes([
    await parseMesh(format, data, zipReader(target.path, piece.name)),
  ]);
  return encodePng(image.width, image.height, image.rgba);
}

async function savePng(dir: string, hash: string, png: Uint8Array): Promise<void> {
  const temporary = path.join(dir, `${hash}.tmp`);
  await writeFile(temporary, png);
  await rename(temporary, thumbnailPath(dir, hash));
}

/**
 * Makes a thumbnail for each target that has none yet, and saves it as
 * `<hash>.png` in `dir`. A 3MF that carries a preview picture, as slicers save
 * them, uses that picture (the model is not read, so the size limit does not
 * apply). A zip that holds just one 3MF uses that 3MF's picture. Every other
 * model is drawn. Each piece of a zip also gets a thumbnail of its own, named
 * by `pieceThumbnailHash`, made the same way. It only reads the model files. A model
 * that can't be drawn is remembered as failed, so it is not tried again on
 * every scan, until the renderer changes. A model over the size limit is not
 * remembered, so a bigger limit picks it up.
 */
export async function generateThumbnails(
  dir: string,
  targets: ThumbnailTarget[],
  options: ThumbnailOptions = {},
): Promise<ThumbnailSummary> {
  const maxBytes = options.maxBytes ?? DEFAULT_THUMBNAIL_MAX_BYTES;
  const summary: ThumbnailSummary = { created: 0, failed: 0, skipped: 0 };
  await mkdir(dir, { recursive: true });

  const done = new Set<string>();
  /** Makes one thumbnail unless it is there or failed before. `make` gives null to skip it. */
  const draw = async (
    hash: string,
    label: string,
    make: () => Promise<Uint8Array | null>,
  ): Promise<void> => {
    if (
      !isThumbnailHash(hash) ||
      done.has(hash) ||
      (await exists(thumbnailPath(dir, hash))) ||
      (await failedBefore(dir, hash))
    ) {
      summary.skipped++;
      return;
    }
    done.add(hash);
    try {
      const png = await make();
      if (png === null) {
        summary.skipped++;
        return;
      }
      await savePng(dir, hash, png);
      summary.created++;
    } catch (error) {
      summary.failed++;
      options.onError?.(
        `No thumbnail for ${label}: ${error instanceof Error ? error.message : String(error)}`,
      );
      // A file that can't be read right now is tried again next time. One that
      // is not a model is not.
      if (error instanceof MeshError || (error as { code?: string }).code === undefined) {
        await writeFile(failedPath(dir, hash), `${RENDERER_VERSION}\n`);
      }
    }
  };

  for (const target of targets) {
    await draw(target.hash, target.path, async () => {
      const picture = await targetPicture(target, maxBytes);
      if (picture !== null) {
        return picture;
      }
      const meshes = await loadMeshes(target, maxBytes);
      if (meshes === null) {
        return null;
      }
      const image = await renderMeshes(meshes);
      return encodePng(image.width, image.height, image.rgba);
    });
    if (path.extname(target.path).toLowerCase() === '.zip') {
      for (const piece of drawablePieces(target).slice(0, MAX_PLATE_PIECES)) {
        await draw(
          pieceThumbnailHash(target.hash, piece.name),
          `${target.path} (${piece.name})`,
          () => piecePng(target, piece, maxBytes),
        );
      }
    }
  }
  return summary;
}
