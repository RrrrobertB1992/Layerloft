import { describe, expect, it } from 'vitest';
import { isThumbnailHash } from '../src/thumbnails/generate.js';
import { pieceThumbnailHash } from '../src/thumbnails/pieceHash.js';

describe('pieceThumbnailHash', () => {
  const zip = 'a'.repeat(64);

  it('is a thumbnail name', () => {
    expect(isThumbnailHash(pieceThumbnailHash(zip, 'parts/lid.stl'))).toBe(true);
  });

  it('differs by piece and by zip, and stays the same for the same piece', () => {
    const lid = pieceThumbnailHash(zip, 'lid.stl');
    expect(pieceThumbnailHash(zip, 'lid.stl')).toBe(lid);
    expect(pieceThumbnailHash(zip, 'base.stl')).not.toBe(lid);
    expect(pieceThumbnailHash('b'.repeat(64), 'lid.stl')).not.toBe(lid);
  });

  it('does not mix up where the zip hash ends and the name starts', () => {
    expect(pieceThumbnailHash('ab', 'c')).not.toBe(pieceThumbnailHash('a', 'bc'));
  });
});
