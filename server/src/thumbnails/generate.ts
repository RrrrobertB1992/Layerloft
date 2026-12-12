import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isThumbnailKey, thumbnailFolder, type ModelPartInfo } from '@layerloft/shared';
import { findZipPicture, openZipModelEntry, openZipPictureEntry } from '../library/zip.js';
import { readGcodePicture } from '../library/gcode.js';
import { isUsablePicture, readEmbeddedPicture } from './embedded.js';
import { MeshError, parseObj, parseStl, type Mesh } from './mesh.js';
import { encodePng } from './png.js';
import {
  headOf,
  loadMaterials,
  siblingReader,
  zipReader,
  type MaterialReader,
} from './materials.js';
import { pieceThumbnailKey } from './pieceHash.js';
import { renderMeshes } from './render.js';
import { parse3mf } from './threeMf.js';

/**
 * Changes when a thumbnail would look different, or files that failed before
 * could work now. Thumbnails that failed with an older version are tried again.
 */
export const RENDERER_VERSION = 1;

/**
 * Changes when the way a thumbnail is chosen changes, so thumbnails made
 * before are looked at again. Version 2: a zip uses a picture it holds. It is
 * saved next to each thumbnail, in `thumbnail.version`.
 */
export const THUMBNAIL_VERSION = 2;

/** The biggest picture inside a zip that is used as its thumbnail. */
export const MAX_ZIP_PICTURE_BYTES = 4 * 1024 * 1024;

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

/** The folder of a thumbnail inside `root`, or null if `key` is not a thumbnail name. */
function folderOf(root: string, key: string): string | null {
  const folder = thumbnailFolder(key);
  return folder === null ? null : path.join(root, ...folder.split('/'));
}

/**
 * Where a thumbnail is, in the folder of its file (see `thumbnailFolder`):
 * `<root>/<aa>/<hash>/thumbnail.png`. Null if `key` is not a thumbnail name.
 */
export function thumbnailPath(root: string, key: string): string | null {
  const folder = folderOf(root, key);
  return folder === null ? null : path.join(folder, 'thumbnail.png');
}

/** The note of the version a thumbnail was made with (see `THUMBNAIL_VERSION`). */
function versionPath(root: string, key: string): string | null {
  const folder = folderOf(root, key);
  return folder === null ? null : path.join(folder, 'thumbnail.version');
}

async function madeWith(root: string, key: string): Promise<number> {
  try {
    const file = versionPath(root, key);
    return file === null ? 0 : Number((await readFile(file, 'utf8')).trim()) || 0;
  } catch {
    return 0;
  }
}

async function noteVersion(root: string, key: string): Promise<void> {
  const file = versionPath(root, key);
  if (file !== null) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${THUMBNAIL_VERSION}\n`);
  }
}

/** The note that a file could not be drawn, next to where its thumbnail would be. */
export function failedPath(root: string, key: string): string | null {
  const folder = folderOf(root, key);
  return folder === null ? null : path.join(folder, 'thumbnail.failed');
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

async function failedBefore(root: string, key: string): Promise<boolean> {
  try {
    const file = failedPath(root, key);
    return file !== null && Number((await readFile(file, 'utf8')).trim()) >= RENDERER_VERSION;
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

const isZip = (target: ThumbnailTarget) => path.extname(target.path).toLowerCase() === '.zip';

/**
 * The picture a zip holds (PNG, JPEG, or WebP, see `findZipPicture` for which
 * one), or null if it holds none that can be used. Only that one picture is
 * unpacked, in memory.
 */
async function zipPicture(target: ThumbnailTarget): Promise<Buffer | null> {
  try {
    const found = await findZipPicture(target.path, MAX_ZIP_PICTURE_BYTES);
    if (found === null) {
      return null;
    }
    const entry = await openZipPictureEntry(target.path, found.name, MAX_ZIP_PICTURE_BYTES);
    const data = await collect(entry.stream);
    return data.length <= MAX_ZIP_PICTURE_BYTES && isUsablePicture(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * The picture for a whole target: its own for a 3MF or a G-code file, and for a zip, a picture
 * the zip holds, else the one of its only piece if it holds a single 3MF.
 * Null if there is none to use.
 */
async function targetPicture(target: ThumbnailTarget, maxBytes: number): Promise<Buffer | null> {
  const extension = path.extname(target.path).toLowerCase();
  if (extension === '.3mf') {
    return embeddedPicture(target.path);
  }
  if (extension === '.gcode') {
    // G-code has no model to draw: only a picture the slicer stored in it.
    try {
      return await readGcodePicture(target.path);
    } catch {
      return null;
    }
  }
  if (extension === '.zip') {
    const own = await zipPicture(target);
    if (own !== null) {
      return own;
    }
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

async function savePng(root: string, key: string, png: Uint8Array): Promise<void> {
  const file = thumbnailPath(root, key);
  if (file === null) {
    return;
  }
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), 'thumbnail.tmp');
  await writeFile(temporary, png);
  await rename(temporary, file);
  await noteVersion(root, key);
}

/**
 * Makes a thumbnail for each target that has none yet, and saves it as
 * `thumbnail.png` in the folder of the file inside `dir` (see `thumbnailPath`). A 3MF that carries a preview picture, as slicers save
 * them, uses that picture (the model is not read, so the size limit does not
 * apply). A zip that holds a picture of its own (PNG, JPEG, or WebP) uses it,
 * stored as it is, and one made before that rule gets its picture now (see
 * `THUMBNAIL_VERSION`). A zip that holds just one 3MF uses that 3MF's picture.
 * A G-code file uses the picture its slicer stored at the top of it, if any,
 * and is never drawn. Every other
 * model is drawn. Each piece of a zip also gets a thumbnail of its own, kept in
 * the folder of the zip (`pieceThumbnailKey`), made the same way. It only reads the model files. A model
 * that can't be drawn is remembered as failed, so it is not tried again on
 * every scan, until the renderer changes. A model over the size limit is not
 * remembered, so a bigger limit picks it up.
 */
/**
 * The size that must fit under the limit for a model to be drawn: the file, or
 * for a zip its first piece (a zip whose pieces don't all fit shows its first).
 * Null for a file that is never drawn, like G-code.
 */
function drawnSize(target: ThumbnailTarget & { size: number }): number | null {
  if (path.extname(target.path).toLowerCase() === '.zip') {
    return drawablePieces(target)[0]?.size ?? null;
  }
  return formatOf(target.path) === null ? null : target.size;
}

/**
 * How many of `targets` have no thumbnail because they were over a limit of
 * `fromBytes`, and fit under `toBytes`: the models a higher limit draws now.
 */
export async function countSkippedForSize(
  dir: string,
  targets: (ThumbnailTarget & { size: number })[],
  fromBytes: number,
  toBytes: number,
): Promise<number> {
  let count = 0;
  for (const target of targets) {
    const size = drawnSize(target);
    const existing = thumbnailPath(dir, target.hash);
    if (
      size !== null &&
      size > fromBytes &&
      size <= toBytes &&
      existing !== null &&
      !(await exists(existing)) &&
      !(await failedBefore(dir, target.hash))
    ) {
      count++;
    }
  }
  return count;
}

export async function generateThumbnails(
  dir: string,
  targets: ThumbnailTarget[],
  options: ThumbnailOptions = {},
): Promise<ThumbnailSummary> {
  const maxBytes = options.maxBytes ?? DEFAULT_THUMBNAIL_MAX_BYTES;
  const summary: ThumbnailSummary = { created: 0, failed: 0, skipped: 0 };

  const done = new Set<string>();
  /** Makes one thumbnail unless it is there or failed before. `make` gives null to skip it. */
  const draw = async (
    hash: string,
    label: string,
    make: () => Promise<Uint8Array | null>,
  ): Promise<void> => {
    const existing = thumbnailPath(dir, hash);
    if (
      !isThumbnailKey(hash) ||
      existing === null ||
      done.has(hash) ||
      (await exists(existing)) ||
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
      const failed = failedPath(dir, hash);
      if (
        failed !== null &&
        (error instanceof MeshError || (error as { code?: string }).code === undefined)
      ) {
        await mkdir(path.dirname(failed), { recursive: true });
        await writeFile(failed, `${RENDERER_VERSION}\n`);
      }
    }
  };

  for (const target of targets) {
    // A zip whose thumbnail was made before zips used their own pictures gets
    // its picture now, if it holds one. Otherwise its thumbnail stays.
    const existing = thumbnailPath(dir, target.hash);
    let lookedAgain = false;
    if (
      isZip(target) &&
      existing !== null &&
      isThumbnailKey(target.hash) &&
      !done.has(target.hash) &&
      (await exists(existing)) &&
      (await madeWith(dir, target.hash)) < THUMBNAIL_VERSION
    ) {
      done.add(target.hash);
      lookedAgain = true;
      const picture = await zipPicture(target);
      if (picture !== null) {
        await savePng(dir, target.hash, picture);
        summary.created++;
      } else {
        await noteVersion(dir, target.hash);
        summary.skipped++;
      }
    }
    if (!lookedAgain) {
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
    }
    if (isZip(target)) {
      for (const piece of drawablePieces(target).slice(0, MAX_PLATE_PIECES)) {
        await draw(
          pieceThumbnailKey(target.hash, piece.name),
          `${target.path} (${piece.name})`,
          () => piecePng(target, piece, maxBytes),
        );
      }
    }
  }
  return summary;
}
