/** The steps of both thumbnail size choices. They share their names. */
export const SIZE_IDS = ['tiny', 'small', 'medium', 'large', 'huge'] as const;
export type SizeId = (typeof SIZE_IDS)[number];

export const SIZE_LABELS: Record<SizeId, string> = {
  tiny: 'Tiny',
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  huge: 'Huge',
};

/** How wide a card of the library grid is at least, in rem (1 rem = 16 px). */
export const GRID_CARD_REM: Record<SizeId, number> = {
  tiny: 7,
  small: 10,
  medium: 13,
  large: 17,
  huge: 22,
};

/**
 * The size of the picture at the top of a model's page, and of the pictures
 * next to the pieces of a zip, in rem.
 */
export const DETAIL_REM: Record<SizeId, { picture: number; piece: number }> = {
  tiny: { picture: 5.5, piece: 2.5 },
  small: { picture: 8, piece: 3.5 },
  medium: { picture: 12, piece: 5 },
  large: { picture: 16, piece: 7 },
  huge: { picture: 24, piece: 10 },
};

export const DEFAULT_GRID_SIZE: SizeId = 'small';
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
