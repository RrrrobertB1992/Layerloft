import type { ProjectPicture } from '@layerloft/shared';

/** How many project pictures a model's page shows, and how big each may be. */
export interface PictureSettings {
  maxCount: number;
  /** In megabytes. A bigger picture is not shown. */
  maxSizeMb: number;
}

export const DEFAULT_PICTURE_SETTINGS: PictureSettings = { maxCount: 5, maxSizeMb: 4 };
export const MIN_PICTURE_COUNT = 1;
export const MAX_PICTURE_COUNT = 20;
export const MIN_PICTURE_SIZE_MB = 1;
/** The server never unpacks a picture over 10 MB, so a bigger choice would do nothing. */
export const MAX_PICTURE_SIZE_MB = 10;

const STORAGE_KEY = 'layerloft.projectPictures';

/** A picture count that makes sense, or null. */
export function validPictureCount(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_PICTURE_COUNT &&
    value <= MAX_PICTURE_COUNT
    ? value
    : null;
}

/** A picture size limit that makes sense, or null. */
export function validPictureSizeMb(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_PICTURE_SIZE_MB &&
    value <= MAX_PICTURE_SIZE_MB
    ? value
    : null;
}

/**
 * The picture settings of this browser. Like the preview settings, they are a
 * display choice of the device that views the model, so they live in the
 * browser and are not sent anywhere. Storage can be missing or full, so every
 * access can fail quietly.
 */
export function loadPictureSettings(): PictureSettings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      maxCount?: unknown;
      maxSizeMb?: unknown;
    } | null;
    return {
      maxCount: validPictureCount(stored?.maxCount) ?? DEFAULT_PICTURE_SETTINGS.maxCount,
      maxSizeMb: validPictureSizeMb(stored?.maxSizeMb) ?? DEFAULT_PICTURE_SETTINGS.maxSizeMb,
    };
  } catch {
    return DEFAULT_PICTURE_SETTINGS;
  }
}

export function savePictureSettings(settings: PictureSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The setting still applies until the page is closed.
  }
}

/**
 * The pictures to show: the first ones that are small enough, up to the
 * count. `hidden` is how many the settings left out.
 */
export function choosePictures(
  pictures: readonly ProjectPicture[],
  settings: PictureSettings,
): { shown: ProjectPicture[]; hidden: number } {
  const small = pictures.filter((picture) => picture.size <= settings.maxSizeMb * 1024 * 1024);
  const shown = small.slice(0, settings.maxCount);
  return { shown, hidden: pictures.length - shown.length };
}
