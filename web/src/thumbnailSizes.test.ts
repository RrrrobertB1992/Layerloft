import { afterEach, describe, expect, it } from 'vitest';
import {
  DETAIL_REM,
  detailLabel,
  gridLabel,
  GRID_COLUMNS,
  isSizeId,
  loadDetailSize,
  loadGridSize,
  saveDetailSize,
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
    expect(SIZE_IDS.map(detailLabel)).toEqual(['88 px', '128 px', '192 px', '256 px', '384 px']);
  });

  it('has five named steps that only get bigger', () => {
    expect(SIZE_IDS).toEqual(['tiny', 'small', 'medium', 'large', 'huge']);
    // The bigger the step, the fewer cards in a row.
    const grid = SIZE_IDS.map((id) => GRID_COLUMNS[id]).reverse();
    const picture = SIZE_IDS.map((id) => DETAIL_REM[id].picture);
    const piece = SIZE_IDS.map((id) => DETAIL_REM[id].piece);
    for (const steps of [grid, picture, piece]) {
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
      expect(new Set(steps).size).toBe(5);
    }
  });

  it('has 5 cards per row and the old picture size as the defaults', () => {
    expect(loadGridSize()).toBe('medium');
    expect(GRID_COLUMNS.medium).toBe(5);
    expect(loadDetailSize()).toBe('tiny');
    expect(DETAIL_REM.tiny).toEqual({ picture: 5.5, piece: 2.5 });
  });

  it('remembers each choice on its own', () => {
    saveGridSize('huge');
    saveDetailSize('medium');

    expect(loadGridSize()).toBe('huge');
    expect(loadDetailSize()).toBe('medium');
  });

  it.each(['', 'giant', 'Tiny', '3', 'null'])('ignores the stored value %j', (value) => {
    window.localStorage.setItem('layerloft.gridThumbnailSize', value);
    window.localStorage.setItem('layerloft.detailThumbnailSize', value);

    expect(loadGridSize()).toBe('medium');
    expect(loadDetailSize()).toBe('tiny');
  });

  it('recognizes only the five names', () => {
    expect(SIZE_IDS.every(isSizeId)).toBe(true);
    expect(isSizeId('giant')).toBe(false);
    expect(isSizeId(2)).toBe(false);
    expect(isSizeId(undefined)).toBe(false);
  });
});
