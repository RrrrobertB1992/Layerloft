import type { Model } from '@layerloft/shared';

/** What the library can be sorted by. Values are single camelCase words. */
export const SORT_KEYS = ['name', 'dateAdded', 'size'] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDirection = 'asc' | 'desc';

export interface Sort {
  key: SortKey;
  direction: SortDirection;
}

export const SORT_LABELS: Record<SortKey, string> = {
  name: 'Name',
  dateAdded: 'Date added',
  size: 'Size',
};

/** The direction that is picked when a key is chosen: A to Z, newest first, biggest first. */
export const DEFAULT_DIRECTION: Record<SortKey, SortDirection> = {
  name: 'asc',
  dateAdded: 'desc',
  size: 'desc',
};

/** The same order the server sends: by name, A to Z. */
export const DEFAULT_SORT: Sort = { key: 'name', direction: 'asc' };

const STORAGE_KEY = 'layerloft.sort';

export function isSortKey(value: unknown): value is SortKey {
  return typeof value === 'string' && (SORT_KEYS as readonly string[]).includes(value);
}

/** The sorting that this browser chose. Anything unreadable gives the default. */
export function loadSort(): Sort {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof stored === 'object' && stored !== null) {
      const { key, direction } = stored as Record<string, unknown>;
      if (isSortKey(key) && (direction === 'asc' || direction === 'desc')) {
        return { key, direction };
      }
    }
  } catch {
    // Storage can be unavailable (private browsing, blocked cookies), or hold something else.
  }
  return DEFAULT_SORT;
}

export function saveSort(sort: Sort): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sort));
  } catch {
    // The choice still applies until the page is closed.
  }
}

function compareNames(a: Model, b: Model): number {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

function compareKey(a: Model, b: Model, key: SortKey): number {
  switch (key) {
    case 'name':
      return compareNames(a, b);
    case 'size':
      return a.size - b.size;
    case 'dateAdded':
      // The dates are ISO text, which sorts in time order.
      return a.firstSeenAt < b.firstSeenAt ? -1 : a.firstSeenAt > b.firstSeenAt ? 1 : 0;
  }
}

/**
 * A sorted copy of the models. Models that are equal on the key come by name,
 * A to Z, and then by id, so the order never jumps around.
 */
export function sortModels(models: Model[], sort: Sort): Model[] {
  const sign = sort.direction === 'asc' ? 1 : -1;
  return [...models].sort(
    (a, b) => sign * compareKey(a, b, sort.key) || compareNames(a, b) || a.id - b.id,
  );
}
