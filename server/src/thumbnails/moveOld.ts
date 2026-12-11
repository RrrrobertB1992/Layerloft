import { mkdir, readdir, rename, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { isThumbnailKey } from '@layerloft/shared';
import { failedPath, thumbnailPath } from './generate.js';
import { legacyPieceThumbnailHash, pieceThumbnailKey } from './pieceHash.js';

/** A file of the library, with the model files inside it if it is a zip. */
export interface KnownFile {
  hash: string;
  parts: { name: string }[];
}

/**
 * Moves the thumbnails of the old flat layout (`<oldDir>/<hash>.png`, and the
 * `<hash>.failed` notes) into the per-file folders (see `thumbnailPath`).
 * Only the files that `known` names are moved, because only they can be named
 * in the new layout. Anything else in the old folder stays, and the folder is
 * removed once it is empty. Returns how many thumbnails were moved.
 */
export async function moveOldThumbnails(
  oldDir: string,
  root: string,
  known: Iterable<KnownFile>,
): Promise<number> {
  let names: string[];
  try {
    names = await readdir(oldDir);
  } catch {
    return 0;
  }
  const keyOf = new Map<string, string>();
  for (const file of known) {
    keyOf.set(file.hash, file.hash);
    for (const part of file.parts) {
      keyOf.set(
        legacyPieceThumbnailHash(file.hash, part.name),
        pieceThumbnailKey(file.hash, part.name),
      );
    }
  }

  let moved = 0;
  for (const name of names) {
    const extension = path.extname(name);
    const key = keyOf.get(path.basename(name, extension));
    const target =
      key === undefined || !isThumbnailKey(key)
        ? null
        : extension === '.png'
          ? thumbnailPath(root, key)
          : extension === '.failed'
            ? failedPath(root, key)
            : null;
    if (target === null) {
      continue;
    }
    try {
      await mkdir(path.dirname(target), { recursive: true });
      await rename(path.join(oldDir, name), target);
      moved += extension === '.png' ? 1 : 0;
    } catch {
      // One that can't be moved stays where it is, and is drawn again in its new place.
    }
  }
  await rmdir(oldDir).catch(() => undefined);
  return moved;
}
