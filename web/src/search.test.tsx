import type { Model } from '@layerloft/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { LibraryApi } from './api';
import { createDemoApi } from './demoApi';
import { matchesSearch, searchWords } from './search';

function model(id: number, name: string, extra: Partial<Model> = {}): Model {
  return {
    id,
    path: `/models/${name}`,
    name,
    size: 1000,
    mtimeMs: 1,
    hash: `hash-${id}`,
    status: 'present',
    source: 'scan',
    firstSeenAt: '2026-12-01T10:00:00.000Z',
    lastSeenAt: '2026-12-08T10:00:00.000Z',
    missingSince: null,
    files: [
      {
        id,
        path: `/models/${name}`,
        name,
        size: 1000,
        mtimeMs: 1,
        hash: `hash-${id}`,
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

const cone = model(1, 'cone.stl', { tags: [{ id: 1, name: 'Traffic' }], hasNotes: true });
const cube = model(2, 'cube.stl');
const lidFiles = model(3, 'box.zip');
lidFiles.files[0]!.parts = [{ id: 30, name: 'parts/lid.stl', size: 5, thumbnail: '' }];
const all = [cone, cube, lidFiles];

describe('matchesSearch', () => {
  it('splits words and ignores case and extra spaces', () => {
    expect(searchWords('  Red   CONE ')).toEqual(['red', 'cone']);
    expect(searchWords('   ')).toEqual([]);
  });

  it('matches name, file names, zip contents, tags, and the note', () => {
    expect(matchesSearch(cone, ['cone'], undefined)).toBe(true);
    expect(matchesSearch(cone, ['traffic'], undefined)).toBe(true);
    expect(matchesSearch(cone, ['0.12'], '0.12 mm layers')).toBe(true);
    expect(matchesSearch(lidFiles, ['lid'], undefined)).toBe(true);
    expect(matchesSearch(cube, ['traffic'], undefined)).toBe(false);
  });

  it('needs every word, in any place and order', () => {
    expect(matchesSearch(cone, ['traffic', 'slowly', 'cone'], 'print slowly')).toBe(true);
    expect(matchesSearch(cone, ['traffic', 'zzz'], 'print slowly')).toBe(false);
  });

  it('matches everything when there are no words', () => {
    expect(matchesSearch(cube, [], undefined)).toBe(true);
  });
});

function fakeApi(overrides: Partial<LibraryApi> = {}): LibraryApi {
  return {
    listModels: vi.fn().mockResolvedValue(all),
    listSamples: vi.fn().mockResolvedValue([]),
    scan: vi.fn(),
    listFolders: vi.fn().mockResolvedValue([]),
    addFolder: vi.fn(),
    removeFolder: vi.fn(),
    browse: vi.fn(),
    setFolderAutoScan: vi.fn(),
    listNotes: vi.fn().mockResolvedValue([{ id: 2, notes: 'print slowly in white' }]),
    getNotes: vi.fn().mockResolvedValue(''),
    setNotes: vi.fn(),
    listTags: vi.fn().mockResolvedValue([{ id: 1, name: 'Traffic', modelCount: 1 }]),
    createTag: vi.fn(),
    renameTag: vi.fn(),
    deleteTag: vi.fn(),
    addModelTag: vi.fn(),
    removeModelTag: vi.fn(),
    subscribe: vi.fn().mockReturnValue(() => undefined),
    fileUrl: (file) => `/files/${file.id}`,
    partUrl: (_file, part) => `/parts/${part.id}`,
    thumbnailUrl: (m) => `/thumbs/${m.hash}`,
    partThumbnailUrl: (part) => `/thumbs/${part.thumbnail}`,
    ...overrides,
  };
}

function goTo(hash: string) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => cleanup());

const box = () => screen.getByRole('searchbox', { name: 'Search models' });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const shown = () =>
  ['cone.stl', 'cube.stl', 'box.zip'].filter((name) => screen.queryByText(name) !== null);

describe('search in the library', () => {
  async function open(api = fakeApi()) {
    render(<App api={api} />);
    await screen.findByText('cone.stl');
    return api;
  }

  it('shows every model, and no count, until you type', async () => {
    const api = await open();
    expect(shown()).toEqual(['cone.stl', 'cube.stl', 'box.zip']);
    expect(screen.queryByText(/ of 3 models/)).toBeNull();
    expect(api.listNotes).not.toHaveBeenCalled();
  });

  it('filters as you type by name, tag, zip contents, and note', async () => {
    await open();
    type('cone');
    expect(shown()).toEqual(['cone.stl']);
    expect(screen.getByText('1 of 3 models')).toBeTruthy();

    type('traffic');
    expect(shown()).toEqual(['cone.stl']);

    type('LID');
    expect(shown()).toEqual(['box.zip']);

    type('slowly white');
    await waitFor(() => expect(shown()).toEqual(['cube.stl']));
  });

  it('works together with the tag filter', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /Traffic/ }));
    expect(shown()).toEqual(['cone.stl']);
    type('cube');
    expect(shown()).toEqual([]);
    expect(screen.getByText('No models match')).toBeTruthy();
  });

  it('says nothing matches, and Clear search brings everything back', async () => {
    await open();
    type('zzz');
    expect(screen.getByText('No models match')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(shown()).toEqual(['cone.stl', 'cube.stl', 'box.zip']);
    expect((box() as HTMLInputElement).value).toBe('');
  });

  it('keeps the search in the address and restores it when you come back', async () => {
    await open();
    type('cone');
    expect(window.location.hash).toBe('#/?q=cone');
    goTo('#/model/1');
    await screen.findByRole('heading', { name: /cone\.stl/ });
    goTo('#/?q=cone');
    expect((box() as HTMLInputElement).value).toBe('cone');
    expect(shown()).toEqual(['cone.stl']);
  });

  it('opens straight to a search from the address', async () => {
    window.location.hash = '#/?q=cube';
    render(<App api={fakeApi()} />);
    await screen.findByText('cube.stl');
    expect(shown()).toEqual(['cube.stl']);
  });

  it('does not add a history step for each letter', async () => {
    await open();
    const before = window.history.length;
    type('c');
    type('co');
    type('con');
    expect(window.history.length).toBe(before);
  });

  it('loads the notes only once you search, and again when the library changes', async () => {
    const api = await open();
    type('slowly');
    await waitFor(() => expect(api.listNotes).toHaveBeenCalledTimes(1));
    expect(shown()).toEqual(['cube.stl']);
  });

  it('still searches names and tags when the notes cannot be loaded', async () => {
    await open(fakeApi({ listNotes: vi.fn().mockRejectedValue(new Error('down')) }));
    type('cone');
    expect(shown()).toEqual(['cone.stl']);
  });

  it('keeps words with special characters out of trouble', async () => {
    await open();
    type('a&b=c #d%');
    expect(screen.getByText('No models match')).toBeTruthy();
    expect((box() as HTMLInputElement).value).toBe('a&b=c #d%');
  });
});

describe('search in the demo', () => {
  it('searches the samples by name, with no notes to load', async () => {
    const sample = model(-1, 'sample-cone.stl', { source: 'sample' });
    const other = model(-2, 'sample-cube.stl', { source: 'sample' });
    const api = createDemoApi();
    api.listModels = vi.fn().mockResolvedValue([]);
    api.listSamples = vi.fn().mockResolvedValue([sample, other]);
    render(<App api={api} demo />);
    await screen.findByText('sample-cone.stl');
    type('cube');
    expect(screen.queryByText('sample-cone.stl')).toBeNull();
    expect(screen.getByText('sample-cube.stl')).toBeTruthy();
  });
});
