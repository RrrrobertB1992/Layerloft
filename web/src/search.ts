import type { Model } from '@layerloft/shared';

/** The words of a search. Case does not matter. */
export function searchWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
}

/**
 * Whether a model matches a search. Every word must appear somewhere in the
 * model's name, the names of its files (and the files inside zips), its tags,
 * or its note. The words may be in different places and in any order.
 */
export function matchesSearch(model: Model, words: string[], note: string | undefined): boolean {
  if (words.length === 0) {
    return true;
  }
  const text = [
    model.name,
    ...model.files.flatMap((file) => [file.name, ...file.parts.map((part) => part.name)]),
    ...model.tags.map((tag) => tag.name),
    note ?? '',
  ]
    .join('\n')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}
