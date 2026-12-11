import type { Model } from '@layerloft/shared';

/**
 * How the search treats the files inside zips.
 * - `reason`: they are searched, and a model that matched only through one says which.
 * - `zips`: they are searched, with no explanation.
 * - `names`: they are not searched.
 */
export const SEARCH_MODES = ['reason', 'zips', 'names'] as const;
export type SearchMode = (typeof SEARCH_MODES)[number];
export const DEFAULT_SEARCH_MODE: SearchMode = 'reason';

export const SEARCH_MODE_LABELS: Record<SearchMode, { label: string; help: string }> = {
  reason: {
    label: 'Show why a model matched',
    help: 'Searches files inside zips. A model that matched only through a file in a zip shows which file.',
  },
  zips: {
    label: 'Search inside zips, no explanation',
    help: 'The same matches, without the extra line.',
  },
  names: {
    label: 'Model names only',
    help: 'Files inside zips are not searched. Names, tags, and notes still are.',
  },
};

const STORAGE_KEY = 'layerloft.searchMode';

export function isSearchMode(value: unknown): value is SearchMode {
  return typeof value === 'string' && (SEARCH_MODES as readonly string[]).includes(value);
}

/** The way of searching that this browser chose. */
export function loadSearchMode(): SearchMode {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isSearchMode(stored) ? stored : DEFAULT_SEARCH_MODE;
  } catch {
    // Storage can be unavailable (private browsing, blocked cookies).
    return DEFAULT_SEARCH_MODE;
  }
}

export function saveSearchMode(mode: SearchMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // The choice still applies until the page is closed.
  }
}

/** The words of a search. Case does not matter. */
export function searchWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
}

/**
 * Whether a model matches a search. Every word must appear somewhere in the
 * model's name, the names of its files, its tags, or its note (and the files
 * inside zips, unless `mode` is `names`). The words may be in different places
 * and in any order.
 */
export function matchesSearch(
  model: Model,
  words: string[],
  note: string | undefined,
  mode: SearchMode = DEFAULT_SEARCH_MODE,
): boolean {
  if (words.length === 0) {
    return true;
  }
  const text = [
    model.name,
    ...model.files.flatMap((file) => [
      file.name,
      ...(mode === 'names' ? [] : file.parts.map((part) => part.name)),
    ]),
    ...model.tags.map((tag) => tag.name),
    note ?? '',
  ]
    .join('\n')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * The files inside zips that made a model match, when the model would not
 * have matched without them. Empty if it matched some other way. Shown as the
 * file name only, without the folders inside the zip.
 */
export function zipReasons(model: Model, words: string[], note: string | undefined): string[] {
  if (matchesSearch(model, words, note, 'names')) {
    return [];
  }
  const found: string[] = [];
  for (const file of model.files) {
    for (const part of file.parts) {
      const lower = part.name.toLowerCase();
      if (words.some((word) => lower.includes(word))) {
        found.push(part.name.split('/').pop() ?? part.name);
      }
    }
  }
  return found;
}

/** `a.stl, b.stl +3 more`: at most two names. */
export function describeReasons(names: string[]): string {
  const shown = names.slice(0, 2).join(', ');
  return names.length > 2 ? `${shown} +${names.length - 2} more` : shown;
}
