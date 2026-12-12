import type { GcodeInfo, GcodeInfoResponse, ModelFile } from '@layerloft/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { filamentText, GcodeInfoSection, printTimeText } from './GcodeInfo';

afterEach(cleanup);

function file(id: number, name: string, status: ModelFile['status'] = 'present'): ModelFile {
  return {
    id,
    path: `/models/${name}`,
    name,
    size: 1000,
    mtimeMs: 1,
    hash: `hash${id}`,
    status,
    missingSince: null,
    parts: [],
  };
}

const info = (extra: Partial<GcodeInfo> = {}): GcodeInfo => ({
  slicer: null,
  printSeconds: null,
  filamentGrams: null,
  filamentMm: null,
  layerHeightMm: null,
  ...extra,
});

function show(files: ModelFile[], load: (f: ModelFile) => Promise<GcodeInfoResponse>) {
  return render(<GcodeInfoSection files={files} loadGcodeInfo={load} retryKey={0} />);
}

describe('printTimeText', () => {
  it('writes a print time the short way', () => {
    expect(printTimeText(20)).toBe('under 1 min');
    expect(printTimeText(45 * 60)).toBe('45 min');
    expect(printTimeText(7510)).toBe('2 h 5 min');
    expect(printTimeText(3 * 3600)).toBe('3 h');
    expect(printTimeText(27 * 3600 + 600)).toBe('1 d 3 h');
    expect(printTimeText(2 * 86400)).toBe('2 d');
  });
});

describe('filamentText', () => {
  it('gives grams and meters, or whichever is known', () => {
    expect(filamentText(info({ filamentGrams: 12.3, filamentMm: 4123.45 }))).toBe(
      '12.3 g (4.12 m)',
    );
    expect(filamentText(info({ filamentGrams: 12.34 }))).toBe('12.3 g');
    expect(filamentText(info({ filamentMm: 3215.44 }))).toBe('3.22 m');
    expect(filamentText(info())).toBe('');
  });
});

describe('GcodeInfoSection', () => {
  it('shows what the slicer wrote, and leaves out what it did not', async () => {
    show([file(1, 'cone.gcode')], () =>
      Promise.resolve({ info: info({ slicer: 'PrusaSlicer 2.8.1', printSeconds: 7510 }) }),
    );
    expect(await screen.findByText('G-code information')).toBeTruthy();
    expect(screen.getByText('2 h 5 min')).toBeTruthy();
    expect(screen.getByText('PrusaSlicer 2.8.1')).toBeTruthy();
    expect(screen.queryByText('Filament')).toBeNull();
    expect(screen.queryByText('Layer height')).toBeNull();
    // One file needs no name over its facts.
    expect(screen.queryByText('cone.gcode')).toBeNull();
  });

  it('asks only about G-code files that are there', async () => {
    const load = vi.fn((f: ModelFile) =>
      Promise.resolve({ info: info({ layerHeightMm: f.id === 3 ? 0.2 : 0.3 }) }),
    );
    show([file(1, 'cone.stl'), file(2, 'old.gcode', 'missing'), file(3, 'cone.gcode')], load);
    expect(await screen.findByText('0.2 mm')).toBeTruthy();
    expect(load.mock.calls.map(([f]) => f.id)).toEqual([3]);
  });

  it('names each file when there are several', async () => {
    show([file(1, 'a.gcode'), file(2, 'b.gcode')], (f) =>
      Promise.resolve({ info: info({ printSeconds: f.id * 3600 }) }),
    );
    expect(await screen.findByText('a.gcode')).toBeTruthy();
    expect(screen.getByText('b.gcode')).toBeTruthy();
    expect(screen.getByText('1 h')).toBeTruthy();
    expect(screen.getByText('2 h')).toBeTruthy();
  });

  it('shows nothing when the file says nothing, or cannot be read', async () => {
    const load = vi.fn((f: ModelFile) =>
      f.id === 1 ? Promise.resolve({ info: info() }) : Promise.reject(new Error('gone')),
    );
    const { container } = show([file(1, 'a.gcode'), file(2, 'b.gcode')], load);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.innerHTML).toBe('');
  });
});
