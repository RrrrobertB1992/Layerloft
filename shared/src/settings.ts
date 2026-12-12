/**
 * Settings that the server keeps, because the server uses them. Settings that
 * only change how this browser shows things are kept in the browser instead.
 */

/** The biggest model, in MB, that gets a drawn thumbnail, unless the person changes it. */
export const DEFAULT_THUMBNAIL_MAX_MB = 50;
/** The smallest limit that can be chosen. */
export const MIN_THUMBNAIL_MAX_MB = 1;
/** The biggest limit that can be chosen, so one huge model can't keep the server busy for long. */
export const MAX_THUMBNAIL_MAX_MB = 500;

export interface ServerSettings {
  /**
   * The biggest model, in MB, whose thumbnail is drawn. A bigger model keeps
   * the cube, unless it carries a picture of its own (a 3MF preview, a zip's
   * picture, or a G-code picture), which is used whatever its size.
   */
  thumbnailMaxMb: number;
}

export interface SettingsResponse {
  settings: ServerSettings;
  /**
   * Only in the answer to a save that raised the thumbnail size limit: how many
   * models were skipped for their size and are drawn now.
   */
  drawing?: number;
}

export const DEFAULT_SERVER_SETTINGS: ServerSettings = {
  thumbnailMaxMb: DEFAULT_THUMBNAIL_MAX_MB,
};

/** The limit as a whole number of MB within the allowed range, or null if it is not one. */
export function validThumbnailMaxMb(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_THUMBNAIL_MAX_MB &&
    value <= MAX_THUMBNAIL_MAX_MB
    ? value
    : null;
}
