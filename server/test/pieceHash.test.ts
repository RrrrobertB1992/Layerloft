import { isThumbnailKey, thumbnailFolder } from '@layerloft/shared';
import { describe, expect, it } from 'vitest';
import {
  legacyPieceThumbnailHash,
  pieceFolderName,
  pieceThumbnailKey,
} from '../src/thumbnails/pieceHash.js';

describe('pieceThumbnailKey', () => {
  const zip = 'a'.repeat(64);

  it('is a thumbnail name, inside the folder of the zip', () => {
    const key = pieceThumbnailKey(zip, 'parts/lid.stl');

    expect(isThumbnailKey(key)).toBe(true);
    expect(thumbnailFolder(key)).toBe(`aa/${zip}/parts/${pieceFolderName('parts/lid.stl')}`);
  });

  it('differs by piece and by zip, and stays the same for the same piece', () => {
    const lid = pieceThumbnailKey(zip, 'lid.stl');
    expect(pieceThumbnailKey(zip, 'lid.stl')).toBe(lid);
    expect(pieceThumbnailKey(zip, 'base.stl')).not.toBe(lid);
    expect(pieceThumbnailKey('b'.repeat(64), 'lid.stl')).not.toBe(lid);
  });
});

describe('legacyPieceThumbnailHash', () => {
  it('is the name the flat folder used, and does not mix up where the zip hash ends', () => {
    expect(isThumbnailKey(legacyPieceThumbnailHash('a'.repeat(64), 'lid.stl'))).toBe(true);
    expect(legacyPieceThumbnailHash('ab', 'c')).not.toBe(legacyPieceThumbnailHash('a', 'bc'));
  });
});
