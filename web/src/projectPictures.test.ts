import type { ProjectPicture } from '@layerloft/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  choosePictures,
  DEFAULT_PICTURE_SETTINGS,
  loadPictureSettings,
  savePictureSettings,
  validPictureCount,
  validPictureSizeMb,
} from './projectPictures';

afterEach(() => window.localStorage.clear());

const MB = 1024 * 1024;
const picture = (index: number, size: number): ProjectPicture => ({
  index,
  name: `p${index}.png`,
  size,
});

describe('picture settings', () => {
  it('start with five pictures of up to 4 MB', () => {
    expect(loadPictureSettings()).toEqual({ maxCount: 5, maxSizeMb: 4 });
    expect(DEFAULT_PICTURE_SETTINGS).toEqual({ maxCount: 5, maxSizeMb: 4 });
  });

  it('are saved in the browser', () => {
    savePictureSettings({ maxCount: 12, maxSizeMb: 2.5 });
    expect(loadPictureSettings()).toEqual({ maxCount: 12, maxSizeMb: 2.5 });
  });

  it('fall back to the defaults for values that make no sense', () => {
    window.localStorage.setItem('layerloft.projectPictures', '{"maxCount":0,"maxSizeMb":"big"}');
    expect(loadPictureSettings()).toEqual(DEFAULT_PICTURE_SETTINGS);
    window.localStorage.setItem('layerloft.projectPictures', 'not json');
    expect(loadPictureSettings()).toEqual(DEFAULT_PICTURE_SETTINGS);
  });

  it('only accept whole counts from 1 to 20, and sizes from 1 to 10 MB', () => {
    expect([1, 5, 20].map(validPictureCount)).toEqual([1, 5, 20]);
    expect([0, 21, 2.5, NaN, '5'].map(validPictureCount)).toEqual([null, null, null, null, null]);
    expect([1, 4, 10, 0.5].map(validPictureSizeMb)).toEqual([1, 4, 10, null]);
    expect([11, Infinity, '4'].map(validPictureSizeMb)).toEqual([null, null, null]);
  });
});

describe('choosePictures', () => {
  const settings = { maxCount: 2, maxSizeMb: 1 };

  it('shows the first pictures up to the count, and says how many were left out', () => {
    const all = [picture(0, 10), picture(1, 10), picture(2, 10)];
    expect(choosePictures(all, settings)).toEqual({ shown: all.slice(0, 2), hidden: 1 });
  });

  it('skips pictures over the size limit and fills the count with the next ones', () => {
    const all = [picture(0, 2 * MB), picture(1, 10), picture(2, MB), picture(3, 10)];
    expect(choosePictures(all, settings)).toEqual({ shown: [all[1], all[2]], hidden: 2 });
  });

  it('has nothing hidden when everything fits', () => {
    expect(choosePictures([picture(0, 10)], settings)).toEqual({
      shown: [picture(0, 10)],
      hidden: 0,
    });
  });
});
