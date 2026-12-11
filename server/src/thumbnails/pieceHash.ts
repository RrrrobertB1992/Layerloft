import { createHash } from 'node:crypto';

/**
 * The name of the folder of one piece of a zip, inside the folder of the zip
 * (`parts/<name>`): a hash of the piece's name, so any name is safe to use.
 */
export function pieceFolderName(pieceName: string): string {
  return createHash('sha256').update(pieceName).digest('hex');
}

/**
 * The name of the thumbnail of one piece of a zip: `<hash of the zip>/<hash of
 * the name of the piece>`, which `thumbnailFolder` turns into a folder.
 */
export function pieceThumbnailKey(fileHash: string, pieceName: string): string {
  return `${fileHash}/${pieceFolderName(pieceName)}`;
}

/**
 * How a piece's thumbnail was named when all thumbnails were in one flat
 * folder: a hash of the zip's hash and the piece's name. Only used to find
 * and move the old thumbnails.
 */
export function legacyPieceThumbnailHash(fileHash: string, pieceName: string): string {
  return createHash('sha256').update(fileHash).update('\0').update(pieceName).digest('hex');
}
