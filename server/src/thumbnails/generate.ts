import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ModelPartInfo } from '@layerloft/shared';
import { openZipModelEntry } from '../library/zip.js';
import { readEmbeddedPicture } from './embedded.js';
import { MeshError, parseObj, parseStl, type Mesh } from './mesh.js';
import { encodePng } from './png.js';
import { renderMeshes } from './render.js';
import { parse3mf } from './threeMf.js';

/**
 * Changes when a thumbnail would look different, or files that failed before
 * could work now. Thumbnails that failed with an older version are tried again.
 */
export const RENDERER_VERSION = 1;

/** The biggest model that gets a thumbnail. */
export const DEFAULT_THUMBNAIL_MAX_BYTES = 50 * 1024 * 1024;

/** A zip with more pieces than this shows its first piece only. */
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

function parseMesh(format: Format, data: Buffer): Promise<Mesh> {
  if (format === '3mf') {
    return parse3mf(data);
  }
  return Promise.resolve(format === 'stl' ? parseStl(data) : parseObj(data));
}

async function collect(stream: AsyncIterable<unknown>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** The meshes to draw for a target, or null if it is not drawn (too big, or nothing to show). */
async function loadMeshes(target: ThumbnailTarget, maxBytes: number): Promise<Mesh[] | null> {
  if (path.extname(target.path).toLowerCase() !== '.zip') {
    const format = formatOf(target.path);
    if (format === null || (await stat(target.path)).size > maxBytes) {
      return null;
    }
    return [await parseMesh(format, await readFile(target.path))];
  }

  const pieces = target.parts.filter((part) => formatOf(part.name) !== null);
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
    const entry = await openZipModelEntry(target.path, piece.name, maxBytes);
    meshes.push(await parseMesh(formatOf(piece.name) as Format, await collect(entry.stream)));
  }
  return meshes;
}

/** The picture a 3MF carries, if it has a usable one. A file that can't be read is the renderer's to report. */
async function embeddedPicture(target: ThumbnailTarget): Promise<Buffer | null> {
  if (path.extname(target.path).toLowerCase() !== '.3mf') {
    return null;
  }
  try {
    return await readEmbeddedPicture(target.path);
  } catch {
    return null;
  }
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
 * apply). Every other model is drawn. It only reads the model files. A model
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
  for (const target of targets) {
    if (
      !isThumbnailHash(target.hash) ||
      done.has(target.hash) ||
      (await exists(thumbnailPath(dir, target.hash))) ||
      (await failedBefore(dir, target.hash))
    ) {
      summary.skipped++;
      continue;
    }
    done.add(target.hash);

    try {
      const picture = await embeddedPicture(target);
      if (picture !== null) {
        await savePng(dir, target.hash, picture);
        summary.created++;
        continue;
      }
      const meshes = await loadMeshes(target, maxBytes);
      if (meshes === null) {
        summary.skipped++;
        continue;
      }
      const image = await renderMeshes(meshes);
      await savePng(dir, target.hash, encodePng(image.width, image.height, image.rgba));
      summary.created++;
    } catch (error) {
      summary.failed++;
      options.onError?.(
        `No thumbnail for ${target.path}: ${error instanceof Error ? error.message : String(error)}`,
      );
      // A file that can't be read right now is tried again next time. One that
      // is not a model is not.
      if (error instanceof MeshError || (error as { code?: string }).code === undefined) {
        await writeFile(failedPath(dir, target.hash), `${RENDERER_VERSION}\n`);
      }
    }
  }
  return summary;
}
