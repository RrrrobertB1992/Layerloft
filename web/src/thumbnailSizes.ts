/** The steps of both thumbnail size choices. They share their names. */
export const SIZE_IDS = ['tiny', 'small', 'medium', 'large', 'huge'] as const;
export type SizeId = (typeof SIZE_IDS)[number];

/** What the library slider says for a step, for example `5 per row`. */
export const gridLabel = (size: SizeId): string => `${GRID_COLUMNS[size]} per row`;

/** What the Settings choice says for a step, for example `128 px`. */
export const detailLabel = (size: SizeId): string => `${DETAIL_REM[size].picture * 16} px`;

/** How many cards the library grid puts in a row, on a wide enough page. */
export const GRID_COLUMNS: Record<SizeId, number> = {
  tiny: 10,
  small: 7,
  medium: 5,
  large: 3,
  huge: 2,
};

/**
 * The size of the picture at the top of a model's page, and of the pictures
 * next to the pieces of a zip, in rem.
 */
export const DETAIL_REM: Record<SizeId, { picture: number; piece: number }> = {
  tiny: { picture: 5.5, piece: 2.5 },
  small: { picture: 8, piece: 5 },
  medium: { picture: 12, piece: 8 },
  large: { picture: 16, piece: 12 },
  huge: { picture: 24, piece: 16 },
};

export const DEFAULT_GRID_SIZE: SizeId = 'medium';
export const DEFAULT_DETAIL_SIZE: SizeId = 'tiny';

const GRID_KEY = 'layerloft.gridThumbnailSize';
const DETAIL_KEY = 'layerloft.detailThumbnailSize';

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

/** The size of the pictures on a model's page that this browser chose. */
export const loadDetailSize = (): SizeId => load(DETAIL_KEY, DEFAULT_DETAIL_SIZE);
export const saveDetailSize = (size: SizeId): void => save(DETAIL_KEY, size);
