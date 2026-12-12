import type { Model } from '@layerloft/shared';

/**
 * Models that hold an identical file, found by the hash of the file content
 * that the scan already makes. It does not matter what the files are called or
 * where they are. Only present scanned models count: a missing file is not a
 * copy of anything, and the samples are not part of the library.
 *
 * Gives, for each model that has a twin, the other models it shares a file
 * with, by name. A model with no twin is not in the map.
 */
export function findDuplicates(models: readonly Model[]): Map<number, Model[]> {
  const byHash = new Map<string, Model[]>();
  for (const model of models) {
    if (model.status !== 'present' || model.source === 'sample') {
      continue;
    }
    for (const hash of new Set(model.files.map((file) => file.hash))) {
      byHash.set(hash, [...(byHash.get(hash) ?? []), model]);
    }
  }

  const copies = new Map<number, Map<number, Model>>();
  for (const sharing of byHash.values()) {
    for (const model of sharing) {
      for (const other of sharing) {
        if (other.id !== model.id) {
          const known = copies.get(model.id) ?? new Map<number, Model>();
          known.set(other.id, other);
          copies.set(model.id, known);
        }
      }
    }
  }

  return new Map(
    [...copies].map(([id, others]) => [
      id,
      [...others.values()].sort(
        (a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) ||
          a.id - b.id,
      ),
    ]),
  );
}
