import { failedPath, thumbnailPath } from '../../src/thumbnails/generate.js';

/** Where the thumbnail with this name is, for a name the test knows is good. */
export function pngPath(root: string, key: string): string {
  const file = thumbnailPath(root, key);
  if (file === null) {
    throw new Error(`Not a thumbnail name: ${key}`);
  }
  return file;
}

/** Where the note that a file could not be drawn is, for a name the test knows is good. */
export function failedFile(root: string, key: string): string {
  const file = failedPath(root, key);
  if (file === null) {
    throw new Error(`Not a thumbnail name: ${key}`);
  }
  return file;
}
