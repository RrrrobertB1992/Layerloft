import { afterEach, describe, expect, it } from 'vitest';
import {
  gridLabel,
  GRID_COLUMNS,
  isSizeId,
  loadPictureSize,
  loadPieceSize,
  PICTURE_REM,
  PIECE_REM,
  loadGridSize,
  savePictureSize,
  savePieceSize,
  SIZE_LABELS,
  saveGridSize,
  SIZE_IDS,
} from './thumbnailSizes';

afterEach(() => window.localStorage.clear());

describe('thumbnail sizes', () => {
  it('names the steps by what they set', () => {
    expect(SIZE_IDS.map(gridLabel)).toEqual([
      '10 per row',
      '7 per row',
      '5 per row',
      '3 per row',
      '2 per row',
    ]);
    expect(SIZE_IDS.map((id) => SIZE_LABELS[id])).toEqual([
      'Tiny',
      'Small',
      'Medium',
      'Large',
      'Huge',
    ]);
  });

  it('has five named steps that only get bigger', () => {
    expect(SIZE_IDS).toEqual(['tiny', 'small', 'medium', 'large', 'huge']);
    // The bigger the step, the fewer cards in a row.
    const grid = SIZE_IDS.map((id) => GRID_COLUMNS[id]).reverse();
    const picture = SIZE_IDS.map((id) => PICTURE_REM[id]);
    const piece = SIZE_IDS.map((id) => PIECE_REM[id]);
    for (const steps of [grid, picture, piece]) {
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
      expect(new Set(steps).size).toBe(5);
    }
  });

  it('has 5 cards per row and the old picture size as the defaults', () => {
    expect(loadGridSize()).toBe('medium');
    expect(GRID_COLUMNS.medium).toBe(5);
    expect(loadPictureSize()).toBe('tiny');
    expect(loadPieceSize()).toBe('tiny');
    expect(PICTURE_REM.tiny).toBe(5.5);
    expect(PIECE_REM.tiny).toBe(2.5);
  });

  it('remembers each choice on its own', () => {
    saveGridSize('huge');
    savePictureSize('medium');
    savePieceSize('large');

    expect(loadGridSize()).toBe('huge');
    expect(loadPictureSize()).toBe('medium');
    expect(loadPieceSize()).toBe('large');
  });

  it.each(['', 'giant', 'Tiny', '3', 'null'])('ignores the stored value %j', (value) => {
    window.localStorage.setItem('layerloft.gridThumbnailSize', value);
    window.localStorage.setItem('layerloft.pictureThumbnailSize', value);
    window.localStorage.setItem('layerloft.pieceThumbnailSize', value);

    expect(loadGridSize()).toBe('medium');
    expect(loadPictureSize()).toBe('tiny');
    expect(loadPieceSize()).toBe('tiny');
  });

  it('recognizes only the five names', () => {
    expect(SIZE_IDS.every(isSizeId)).toBe(true);
    expect(isSizeId('giant')).toBe(false);
    expect(isSizeId(2)).toBe(false);
    expect(isSizeId(undefined)).toBe(false);
  });
});
