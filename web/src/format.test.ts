import { describe, expect, it } from 'vitest';
import {
  fileTypeLabel,
  folderName,
  formatBytes,
  formatShortDate,
  parentFolder,
  summarizeScan,
} from './format';

describe('formatBytes', () => {
  it('formats sizes with a sensible unit and precision', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1000)).toBe('1.0 KB');
    expect(formatBytes(95_000)).toBe('95.0 KB');
    expect(formatBytes(620_000)).toBe('620 KB');
    expect(formatBytes(4_200_000)).toBe('4.2 MB');
    expect(formatBytes(2_500_000_000)).toBe('2.5 GB');
  });
});

describe('fileTypeLabel', () => {
  it('uses the upper-case extension', () => {
    expect(fileTypeLabel('benchy.stl')).toBe('STL');
    expect(fileTypeLabel('gear.set.3mf')).toBe('3MF');
  });

  it('falls back to FILE when there is no usable extension', () => {
    expect(fileTypeLabel('README')).toBe('FILE');
    expect(fileTypeLabel('.hidden')).toBe('FILE');
    expect(fileTypeLabel('ends-with-dot.')).toBe('FILE');
  });
});

describe('parentFolder and folderName', () => {
  it('handles Unix paths', () => {
    expect(parentFolder('/models/boats/benchy.stl')).toBe('/models/boats');
    expect(folderName('/models/boats/benchy.stl')).toBe('boats');
  });

  it('handles Windows paths', () => {
    expect(parentFolder('C:\\models\\boats\\benchy.stl')).toBe('C:\\models\\boats');
    expect(folderName('C:\\models\\boats\\benchy.stl')).toBe('boats');
  });

  it('handles a file in the root', () => {
    expect(parentFolder('/benchy.stl')).toBe('/');
    expect(folderName('/benchy.stl')).toBe('/');
  });

  it('handles a bare file name', () => {
    expect(parentFolder('benchy.stl')).toBe('');
    expect(folderName('benchy.stl')).toBe('');
  });
});

describe('formatShortDate', () => {
  it('formats the month and day', () => {
    expect(formatShortDate('2026-12-05T10:00:00.000Z', 'en-US', 'UTC')).toBe('Dec 5');
  });
});

describe('summarizeScan', () => {
  const empty = {
    added: 0,
    updated: 0,
    moved: 0,
    restored: 0,
    markedMissing: 0,
    unchanged: 5,
    errors: [],
  };

  it('says when nothing changed', () => {
    expect(summarizeScan(empty)).toBe('No changes');
  });

  it('lists only what changed', () => {
    expect(summarizeScan({ ...empty, added: 2, markedMissing: 1 })).toBe('2 added, 1 missing');
    expect(summarizeScan({ ...empty, updated: 1, moved: 3, restored: 1 })).toBe(
      '1 updated, 3 moved, 1 restored',
    );
  });
});
