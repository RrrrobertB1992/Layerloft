import type { Model } from '@layerloft/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { LibraryApi } from './api';
import { findDuplicates } from './duplicates';

function model(id: number, name: string, hash: string, extra: Partial<Model> = {}): Model {
  return {
    id,
    path: `/models/${name}`,
    name,
    size: 100,
    mtimeMs: 1,
    hash,
    status: 'present',
    source: 'scan',
    firstSeenAt: '2026-12-01T10:00:00.000Z',
    lastSeenAt: '2026-12-01T10:00:00.000Z',
    missingSince: null,
    files: [
      {
        id,
        path: `/models/${name}`,
        name,
        size: 100,
        mtimeMs: 1,
        hash,
        status: 'present',
        missingSince: null,
        parts: [],
      },
    ],
    tags: [],
    hasNotes: false,
    ...extra,
  };
}

const cone = model(1, 'cone.stl', 'aaa');
const coneCopy = model(2, 'cone (1).stl', 'aaa');
const coneBackup = model(3, 'Backup/cone.stl', 'aaa', { path: '/models/old/cone.stl' });
const cube = model(4, 'cube.stl', 'bbb');

describe('findDuplicates', () => {
  it('finds the models that share a file, and lists the others by name', () => {
    const found = findDuplicates([cone, coneCopy, coneBackup, cube]);

    expect([...found.keys()].sort()).toEqual([1, 2, 3]);
    expect(found.get(1)?.map((m) => m.name)).toEqual(['Backup/cone.stl', 'cone (1).stl']);
    expect(found.get(2)?.map((m) => m.id)).toEqual([3, 1]);
    expect(found.has(4)).toBe(false);
  });

  it('is empty when every file is different', () => {
    expect(findDuplicates([cone, cube]).size).toBe(0);
    expect(findDuplicates([]).size).toBe(0);
  });

  it('does not count missing models, samples, or the model itself', () => {
    const missing = model(5, 'gone.stl', 'aaa', { status: 'missing' });
    const sample = model(-1, 'sample.stl', 'aaa', { source: 'sample' });

    expect(findDuplicates([cone, missing, sample]).size).toBe(0);
  });

  it('finds a zip that holds the same file twice only once, and not as its own copy', () => {
    const twice = model(6, 'twice.zip', 'ccc');
    twice.files = [...twice.files, { ...twice.files[0]!, id: 60, path: '/models/twice2.zip' }];

    expect(findDuplicates([twice]).size).toBe(0);
  });
});

describe('duplicates in the library', () => {
  function fakeApi(models: Model[]): LibraryApi {
    return {
      listModels: vi.fn().mockResolvedValue(models),
      listSamples: vi.fn().mockResolvedValue([]),
      listTags: vi.fn().mockResolvedValue([]),
      listNotes: vi.fn().mockResolvedValue([]),
      subscribe: vi.fn().mockReturnValue(() => undefined),
      thumbnailUrl: (m: Model) => `/thumbs/${m.hash}`,
      partThumbnailUrl: () => '/thumbs/x',
      fileUrl: () => '/file',
      partUrl: () => '/part',
      getFileInfo: () => Promise.resolve({ info: null, pictures: [] }),
      getGcodeInfo: () => Promise.resolve({ info: null }),
      getPartInfo: () => Promise.resolve({ info: null, pictures: [] }),
      pictureUrl: () => '/p',
      partPictureUrl: () => '/p',
      getNotes: () => Promise.resolve(''),
    } as unknown as LibraryApi;
  }

  beforeEach(() => {
    localStorage.clear();
    window.location.hash = '';
  });
  afterEach(() => cleanup());

  it('has a Duplicates tab with a count, that shows only models with a twin', async () => {
    render(<App api={fakeApi([cone, coneCopy, coneBackup, cube])} />);
    await screen.findByText('cube.stl');
    const tab = screen.getByRole('button', { name: /^Duplicates/ });
    expect(tab.textContent).toContain('3');

    fireEvent.click(tab);

    expect(screen.queryByText('cube.stl')).toBeNull();
    expect(screen.getByText('cone (1).stl')).toBeTruthy();
    expect(screen.getByText('Backup/cone.stl')).toBeTruthy();
  });

  it('says so when there are none', async () => {
    render(<App api={fakeApi([cone, cube])} />);
    await screen.findByText('cube.stl');
    fireEvent.click(screen.getByRole('button', { name: /^Duplicates/ }));

    expect(screen.getByRole('heading', { name: 'No duplicates' })).toBeTruthy();
  });

  it('lists the identical copies on the page of a model, with links', async () => {
    render(<App api={fakeApi([cone, coneCopy, cube])} />);
    await screen.findByText('cube.stl');

    act(() => {
      window.location.hash = '#/model/1';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    await screen.findByRole('heading', { name: 'Identical copies' });
    const list = screen.getByRole('list', { name: 'Models with an identical file' });
    expect(within(list).getByRole('link', { name: 'cone (1).stl' }).getAttribute('href')).toBe(
      '#/model/2',
    );
    expect(
      screen.getByText(/Another model holds a file with exactly the same content/),
    ).toBeTruthy();
  });

  it('has no such section for a model without a twin', async () => {
    render(<App api={fakeApi([cone, coneCopy, cube])} />);
    await screen.findByText('cube.stl');

    act(() => {
      window.location.hash = '#/model/4';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    await screen.findByRole('heading', { name: /cube\.stl/ });
    expect(screen.queryByRole('heading', { name: 'Identical copies' })).toBeNull();
  });
});
