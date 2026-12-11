import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PREVIEW_SETTINGS,
  loadPreviewSettings,
  savePreviewSettings,
  validMaxSizeMb,
} from './settings';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('preview settings', () => {
  it('start on, with a 25 MB limit', () => {
    expect(loadPreviewSettings()).toEqual({ enabled: true, maxSizeMb: 25, autoLoad: false });
    expect(DEFAULT_PREVIEW_SETTINGS.maxSizeMb).toBe(25);
  });

  it('are remembered', () => {
    savePreviewSettings({ enabled: false, maxSizeMb: 80, autoLoad: true });
    expect(loadPreviewSettings()).toEqual({ enabled: false, maxSizeMb: 80, autoLoad: true });
  });

  it.each(['not json', '{"enabled":"yes","maxSizeMb":"big"}', '{"maxSizeMb":-3}', '[]', 'null'])(
    'fall back to the defaults for bad stored data %j',
    (stored) => {
      window.localStorage.setItem('layerloft.previewSettings', stored);
      expect(loadPreviewSettings()).toEqual(DEFAULT_PREVIEW_SETTINGS);
    },
  );

  it('keep the valid half of partly bad data', () => {
    window.localStorage.setItem(
      'layerloft.previewSettings',
      JSON.stringify({ enabled: false, maxSizeMb: 'x' }),
    );
    expect(loadPreviewSettings()).toEqual({ enabled: false, maxSizeMb: 25, autoLoad: false });
  });

  it('work when storage is not available', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(loadPreviewSettings()).toEqual(DEFAULT_PREVIEW_SETTINGS);
    expect(() =>
      savePreviewSettings({ enabled: false, maxSizeMb: 5, autoLoad: false }),
    ).not.toThrow();
  });

  it('only accept sizes from 1 to 2000 MB', () => {
    expect(validMaxSizeMb(1)).toBe(1);
    expect(validMaxSizeMb(2000)).toBe(2000);
    expect(validMaxSizeMb(0)).toBeNull();
    expect(validMaxSizeMb(2001)).toBeNull();
    expect(validMaxSizeMb(Number.NaN)).toBeNull();
    expect(validMaxSizeMb('25')).toBeNull();
  });
});
