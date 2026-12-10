import { createHash } from 'node:crypto';

/**
 * The name of the thumbnail of one piece of a zip: a hash of the zip's own
 * hash and the piece's name. It looks like any other thumbnail name, so pieces
 * are kept and served like the models are.
 */
export function pieceThumbnailHash(fileHash: string, pieceName: string): string {
  return createHash('sha256').update(fileHash).update('\0').update(pieceName).digest('hex');
}
