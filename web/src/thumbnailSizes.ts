/** The steps of the thumbnail size choices. */
export const SIZE_IDS = ['tiny', 'small', 'medium', 'large', 'huge'] as const;
export type SizeId = (typeof SIZE_IDS)[number];

/** What the library slider says for a step, for example `5 per row`. */
export const gridLabel = (size: SizeId): string => `${GRID_COLUMNS[size]} per row`;

/** The names of the steps of the two Settings choices. */
export const SIZE_LABELS: Record<SizeId, string> = {
  tiny: 'Tiny',
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  huge: 'Huge',
};

/** How many cards the library grid puts in a row, on a wide enough page. */
export const GRID_COLUMNS: Record<SizeId, number> = {
  tiny: 10,
  small: 7,
  medium: 5,
  large: 3,
  huge: 2,
};

/** The size of the picture at the top of a model's page, in rem (1 rem = 16 px). */
export const PICTURE_REM: Record<SizeId, number> = {
  tiny: 5.5,
  small: 8,
  medium: 12,
  large: 16,
  huge: 24,
};

/** The size of the pictures next to the pieces of a zip, in rem. */
export const PIECE_REM: Record<SizeId, number> = {
  tiny: 2.5,
  small: 5,
  medium: 8,
  large: 12,
  huge: 16,
};

export const DEFAULT_GRID_SIZE: SizeId = 'medium';
export const DEFAULT_PICTURE_SIZE: SizeId = 'tiny';
export const DEFAULT_PIECE_SIZE: SizeId = 'tiny';

const GRID_KEY = 'layerloft.gridThumbnailSize';
const PICTURE_KEY = 'layerloft.pictureThumbnailSize';
const PIECE_KEY = 'layerloft.pieceThumbnailSize';

export function isSizeId(value: unknown): value is SizeId {
  return typeof value === 'string' && (SIZE_IDS as readonly string[]).includes(value);
}

function load(key: string, fallback: SizeId): SizeId {
  try {
    const stored = window.localStorage.getItem(key);
    return isSizeId(stored) ? stored : fallback;
  } catch {
    // Storage can be unavailable (private browsing, blocked cookies).
    return fallback;
  }
}

function save(key: string, size: SizeId): void {
  try {
    window.localStorage.setItem(key, size);
  } catch {
    // The choice still applies until the page is closed.
  }
}

/** The size of the cards in the library grid that this browser chose. */
export const loadGridSize = (): SizeId => load(GRID_KEY, DEFAULT_GRID_SIZE);
export const saveGridSize = (size: SizeId): void => save(GRID_KEY, size);

/** The size of the picture on a model's page that this browser chose. */
export const loadPictureSize = (): SizeId => load(PICTURE_KEY, DEFAULT_PICTURE_SIZE);
export const savePictureSize = (size: SizeId): void => save(PICTURE_KEY, size);

/** The size of the pictures next to the pieces of a zip that this browser chose. */
export const loadPieceSize = (): SizeId => load(PIECE_KEY, DEFAULT_PIECE_SIZE);
export const savePieceSize = (size: SizeId): void => save(PIECE_KEY, size);
